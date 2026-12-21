/**
 * ONRE – Abrechnungsdatei nach ÖNORM A 2063 (Teil- bzw. Schlussrechnung als Datenträger).
 *
 * Aufbau (wie in der Praxis ausgetauscht):
 *  - lvkenndaten (wie ONLV, zusätzlich auftragcode)
 *  - abschlagsrechnung bzw. schlussrechnung mit Rechnungsnummer und -datum
 *    - leistungsteiltabelle
 *    - mengenberechnung: Aufmaßblätter (ambl) mit Rechenansätzen je Position
 *    - rechnungsbetraege: LV-Gliederung mit allen abgerechneten Positionen; je Position die
 *      kumulierten Mengen getrennt nach Leistungszeitraum (lz = JJJJ-MM), Summen je ULG/LG und Gesamt
 */
import { leereAbrechnung, rechnungsMenge, abrechenbar, type Rechnung } from './abrechnung.js';
import { blattAuswerten, mitFaktor, type Aufmassblatt, type AufmassblattZeile } from './aufmassblatt.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsgruppe, type Leistungsverzeichnis, type Position } from './model.js';
import { readKenndaten, readLg } from './onlv/import.js';
import { ONLV_NAMESPACE_2015, PROGRAMMNAME, PROGRAMMVERSION, formatDateTime, writeKenndaten } from './onlv/export.js';
import { monatVon } from './rechnungswesen.js';
import { fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';
import { child, childElements, childText, el, parseXml, serializeXml, textEl, textOf, type XmlElement } from './xml/tree.js';

export interface OnreMenge { lz?: string; akz?: string; menge: string }

export interface OnrePosition {
  key: string;
  lg: string; ulg: string; gtnr: string; ftnr?: string; mfv?: string;
  stichwort?: string;
  einheit?: string;
  ep?: string;
  mengen: OnreMenge[];
  /** Summe aller Leistungszeiträume (kumulierte Menge) */
  menge: string;
}

export interface OnreDatei {
  art: 'teil' | 'schluss';
  /** Name des Rechnungselements in der Datei */
  element: string;
  nr: number;
  rechnungsnummer?: string;
  datum?: string;
  dateiname?: string;
  programmsystem?: string;
  lv: Leistungsverzeichnis;
  positionen: OnrePosition[];
  blaetter: Aufmassblatt[];
  nachlassProzent?: string;
  /** Gesamtleistung laut Datei (vor bzw. nach Nachlass) */
  summe?: string;
  summeInklNachlass?: string;
}

const RECHNUNGS_ELEMENTE = ['abschlagsrechnung', 'teilrechnung', 'schlussrechnung', 'rechnung'];
const menge3 = (v: string) => fromScaled(toScaled(normalizeDecimal(v.replace(',', '.')) ?? '0', 3), 3);
const betrag2 = (v: bigint) => fromScaled(v, 2);
/** Betrag = Menge (3 NK) × Preis (2 NK), kaufmännisch auf 2 NK */
const mal = (menge: string, preis: string) => {
  const p = toScaled(menge, 3) * toScaled(preis, 2);
  const s = p < 0n ? -1n : 1n;
  return (s * ((s * p + 500n) / 1000n));
};

// ---------------------------------------------------------------------------
// Import

export function onreLesen(text: string, dateiname?: string): OnreDatei {
  const { root, namespace, rootDeclarations } = parseXml(text);
  if (root.name !== 'onre') throw new Error(`Keine ONRE-Datei: Wurzelelement ist <${root.name}>, erwartet <onre>`);
  const meta = child(root, 'metadaten');
  const re = childElements(root).find((e) => RECHNUNGS_ELEMENTE.includes(e.name)) ?? childElements(root).find((e) => child(e, 'rechnungsbetraege'));
  if (!re) throw new Error('Die ONRE-Datei enthält keine Rechnung.');
  const kd = child(root, 'lvkenndaten');
  const betraege = child(re, 'rechnungsbetraege');
  const gl = betraege && child(betraege, 'gliederung-lg');

  const lv: Leistungsverzeichnis = {
    id: newId('lv'), art: 'angebots-lv',
    quelle: { format: 'ONLV', dateiname: dateiname ?? (meta && childText(meta, 'dateiname')), namespace, rootDeclarations,
      programmsystem: meta && childText(meta, 'programmsystem'), programmversion: meta && childText(meta, 'programmversion'), erstelltAm: meta && childText(meta, 'erstelltam') },
    kenndaten: kd ? readKenndaten(kd) : {},
    leistungsbuecher: [], leistungsgruppen: [], kopfbereiche: [],
  };
  const lt = child(re, 'leistungsteiltabelle');
  if (lt) lv.kopfbereiche.push(lt);
  const positionen: OnrePosition[] = [];
  if (gl) {
    const extra: XmlElement[] = [];
    for (const c of childElements(gl)) {
      if (c.name === 'preiserstellungsverfahren') lv.preiserstellungsverfahren = textOf(c);
      else if (c.name === 'lb' || c.name === 'erglb') lv.leistungsbuecher.push(c);
      else if (c.name === 'lg-liste') lv.leistungsgruppen = childElements(c, 'lg').map((e) => lgAusOnre(e, positionen));
      else extra.push(c);
    }
    if (extra.length) lv.gliederungExtra = extra;
  }
  const gs = betraege && child(betraege, 'gesamtleistungssumme');
  const nl = gs && child(gs, 'nachlass');
  const nlP = nl && childText(nl, 'summe-prozent');
  if (nlP && toScaled(nlP, 3) !== 0n) lv.nachlassProzent = normalizeDecimal(nlP.replace(/^-/, '')) ?? undefined;
  const nr = Number(re.attrs.nr ?? childText(re, 'rechnungsnummer')) || 1;
  const blaetter = blaetterAusOnre(re, nr);
  return {
    art: re.name === 'schlussrechnung' ? 'schluss' : 'teil', element: re.name, nr,
    rechnungsnummer: childText(re, 'rechnungsnummer'), datum: childText(re, 'rechnungsdatum')?.slice(0, 10),
    dateiname: lv.quelle?.dateiname, programmsystem: lv.quelle?.programmsystem,
    lv, positionen, blaetter,
    nachlassProzent: lv.nachlassProzent,
    summe: gs && childText(child(gs, 'summe') ?? gs, 'gesamt'),
    summeInklNachlass: gs && (child(gs, 'summe-inkl-na') ? childText(child(gs, 'summe-inkl-na')!, 'gesamt') : undefined),
  };
}

function lgAusOnre(e: XmlElement, out: OnrePosition[]): Leistungsgruppe {
  const lg = readLg(e);
  const eig = (x: { extra?: XmlElement[]; ueberschrift?: string; extraOuter?: XmlElement[]; order?: string[] }) => {
    const sw = x.extra?.find((c) => c.name === 'stichwort');
    if (sw && x.ueberschrift === undefined) { x.ueberschrift = textOf(sw); x.extra = x.extra!.filter((c) => c !== sw); if (!x.extra.length) delete x.extra; x.order = x.order?.map((n) => (n === 'stichwort' ? 'ueberschrift' : n)); }
    x.extraOuter = x.extraOuter?.filter((c) => !/-summe$/.test(c.name));
    if (!x.extraOuter?.length) delete x.extraOuter;
  };
  eig(lg);
  for (const ulg of lg.ulgs) {
    eig(ulg);
    for (const gt of ulg.grundtexte) for (const p of gt.positionen) {
      const erg = p.extraOuter?.find((c) => c.name === 'positionsergebnis');
      p.extraOuter = p.extraOuter?.filter((c) => c !== erg);
      if (!p.extraOuter?.length) delete p.extraOuter;
      const mengen: OnreMenge[] = erg ? childElements(erg, 'menge').map((m) => ({ menge: menge3(textOf(m) ?? '0'), ...(m.attrs.lz ? { lz: m.attrs.lz } : {}), ...(m.attrs.akz ? { akz: m.attrs.akz } : {}) })) : [];
      const summe = mengen.reduce((s, m) => s + toScaled(m.menge, 3), 0n);
      out.push({ key: positionsSchluessel(`${lg.nr}${ulg.nr}${gt.nr}${p.ftnr ?? ''}`, p.mfv), lg: lg.nr, ulg: ulg.nr, gtnr: gt.nr, ftnr: p.ftnr, mfv: p.mfv,
        stichwort: p.stichwort ?? p.stichwortKurz, einheit: p.einheit, ep: p.einheitspreis, mengen, menge: fromScaled(summe, 3) });
    }
  }
  return lg;
}

function blaetterAusOnre(re: XmlElement, nr: number): Aufmassblatt[] {
  const mb = child(re, 'mengenberechnung');
  if (!mb) return [];
  return childElements(mb, 'ambl').map((a) => {
    const zeilen: AufmassblattZeile[] = [];
    let lz: string | undefined;
    for (const p of childElements(a, 'p')) {
      const pn = child(p, 'posnr');
      const key = pn ? positionsSchluessel(`${childText(pn, 'lg') ?? ''}${childText(pn, 'ulg') ?? ''}${childText(pn, 'gtnr') ?? ''}${childText(pn, 'ftnr') ?? ''}`, childText(pn, 'mfv') ?? '') : '';
      lz ??= childText(p, 'lz');
      const ber = child(p, 'berechnung');
      let text: string[] = [];
      for (const z of ber ? childElements(ber) : []) {
        if (z.name === 'k') text.push(textOf(z) ?? '');
        else if (z.name === 'a') {
          zeilen.push({ id: newId('az'), position: key, formel: childText(z, 'rechenansatz') ?? '', ...(text.length ? { text: text.join(' / ') } : {}) });
          text = [];
        }
      }
      if (text.length) zeilen.push({ id: newId('az'), position: key, formel: '', text: text.join(' / '), hilfe: true });
    }
    const bis = lz && /^\d{4}-\d{2}$/.test(lz) ? monatsende(lz) : undefined;
    return { id: newId('bl'), nr: a.attrs.nr ?? '', bezeichnung: childText(a, 'bezeichnung')?.trim() || undefined, rechnungNr: nr, status: 'eingereicht', ...(bis ? { leistungVon: `${lz}-01`, leistungBis: bis } : {}), zeilen } satisfies Aufmassblatt;
  });
}

const monatsende = (lz: string) => {
  const [j, m] = lz.split('-').map(Number);
  return `${lz}-${String(new Date(Date.UTC(j!, m!, 0)).getUTCDate()).padStart(2, '0')}`;
};

export interface OnreUebernahme {
  rechnung: Rechnung;
  uebernommen: number;
  /** Positionen der Datei, die im LV fehlen */
  unbekannt: string[];
  /** Einheitspreise, die vom LV abweichen */
  preisabweichungen: { key: string; lv?: string; datei?: string }[];
  blaetter: number;
  /** Rechnungsbetrag laut Datei und laut Programm (nach Nachlass) */
  summeDatei?: string;
}

/**
 * Übernimmt eine ONRE-Rechnung in die Abrechnung eines LV: die kumulierten Mengen werden
 * als eingereichte Mengen der Rechnung mit derselben Nummer gesetzt (angelegt, wenn sie fehlt),
 * die Aufmaßblätter der Datei ersetzen gleichnamige Blätter dieser Rechnung.
 */
export function onreUebernehmen(lv: Leistungsverzeichnis, d: OnreDatei): OnreUebernahme {
  lv.abrechnung ??= leereAbrechnung();
  const a = lv.abrechnung;
  const lvPos = new Map<string, Position>();
  for (const k of allePositionen(lv)) lvPos.set(positionsSchluessel(k.nr, k.pos.mfv), k.pos);
  let r = a.rechnungen.find((x) => x.nr === d.nr);
  if (!r) {
    if (a.rechnungen.some((x) => x.art === 'schluss')) throw new Error('Es gibt bereits eine Schlussrechnung.');
    r = { id: newId('re'), nr: d.nr, art: d.art, status: 'eingereicht', mengen: {} };
    a.rechnungen.push(r);
    a.rechnungen.sort((x, y) => x.nr - y.nr);
  }
  r.art = d.art;
  if (r.status === 'entwurf') r.status = 'eingereicht';
  if (d.datum) r.datum = d.datum;
  if (d.rechnungsnummer) r.rechnungsNrAn = d.rechnungsnummer;
  if (d.summeInklNachlass ?? d.summe) r.betragAn = d.summeInklNachlass ?? d.summe;
  const lzs = d.positionen.flatMap((p) => p.mengen.map((m) => m.lz)).filter((x): x is string => !!x && /^\d{4}-\d{2}$/.test(x)).sort();
  if (lzs.length) r.leistungBis = monatsende(lzs[lzs.length - 1]!);
  // Mengen der Datei ersetzen die eingereichten Mengen (geprüfte bleiben erhalten)
  for (const m of Object.values(r.mengen)) { delete m.eingereicht; delete m.zeitraeume; delete m.ausmass; }
  const unbekannt: string[] = [];
  const preisabweichungen: OnreUebernahme['preisabweichungen'] = [];
  let n = 0;
  for (const p of d.positionen) {
    const lp = lvPos.get(p.key);
    if (!lp) { unbekannt.push(p.key); continue; }
    if (p.ep !== undefined && (lp.einheitspreis === undefined || toScaled(lp.einheitspreis, 2) !== toScaled(p.ep, 2))) preisabweichungen.push({ key: p.key, lv: lp.einheitspreis, datei: p.ep });
    const m = (r.mengen[p.key] ??= {});
    m.eingereicht = p.menge;
    m.zeitraeume = p.mengen.filter((x) => x.lz).map((x) => ({ lz: x.lz!, menge: x.menge, ...(x.akz ? { akz: x.akz } : {}) }));
    if (!m.zeitraeume.length) delete m.zeitraeume;
    n++;
  }
  for (const [k, m] of Object.entries(r.mengen)) if (!Object.keys(m).length) delete r.mengen[k];
  const nrn = new Set(d.blaetter.map((b) => b.nr));
  a.aufmassblaetter = [...(a.aufmassblaetter ?? []).filter((b) => !(b.rechnungNr === d.nr && nrn.has(b.nr))), ...structuredClone(d.blaetter)];
  return { rechnung: r, uebernommen: n, unbekannt, preisabweichungen, blaetter: d.blaetter.length, summeDatei: d.summeInklNachlass ?? d.summe };
}

/** Neues Auftrags-LV aus einer ONRE-Datei (nur abgerechnete Positionen) samt Rechnung */
export function lvAusOnre(d: OnreDatei): { lv: Leistungsverzeichnis; uebernahme: OnreUebernahme } {
  const lv = structuredClone(d.lv);
  lv.id = newId('lv');
  if (!lv.kenndaten.lvBezeichnung) lv.kenndaten.lvBezeichnung = d.dateiname?.replace(/\.onre$/i, '');
  const uebernahme = onreUebernehmen(lv, d);
  return { lv, uebernahme };
}

// ---------------------------------------------------------------------------
// Export

export interface OnreExportOptionen {
  /** Aufmaßblätter der Rechnung mitgeben (Standard: ja) */
  mitBlaettern?: boolean;
  erstelltAm?: Date;
  dateiname?: string;
}

interface Summe { pa1: bigint; pa2: bigint; g: bigint }
const plus = (a: Summe, b: Summe): Summe => ({ pa1: a.pa1 + b.pa1, pa2: a.pa2 + b.pa2, g: a.g + b.g });
const NULL: Summe = { pa1: 0n, pa2: 0n, g: 0n };

/** Mengen je Leistungszeitraum: aus der Datei übernommen oder aus den Zuwächsen der Rechnungen */
export function mengenNachZeitraum(lv: Leistungsverzeichnis, r: Rechnung, key: string): OnreMenge[] {
  const gesamt = rechnungsMenge(r, key, lv);
  if (gesamt === undefined) return [];
  const zr = r.mengen[key]?.zeitraeume;
  if (zr?.length && zr.reduce((s, x) => s + toScaled(x.menge, 3), 0n) === toScaled(gesamt, 3)) return zr.map((x) => ({ ...x }));
  const out = new Map<string, bigint>();
  let vorher = 0n;
  for (const x of [...(lv.abrechnung?.rechnungen ?? [])].filter((x) => x.nr <= r.nr).sort((p, q) => p.nr - q.nr)) {
    const m = rechnungsMenge(x, key, lv);
    if (m === undefined) continue;
    const v = toScaled(m, 3);
    const lz = monatVon(x.leistungBis ?? x.datum) ?? '';
    out.set(lz, (out.get(lz) ?? 0n) + v - vorher);
    vorher = v;
  }
  return [...out].filter(([, v]) => v !== 0n).map(([lz, v]) => ({ ...(lz ? { lz } : {}), menge: fromScaled(v, 3) }));
}

export function exportOnre(lv: Leistungsverzeichnis, rechnungNr: number, o: OnreExportOptionen = {}): string {
  const r = lv.abrechnung?.rechnungen.find((x) => x.nr === rechnungNr);
  if (!r) throw new Error(`Rechnung ${rechnungNr} nicht gefunden.`);
  const mitAnteilen = !!lv.kenndaten.preisanteilmodell && childElements(lv.kenndaten.preisanteilmodell).some((c) => c.name === 'preisanteile');
  const preisEl = (p: Position) => {
    const g = p.einheitspreis ?? '0';
    const pa2 = p.preisanteilSonstiges ?? '0';
    const pa1 = p.preisanteilLohn ?? fromScaled(toScaled(g, 2) - toScaled(pa2, 2), 2);
    return el('preis', {}, mitAnteilen ? [textEl('preisanteil1', fromScaled(toScaled(pa1, 2), 2))!, textEl('preisanteil2', fromScaled(toScaled(pa2, 2), 2))!, textEl('gesamt', fromScaled(toScaled(g, 2), 2))!] : [textEl('gesamt', fromScaled(toScaled(g, 2), 2))!]);
  };
  const summeEl = (name: string, s: Summe) => el(name, {}, mitAnteilen ? [textEl('preisanteil1', betrag2(s.pa1))!, textEl('preisanteil2', betrag2(s.pa2))!, textEl('gesamt', betrag2(s.g))!] : [textEl('gesamt', betrag2(s.g))!]);
  const summen = (name: string, s: Summe) => el(name, {}, [summeEl('summe', s), summeEl('summe-inkl-na', s)]);

  let gesamt = NULL;
  const lgs: XmlElement[] = [];
  for (const lg of lv.leistungsgruppen) {
    let lgS = NULL;
    const ulgs: XmlElement[] = [];
    for (const ulg of lg.ulgs) {
      let ulgS = NULL;
      const gts: XmlElement[] = [];
      for (const gt of ulg.grundtexte) {
        const ps: XmlElement[] = [];
        for (const p of gt.positionen) {
          if (!abrechenbar(lv, p)) continue;
          const key = positionsSchluessel(`${lg.nr}${ulg.nr}${gt.nr}${p.ftnr ?? ''}`, p.mfv);
          const mengen = mengenNachZeitraum(lv, r, key);
          if (!mengen.length) continue;
          const summe = fromScaled(mengen.reduce((s, x) => s + toScaled(x.menge, 3), 0n), 3);
          const g = mal(summe, p.einheitspreis ?? '0');
          const pa2 = mitAnteilen ? mal(summe, p.preisanteilSonstiges ?? '0') : 0n;
          ulgS = plus(ulgS, { g, pa2, pa1: g - pa2 });
          const typ = p.typ === 'ungeteilteposition' || p.ftnr === undefined ? 'ungeteilteposition' : 'folgeposition';
          ps.push(el(typ, { ...(typ === 'folgeposition' ? { ftnr: p.ftnr ?? '' } : {}), mfv: p.mfv ?? '' }, [
            el('pos-eigenschaften', {}, compact([
              p.stichwortKurz !== undefined ? textEl('stichwort-kurz', p.stichwortKurz) : textEl('stichwort', p.stichwort ?? ''),
              p.stichwortKurz !== undefined ? textEl('stichwort-luecke', p.stichwortLuecke ?? '') : undefined,
              textEl('einheit', p.einheit ?? ''),
              preisEl(p),
              textEl('leistungsteil', p.leistungsteil ?? '1'),
            ])),
            el('positionsergebnis', {}, mengen.map((m) => el('menge', { lz: m.lz ?? '', akz: m.akz ?? '' }, [m.menge]))),
          ]));
        }
        if (ps.length) gts.push(el('grundtextnr', { nr: gt.nr }, ps));
      }
      if (!gts.length) continue;
      ulgs.push(el('ulg', { nr: ulg.nr }, [el('ulg-eigenschaften', {}, [textEl('stichwort', ulg.ueberschrift ?? '')!]), el('positionen', {}, gts), summen('ulg-summe', ulgS)]));
      lgS = plus(lgS, ulgS);
    }
    if (!ulgs.length) continue;
    lgs.push(el('lg', { nr: lg.nr }, [el('lg-eigenschaften', {}, [textEl('stichwort', lg.ueberschrift ?? '')!]), el('ulg-liste', {}, ulgs), summen('lg-summe', lgS)]));
    gesamt = plus(gesamt, lgS);
  }

  const nlP = lv.nachlassProzent && toScaled(lv.nachlassProzent, 3) !== 0n ? lv.nachlassProzent : undefined;
  const nlVon = (x: bigint) => (nlP ? -((toScaled(nlP, 3) * x * 2n + (x < 0n ? -100_000n : 100_000n)) / 200_000n) : 0n);
  const nl: Summe = { pa1: 0n, pa2: nlVon(gesamt.pa2), g: nlVon(gesamt.g) };
  nl.pa1 = nl.g - nl.pa2;
  const gesamtEl = el('gesamtleistungssumme', {}, compact([
    summeEl('summe', gesamt),
    nlP ? el('nachlass', {}, [textEl('summe-prozent', `-${fromScaled(toScaled(nlP, 2), 2)}`)!, summeEl('ergebnis', nl)]) : undefined,
    summeEl('summe-inkl-na', plus(gesamt, nl)),
  ]));

  const blaetter = o.mitBlaettern === false ? [] : (lv.abrechnung?.aufmassblaetter ?? []).filter((b) => b.rechnungNr === r.nr && !b.abgrenzung);
  const lzStd = monatVon(r.leistungBis ?? r.datum) ?? '';
  const posInfo = new Map<string, { lg: string; ulg: string; gt: string; p: Position }>();
  for (const k of allePositionen(lv)) posInfo.set(positionsSchluessel(k.nr, k.pos.mfv), { lg: k.lg.nr, ulg: k.ulg.nr, gt: k.gt.nr, p: k.pos });
  const ambl = blaetter.map((b) => {
    const aw = blattAuswerten(lv, b);
    const lz = monatVon(b.leistungBis) ?? lzStd;
    // Aufeinanderfolgende Zeilen derselben Position bilden einen Positionsblock (Reihenfolge bleibt erhalten)
    const gruppen: [string, AufmassblattZeile[]][] = [];
    for (const z of b.zeilen) {
      if (z.gestrichen) continue;
      const letzte = gruppen[gruppen.length - 1];
      if (letzte?.[0] === z.position) letzte[1].push(z); else gruppen.push([z.position, [z]]);
    }
    const ps = gruppen.flatMap(([key, zs]) => {
      const info = posInfo.get(key);
      if (!info) return [];
      const ber: XmlElement[] = [];
      let summe = 0n;
      for (const z of zs) {
        if (z.text) ber.push(textEl('k', z.text)!);
        const f = mitFaktor((z.korrektur?.trim() ? z.korrektur : z.formel).trim(), z.faktor);
        if (!f) continue;
        const w = aw.zeilen[z.id]?.geprueft.wert ?? '0.000';
        if (!z.hilfe) summe += toScaled(w, 3);
        ber.push(el('a', {}, [textEl('rechenansatz', f)!, textEl('ergebnis', fromScaled(toScaled(w, 3), 3))!]));
      }
      return [el('p', {}, compact([
        el('posnr', {}, compact([textEl('lg', info.lg), textEl('ulg', info.ulg), textEl('gtnr', info.gt), info.p.ftnr ? textEl('ftnr', info.p.ftnr) : undefined, info.p.mfv ? textEl('mfv', info.p.mfv) : undefined])),
        textEl('stichwort', info.p.stichwort ?? info.p.stichwortKurz ?? ''),
        textEl('eh', info.p.einheit ?? ''),
        textEl('lz', lz),
        el('akz'),
        el('berechnung', {}, ber),
        textEl('ergebnis', fromScaled(summe, 3)),
      ]))];
    });
    return el('ambl', { nr: b.nr }, [textEl('bezeichnung', b.bezeichnung ?? '')!, ...ps]);
  });

  const lt = lv.kopfbereiche.find((k) => k.name === 'leistungsteiltabelle')
    ?? el('leistungsteiltabelle', {}, [el('leistungsteil', { nr: '1' }, [textEl('bezeichnung', 'Leistungsteil 1')!, ...(mitAnteilen ? [el('definition-preisanteil1', {}, [el('festpreise')]), el('definition-preisanteil2', {}, [el('festpreise')])] : [])])]);
  const reName = r.art === 'schluss' ? 'schlussrechnung' : 'abschlagsrechnung';
  const reEl = el(reName, { nr: String(r.nr) }, compact([
    textEl('rechnungsnummer', r.rechnungsNrAn ?? String(r.nr)),
    textEl('rechnungsdatum', r.datum),
    lt,
    ambl.length ? el('mengenberechnung', {}, ambl) : undefined,
    el('rechnungsbetraege', {}, [
      el('gliederung-lg', {}, compact([textEl('preiserstellungsverfahren', lv.preiserstellungsverfahren), ...lv.leistungsbuecher, ...(lv.gliederungExtra ?? []), el('lg-liste', {}, lgs)])),
      gesamtEl,
    ]),
  ]));
  const dateiname = o.dateiname ?? `${(lv.kenndaten.lvBezeichnung ?? 'LV').replace(/[\\/:*?"<>|]/g, '_')} ${r.nr}.${r.art === 'schluss' ? 'SR' : 'TR'}.onre`;
  const root = el('onre', {}, [
    el('metadaten', {}, compact([textEl('erstelltam', formatDateTime(o.erstelltAm ?? new Date())), textEl('dateiname', dateiname), textEl('programmsystem', PROGRAMMNAME), textEl('programmversion', PROGRAMMVERSION)])),
    writeKenndaten(lv.kenndaten, 'lvkenndaten'),
    reEl,
  ]);
  const namespace = ONLV_NAMESPACE_2015;
  return serializeXml(root, { prefix: '', namespace, rootDeclarations: { xmlns: namespace } });
}

function compact<T>(xs: (T | undefined)[]): T[] {
  return xs.filter((x): x is T => x !== undefined);
}
