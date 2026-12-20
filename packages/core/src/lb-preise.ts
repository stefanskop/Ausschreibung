/**
 * Preise zu LB-Positionen (ÖNORM A 2063 „ONPR“, LB-Preisdatenträger) sowie das Einlesen eines
 * Zusatzangebots- bzw. Vertragsanpassungs-LV in ein Auftrags-LV.
 *
 * ONPR laut Norm: LB-Kenndaten, Kopf des Preisdatenträgers (Preisherausgeber, Datum, Aufteilung in
 * Preisanteil 1/2 ja/nein, Währung, Kommentar z.B. Quelle) und je LB-Position der Preis, bei Aufteilung
 * auch die Preisanteile. Geschrieben wird:
 *
 *   <onpr><metadaten/><lbkenndaten/>
 *     <preiskenndaten><preisherausgeber/><preisdatum/><preisanteilmodell/><wkz/><kommentar/></preiskenndaten>
 *     <preis-liste><position nr="041801A"><preis><preisanteil1/><preisanteil2/><gesamt/></preis></position>…</preis-liste>
 *   </onpr>
 *
 * Eingelesen wird tolerant: jedes Element mit Positionsnummer (Attribut nr/posnr/lbnr oder Kindelement)
 * und einem Preis (gesamt/einheitspreis/ep bzw. preisanteil1+2) wird über die Positionsnummer zugeordnet.
 */
import type { Leistungsverzeichnis } from './model.js';
import { allePositionen } from './lv-ops.js';
import { lvEinfuegen } from './lv-werkzeuge.js';
import { leereAbrechnung, nachtragAnlegen, type Nachtrag } from './abrechnung.js';
import { childElements, el, parseXml, serializeXml, textEl, textOf, type XmlElement } from './xml/tree.js';
import { fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { formatDateTime, ONLV_NAMESPACE_2015, PROGRAMMNAME, PROGRAMMVERSION } from './onlv/export.js';

export interface LbPreis { nr: string; gesamt: string; lohn?: string; sonstiges?: string }

export interface OnprKopf {
  preisherausgeber?: string;
  preisdatum?: string;
  waehrung?: string;
  kommentar?: string;
}

const lokal = (n: string) => n.replace(/^.*:/, '');
const zahl = (v?: string) => (v === undefined ? undefined : normalizeDecimal(v.trim().replace(/\s/g, '').replace(/,(?=\d+$)/, '.')));
const posNr = (k: { nr: string; pos: { mfv?: string } }) => k.nr + (k.pos.mfv ?? '');

/** Preise aus dem LB (bzw. LV) als ONPR-Datei */
export function exportOnpr(lv: Leistungsverzeichnis, kopf: OnprKopf = {}): string {
  const lbk = lv.leistungsbuecher.find((e) => e.name === 'lb' || e.name === 'lbkenndaten');
  const mitAnteilen = [...allePositionen(lv)].some((k) => k.pos.preisanteilLohn !== undefined);
  const positionen: XmlElement[] = [];
  for (const k of allePositionen(lv)) {
    const p = k.pos;
    if (p.einheitspreis === undefined || p.einheitspreis === '') continue;
    const zwei = (v: string) => fromScaled(toScaled(v, 2), 2);
    positionen.push(el('position', { nr: posNr(k) }, [el('preis', {}, [
      ...(mitAnteilen && p.preisanteilLohn !== undefined && p.preisanteilSonstiges !== undefined
        ? [el('preisanteil1', {}, [zwei(p.preisanteilLohn)]), el('preisanteil2', {}, [zwei(p.preisanteilSonstiges)])] : []),
      el('gesamt', {}, [zwei(p.einheitspreis)]),
    ])]));
  }
  const root = el('onpr', {}, [
    el('metadaten', {}, [
      textEl('erstelltam', formatDateTime(new Date()))!,
      textEl('dateiname', `${lv.kenndaten.lvCode ?? 'LB'}.onpr`)!,
      textEl('programmsystem', PROGRAMMNAME)!,
      textEl('programmversion', PROGRAMMVERSION)!,
    ]),
    lbk ? { ...lbk, name: 'lbkenndaten' } : el('lbkenndaten', {}, [
      textEl('bezeichnung', lv.kenndaten.lvBezeichnung ?? 'Leistungsbeschreibung')!,
      textEl('lbkennung', (lv.kenndaten.lvCode ?? 'XX').replace(/^LB-/, ''))!,
    ]),
    el('preiskenndaten', {}, [
      textEl('preisherausgeber', kopf.preisherausgeber ?? ''),
      textEl('preisdatum', kopf.preisdatum ?? new Date().toISOString().slice(0, 10)),
      el('preisanteilmodell', {}, [mitAnteilen ? el('preisanteile') : el('keinepreisanteile')]),
      textEl('wkz', kopf.waehrung ?? lv.kenndaten.waehrung ?? 'EUR'),
      ...(kopf.kommentar ? [textEl('kommentar', kopf.kommentar)!] : []),
    ].filter((x): x is XmlElement => !!x)),
    el('preis-liste', {}, positionen),
  ]);
  const ns = lv.quelle?.namespace || ONLV_NAMESPACE_2015;
  return serializeXml(root, { prefix: '', namespace: ns });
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
  const besuchen = (e: XmlElement) => {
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
  besuchen(root);
  return { kopf: { preisherausgeber: t('preisherausgeber'), preisdatum: t('preisdatum'), waehrung: t('wkz'), kommentar: t('kommentar') }, preise };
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

