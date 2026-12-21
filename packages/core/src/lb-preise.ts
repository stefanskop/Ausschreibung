/**
 * Preise zu LB-Positionen (ÖNORM A 2063 „ONPR“, LB-Preisdatenträger) sowie das Einlesen eines
 * Zusatzangebots- bzw. Vertragsanpassungs-LV in ein Auftrags-LV.
 *
 * ONPR laut Schema (onpr.xsd): Kenndaten des Preisdatenbestands (Bezeichnung, Herausgeber, Datum,
 * Preisanteilmodell, Währung, Kommentar), die LB-Kenndaten und die Gliederung LG/ULG/Grundtext mit je
 * Position dem Preis, bei Aufteilung auch den Preisanteilen:
 *
 *   <onpr><metadaten/><kenndaten-preisdatenbestand/><lbkenndaten/>
 *     <lg-liste><lg nr="04"><lg-eigenschaften/><ulg-liste><ulg nr="18"><ulg-eigenschaften/><positionen>
 *       <grundtextnr nr="01"><folgeposition ftnr="A"><pos-eigenschaften/><preis>…</preis></folgeposition>…
 *   </onpr>
 *
 * Eingelesen wird tolerant: jedes Element mit Positionsnummer (Attribut nr/posnr/lbnr oder Kindelement)
 * und einem Preis (gesamt/einheitspreis/ep bzw. preisanteil1+2) wird über die Positionsnummer zugeordnet.
 */
import type { Leistungsverzeichnis, Position } from './model.js';
import { allePositionen } from './lv-ops.js';
import { lvEinfuegen } from './lv-werkzeuge.js';
import { leereAbrechnung, nachtragAnlegen, type Nachtrag } from './abrechnung.js';
import { childElements, el, parseXml, serializeXml, textEl, textOf, type XmlElement } from './xml/tree.js';
import { fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { formatDateTime, kontaktPlatzhalter, lbKenndatenErgaenzen, lbKenndatenStandard, PROGRAMMNAME, PROGRAMMVERSION } from './onlv/export.js';
import { A2063_AKTUELL, A2063_NAMESPACE, einheitA2063, type A2063Version } from './a2063.js';

export interface LbPreis { nr: string; gesamt: string; lohn?: string; sonstiges?: string }

export interface OnprKopf {
  /** Bezeichnung des Preisdatenbestands */
  bezeichnung?: string;
  preisherausgeber?: string;
  preisdatum?: string;
  waehrung?: string;
  kommentar?: string;
  /** Schemaversion der ÖNORM A 2063 (Standard: aktuelle Ausgabe 2021) */
  version?: A2063Version;
}

const lokal = (n: string) => n.replace(/^.*:/, '');
const zahl = (v?: string) => (v === undefined ? undefined : normalizeDecimal(v.trim().replace(/\s/g, '').replace(/,(?=\d+$)/, '.')));
const posNr = (k: { nr: string; pos: { mfv?: string } }) => k.nr + (k.pos.mfv ?? '');

/** Preise aus dem LB (bzw. LV) als ONPR-Datei (Gliederung LG/ULG/Grundtext wie in der Leistungsbeschreibung) */
export function exportOnpr(lv: Leistungsverzeichnis, kopf: OnprKopf = {}): string {
  const version = kopf.version ?? A2063_AKTUELL;
  const lbk = lv.leistungsbuecher.find((e) => e.name === 'lb' || e.name === 'lbkenndaten');
  const mitAnteilen = [...allePositionen(lv)].some((k) => k.pos.preisanteilLohn !== undefined);
  const zwei = (v: string) => fromScaled(toScaled(v, 2), 2);
  const sw = (t: string | undefined) => textEl('stichwort', (t ?? '').trim().slice(0, 60) || '-')!;
  const preisEl = (p: Position) => el('preis', {}, [
    ...(mitAnteilen && p.preisanteilLohn !== undefined && p.preisanteilSonstiges !== undefined
      ? [el('preisanteil1', {}, [zwei(p.preisanteilLohn)]), el('preisanteil2', {}, [zwei(p.preisanteilSonstiges)])] : []),
    el('gesamt', {}, [zwei(p.einheitspreis!)]),
  ]);
  const posEl = (p: Position) => el(p.typ === 'folgeposition' ? 'folgeposition' : 'ungeteilteposition', p.typ === 'folgeposition' ? { ftnr: p.ftnr ?? '' } : {}, [
    el('pos-eigenschaften', {}, compact([
      p.stichwortKurz !== undefined ? textEl('stichwort-kurz', p.stichwortKurz.slice(0, 50) || '-') : sw(p.stichwort),
      p.stichwortKurz !== undefined ? textEl('stichwort-luecke', p.stichwortLuecke ?? '') : undefined,
      textEl('einheit', einheitA2063(p.einheit)),
    ])),
    preisEl(p),
  ]);
  const hatPreis = (p: Position) => p.einheitspreis !== undefined && p.einheitspreis !== '';
  const lgs = lv.leistungsgruppen.flatMap((lg) => {
    const ulgs = lg.ulgs.flatMap((ulg) => {
      const gts = ulg.grundtexte.flatMap((gt) => {
        const ps = gt.positionen.filter(hatPreis);
        // Je Grundtextnummer entweder eine ungeteilte Position oder Folgepositionen
        const folge = ps.filter((p) => p.typ === 'folgeposition');
        const liste = folge.length ? folge : ps.slice(0, 1);
        return liste.length ? [el('grundtextnr', { nr: gt.nr }, liste.map(posEl))] : [];
      });
      return gts.length ? [el('ulg', { nr: ulg.nr }, [el('ulg-eigenschaften', {}, [sw(ulg.ueberschrift)]), el('positionen', {}, gts)])] : [];
    });
    return ulgs.length ? [el('lg', { nr: lg.nr }, [el('lg-eigenschaften', {}, [sw(lg.ueberschrift)]), el('ulg-liste', {}, ulgs)])] : [];
  });
  const root = el('onpr', {}, [
    el('metadaten', {}, [
      textEl('erstelltam', formatDateTime(new Date()))!,
      textEl('dateiname', `${lv.kenndaten.lvCode ?? 'LB'}.onpr`)!,
      textEl('programmsystem', PROGRAMMNAME)!,
      textEl('programmversion', PROGRAMMVERSION)!,
    ]),
    el('kenndaten-preisdatenbestand', {}, compact([
      textEl('bezeichnung', (kopf.bezeichnung ?? `Preise ${lv.kenndaten.lvBezeichnung ?? ''}`).trim().slice(0, 60) || 'Preisdatenbestand'),
      kontaktPlatzhalter('herausgeber', (kopf.preisherausgeber || 'Preisherausgeber').slice(0, 60)),
      textEl('datum', kopf.preisdatum ?? new Date().toISOString().slice(0, 10)),
      el('preisanteilmodell', {}, [mitAnteilen ? el('preisanteile') : el('keinepreisanteile')]),
      textEl('wkz', kopf.waehrung ?? lv.kenndaten.waehrung ?? 'EUR'),
      kopf.kommentar ? el('kommentar', {}, [el('p', {}, [kopf.kommentar])]) : undefined,
    ])),
    lbk ? lbKenndatenErgaenzen({ ...lbk, name: 'lbkenndaten' }, lv) : lbKenndatenStandard(lv, 'lbkenndaten'),
    el('lg-liste', {}, lgs),
  ]);
  return serializeXml(root, { prefix: '', namespace: A2063_NAMESPACE[version] });
}

function compact<T>(arr: (T | undefined)[]): T[] {
  return arr.filter((x): x is T => x !== undefined);
}

/** Preise und Kopf aus einer ONPR-Datei lesen */
export function onprLesen(xml: string): { kopf: OnprKopf; preise: LbPreis[] } {
  const { root } = parseXml(xml);
  if (lokal(root.name) !== 'onpr') throw new Error('Keine ONPR-Datei (Wurzel <onpr> erwartet).');
  const finde = (e: XmlElement, name: string): XmlElement | undefined => {
    for (const c of childElements(e)) { if (lokal(c.name) === name) return c; const t = finde(c, name); if (t) return t; }
    return undefined;
  };
  const t = (name: string) => { const x = finde(root, name); return x ? textOf(x)?.trim() || undefined : undefined; };
  const preise: LbPreis[] = [];
  const preisLesen = (e: XmlElement, nr: string): boolean => {
    const p = childElements(e).find((x) => lokal(x.name) === 'preis') ?? e;
    const wert = (n: string) => { const c = childElements(p).find((x) => lokal(x.name) === n); return c ? zahl(textOf(c)) : undefined; };
    const lohn = wert('preisanteil1'), sonst = wert('preisanteil2');
    const gesamt = wert('gesamt') ?? wert('einheitspreis') ?? wert('ep')
      ?? (lohn !== undefined && sonst !== undefined ? fromScaled(toScaled(lohn, 2) + toScaled(sonst, 2), 2) : undefined);
    if (gesamt === undefined) return false;
    preise.push({ nr: nr.replace(/\s/g, ''), gesamt, ...(lohn !== undefined && sonst !== undefined ? { lohn, sonstiges: sonst } : {}) });
    return true;
  };
  // Schemastruktur: lg-liste/lg/ulg-liste/ulg/positionen/grundtextnr/(ungeteilteposition|folgeposition)
  const gliederung = (e: XmlElement, prefix: string) => {
    for (const c of childElements(e)) {
      const n = lokal(c.name);
      if (n === 'lg' || n === 'ulg' || n === 'grundtextnr') gliederung(c, prefix + (c.attrs.nr ?? ''));
      else if (n === 'ungeteilteposition') preisLesen(c, prefix);
      else if (n === 'folgeposition') preisLesen(c, prefix + (c.attrs.ftnr ?? ''));
      else if (n === 'lg-liste' || n === 'ulg-liste' || n === 'positionen') gliederung(c, prefix);
    }
  };
  const lgListe = childElements(root).find((c) => lokal(c.name) === 'lg-liste');
  if (lgListe) gliederung(lgListe, '');
  const besuchen = (e: XmlElement) => {
    if (lokal(e.name) === 'lg-liste') return;
    const nr = e.attrs.nr ?? e.attrs.posnr ?? e.attrs.lbnr ?? (() => { const c = childElements(e).find((x) => ['nr', 'posnr', 'positionsnummer'].includes(lokal(x.name))); return c ? textOf(c)?.trim() : undefined; })();
    if (nr && lokal(e.name) !== 'lg' && lokal(e.name) !== 'ulg') {
      const p = childElements(e).find((x) => lokal(x.name) === 'preis') ?? e;
      const wert = (n: string) => { const c = childElements(p).find((x) => lokal(x.name) === n); return c ? zahl(textOf(c)) : undefined; };
      const lohn = wert('preisanteil1'), sonst = wert('preisanteil2');
      const gesamt = wert('gesamt') ?? wert('einheitspreis') ?? wert('ep')
        ?? (lohn !== undefined && sonst !== undefined ? fromScaled(toScaled(lohn, 2) + toScaled(sonst, 2), 2) : undefined);
      if (gesamt !== undefined) { preise.push({ nr: nr.replace(/\s/g, ''), gesamt, ...(lohn !== undefined && sonst !== undefined ? { lohn, sonstiges: sonst } : {}) }); return; }
    }
    for (const c of childElements(e)) besuchen(c);
  };
  // Ältere, flache Dateien (preis-liste/position nr="…")
  besuchen(root);
  const kd = childElements(root).find((c) => lokal(c.name) === 'kenndaten-preisdatenbestand');
  const kdText = (...pfad: string[]) => { let x: XmlElement | undefined = kd; for (const n of pfad) x = x ? childElements(x).find((c) => lokal(c.name) === n) : undefined; return x ? textOf(x)?.trim() || undefined : undefined; };
  return {
    kopf: {
      bezeichnung: kdText('bezeichnung'),
      preisherausgeber: t('preisherausgeber') ?? kdText('herausgeber', 'firma', 'name') ?? kdText('herausgeber', 'person', 'nachname'),
      preisdatum: t('preisdatum') ?? kdText('datum'),
      waehrung: t('wkz'),
      kommentar: kd ? kdText('kommentar') : t('kommentar'),
    },
    preise,
  };
}

/** Preise eines LB-Preisdatenträgers den Positionen zuordnen (über die Positionsnummer) */
export function lbPreiseEinlesen(lv: Leistungsverzeichnis, xml: string): { zugeordnet: number; unbekannt: string[]; kopf: OnprKopf } {
  const { kopf, preise } = onprLesen(xml);
  const jeNr = new Map<string, ReturnType<typeof allePositionen> extends Iterable<infer K> ? K : never>();
  for (const k of allePositionen(lv)) jeNr.set(posNr(k), k);
  let zugeordnet = 0;
  const unbekannt: string[] = [];
  for (const p of preise) {
    const k = jeNr.get(p.nr);
    if (!k) { unbekannt.push(p.nr); continue; }
    k.pos.einheitspreis = p.gesamt;
    if (p.lohn !== undefined) { k.pos.preisanteilLohn = p.lohn; k.pos.preisanteilSonstiges = p.sonstiges; }
    zugeordnet++;
  }
  return { zugeordnet, unbekannt, kopf };
}

/**
 * Zusatzangebots- bzw. Vertragsanpassungs-LV in das Auftrags-LV übernehmen: neue Positionen werden als
 * Nachtrag (neue Nachtragsnummer) eingefügt; Positionen, die es schon gibt, werden gemeldet und nicht verändert.
 */
export function zusatzLvEinlesen(ziel: Leistungsverzeichnis, quelle: Leistungsverzeichnis, bezeichnung?: string): { nachtrag: Nachtrag; positionen: number; vorhanden: string[] } {
  const vorhanden = new Set([...allePositionen(ziel)].map(posNr));
  ziel.abrechnung ??= leereAbrechnung();
  const nt = nachtragAnlegen(ziel, bezeichnung?.trim() || quelle.kenndaten.lvBezeichnung || 'Zusatzangebot');
  for (const k of allePositionen(quelle)) k.pos.nachtrag = nt.nr;
  const erg = lvEinfuegen(ziel, quelle, 'zusammenfuehren');
  const dopp = [...allePositionen(quelle)].map(posNr).filter((n) => vorhanden.has(n));
  if (!erg.positionen) ziel.abrechnung.nachtraege = ziel.abrechnung.nachtraege.filter((n) => n.id !== nt.id);
  return { nachtrag: nt, positionen: erg.positionen, vorhanden: dopp };
}

