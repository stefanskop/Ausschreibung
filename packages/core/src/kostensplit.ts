/**
 * Kostensplit: Rechnungen eines Auftrags auf Kostenträger (Bauteile, Förderstellen, Miteigentümer) aufteilen.
 *
 * Aufgeteilt wird die kumulierte Leistung je Position. Es gilt der jeweils genaueste Schlüssel:
 * Position, dann Top-Mengen (falls gewählt), dann Leistungsgruppe, dann der Standardschlüssel.
 * Regie und Aufschläge ohne Leistungsgruppe folgen dem Standardschlüssel bzw. der Leistung. Nachlass, Preisgleitung und
 * Rücklass werden im Verhältnis der Leistung verteilt. Rundungsreste gehen an die größten Restbeträge,
 * damit die Anteile auf den Cent die Rechnung ergeben.
 */
import { abrechenbar, abrechnungsstand, zaehltInAbrechnung } from './abrechnung.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { betrag, divRound, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export interface Kostentraeger {
  id: string;
  nr: string;
  bezeichnung: string;
  /** Anteil am Standardschlüssel in % */
  prozent?: string;
  kostengruppe?: string;
  /** Zugehöriger Top (Wohnung, Bauteil) für die Aufteilung nach Top-Mengen */
  top?: string;
}

/** Anteile in % je Kostenträger; sie zählen als Verhältnis, auch wenn die Summe nicht 100 ergibt */
export type Verteilung = Record<string, string>;

export interface Kostensplit {
  traeger: Kostentraeger[];
  /** Abweichender Schlüssel je Leistungsgruppe */
  lgs?: Record<string, Verteilung>;
  /** Abweichender Schlüssel je Position (Positionsschlüssel) */
  positionen?: Record<string, Verteilung>;
  /** Positionen mit Top-Mengen nach diesen aufteilen */
  nachTops?: boolean;
}

/** Sammelzeile für Beträge ohne Schlüssel */
export const OHNE_TRAEGER = '';

export interface SplitZeile {
  traegerId: string;
  nr: string;
  bezeichnung: string;
  kostengruppe?: string;
  /** Anteil an der Auftragssumme */
  auftrag: string;
  /** Kumulierte Leistung aus LV-Positionen je Leistungsgruppe */
  jeLg: Record<string, string>;
  /** Kumulierte Gesamtleistung nach Nachlass, Aufschlägen und Preisgleitung */
  gesamtleistung: string;
  anteilProzent: string;
  ruecklass: string;
  bisherige: string;
  netto: string;
  ust: string;
  brutto: string;
}

export interface RechnungsSplit {
  rechnungId: string;
  nr: number;
  zeilen: SplitZeile[];
  summe: Pick<SplitZeile, 'auftrag' | 'gesamtleistung' | 'ruecklass' | 'bisherige' | 'netto' | 'ust' | 'brutto'>;
}

export function neuerKostentraeger(split: Kostensplit | undefined, bezeichnung = ''): Kostentraeger {
  const max = Math.max(0, ...(split?.traeger ?? []).map((t) => Number(/\d+/.exec(t.nr)?.[0] ?? 0)));
  return { id: newId('kt'), nr: String(max + 1), bezeichnung };
}

/** Summe der Anteile einer Verteilung */
export const verteilungSumme = (v: Verteilung | undefined): string => fromScaled(Object.values(v ?? {}).reduce((s, x) => s + toScaled(x, 4), 0n), 4);

const standard = (s: Kostensplit): Verteilung => Object.fromEntries(s.traeger.filter((t) => toScaled(t.prozent, 4) > 0n).map((t) => [t.id, t.prozent!]));

/** Gültiger Schlüssel einer Position und woher er kommt */
export function splitSchluessel(s: Kostensplit, lg: string, key: string, pos?: Position): { verteilung: Verteilung; herkunft: 'position' | 'tops' | 'lg' | 'standard' | 'ohne' } {
  const gueltig = (v?: Verteilung) => {
    const e = Object.entries(v ?? {}).filter(([id, x]) => toScaled(x, 4) > 0n && s.traeger.some((t) => t.id === id));
    return e.length ? Object.fromEntries(e) : undefined;
  };
  const p = gueltig(s.positionen?.[key]);
  if (p) return { verteilung: p, herkunft: 'position' };
  if (s.nachTops && pos?.topMengen) {
    const t: Verteilung = {};
    for (const x of s.traeger) if (x.top && pos.topMengen[x.top]) t[x.id] = pos.topMengen[x.top]!;
    const v = gueltig(t);
    if (v) return { verteilung: v, herkunft: 'tops' };
  }
  const l = gueltig(s.lgs?.[lg]);
  if (l) return { verteilung: l, herkunft: 'lg' };
  const d = gueltig(standard(s));
  return d ? { verteilung: d, herkunft: 'standard' } : { verteilung: { [OHNE_TRAEGER]: '100' }, herkunft: 'ohne' };
}

type Anteile = Map<string, bigint>;
const summe = (a: Anteile) => [...a.values()].reduce((s, x) => s + x, 0n);

/** Teilt einen Centbetrag im Verhältnis der Gewichte; Rundungsreste an die größten Restbeträge */
function verteilen(cent: bigint, gewichte: Anteile, ids: string[]): Anteile {
  const g = summe(gewichte);
  if (g === 0n) return new Map(ids.map((id, i) => [id, i === 0 ? cent : 0n]));
  const teile = ids.map((id, i) => {
    const z = cent * (gewichte.get(id) ?? 0n);
    let q = z / g;
    if ((z < 0n) !== (g < 0n) && z % g !== 0n) q -= 1n; // abrunden
    return { id, i, q, rest: g < 0n ? -(z - q * g) : z - q * g };
  });
  let offen = cent - teile.reduce((s, t) => s + t.q, 0n);
  for (const t of [...teile].sort((a, b) => (a.rest > b.rest ? -1 : a.rest < b.rest ? 1 : a.i - b.i))) { if (offen <= 0n) break; t.q += 1n; offen -= 1n; }
  return new Map(teile.map((t) => [t.id, t.q]));
}

/** Aufteilung aller Rechnungen auf die Kostenträger */
export function kostensplit(lv: Leistungsverzeichnis): RechnungsSplit[] {
  const a = lv.abrechnung;
  const s = a?.kostensplit;
  if (!a || !s?.traeger.length) return [];
  const stand = abrechnungsstand(lv);
  const rechnungen = [...a.rechnungen].sort((x, y) => x.nr - y.nr);
  const pos = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    return { key, lg: k.lg.nr, pos: k.pos, schluessel: splitSchluessel(s, k.lg.nr, key, k.pos).verteilung };
  });
  const basis = splitSchluessel({ traeger: s.traeger }, '', '').verteilung;
  const ids = [...s.traeger.map((t) => t.id)];
  if ([basis, ...pos.map((p) => p.schluessel)].some((v) => OHNE_TRAEGER in v)) ids.push(OHNE_TRAEGER);
  const SKALA = 1_000_000n;
  const dazu = (ziel: Anteile, cent: bigint, v: Verteilung) => {
    const g = Object.values(v).reduce((x, y) => x + toScaled(y, 4), 0n);
    for (const [id, w] of Object.entries(v)) ziel.set(id, (ziel.get(id) ?? 0n) + divRound(cent * SKALA * toScaled(w, 4), g));
  };
  // Aufschläge und Nachlässe je Leistungsgruppe treffen nur die Kostenträger dieser Gruppen
  const zuschlag = (ziel: Anteile, jeLg: Map<string, Anteile>, cent: bigint, lgs?: string[]) => {
    const g: Anteile = new Map();
    for (const [lg, x] of jeLg) if (!lgs?.length || lgs.includes(lg)) for (const [id, w] of x) g.set(id, (g.get(id) ?? 0n) + w);
    const ges = summe(g);
    if (ges === 0n) { if (cent !== 0n) dazu(ziel, cent, basis); return; }
    for (const [id, w] of g) ziel.set(id, (ziel.get(id) ?? 0n) + divRound(cent * SKALA * w, ges));
  };
  const leistung = (mengeVon: (key: string, p: Position) => string | undefined) => {
    const jeLg = new Map<string, Anteile>();
    for (const p of pos) {
      const m = mengeVon(p.key, p.pos);
      if (m === undefined) continue;
      const x = jeLg.get(p.lg) ?? new Map<string, bigint>();
      dazu(x, toScaled(betrag(m, p.pos.einheitspreis ?? '0'), 2), p.schluessel);
      jeLg.set(p.lg, x);
    }
    const ziel: Anteile = new Map();
    for (const x of jeLg.values()) for (const [id, w] of x) ziel.set(id, (ziel.get(id) ?? 0n) + w);
    return { jeLg, ziel };
  };

  // Auftragssumme: Mengen des LV, Nachlässe laut Angebot
  const auftrag = leistung((_k, p) => (zaehltInAbrechnung(lv, p) ? p.menge ?? '0' : undefined));
  const vorher = new Map(auftrag.ziel);
  for (const z of a.zuschlaege ?? []) {
    if (!z.imAuftrag) continue;
    const bereich = [...auftrag.jeLg].filter(([lg]) => !z.lgs?.length || z.lgs.includes(lg)).reduce((x, [, y]) => x + summe(y), 0n);
    zuschlag(vorher, auftrag.jeLg, divRound((z.art === 'nachlass' ? -1n : 1n) * bereich * toScaled(z.prozent, 6), 100_000_000n * SKALA), z.lgs);
  }
  const auftragAnteil = verteilen(toScaled(stand.auftragssumme, 2), vorher, ids);

  const kopf = (id: string) => { const t = s.traeger.find((x) => x.id === id); return { traegerId: id, nr: t?.nr ?? '', bezeichnung: t?.bezeichnung ?? 'ohne Kostenträger', ...(t?.kostengruppe ? { kostengruppe: t.kostengruppe } : {}) }; };
  let bisher: Anteile = new Map();
  return rechnungen.map((r, i): RechnungsSplit => {
    const e = stand.rechnungen[i]!;
    const mengen = new Map(stand.positionen.map((p) => [p.key, p.mengen[i]]));
    const { jeLg, ziel } = leistung((key, p) => (abrechenbar(lv, p) ? mengen.get(key) : undefined));
    const gewichte: Anteile = new Map(ziel);
    if (toScaled(e.leistungRegie, 2) !== 0n) dazu(gewichte, toScaled(e.leistungRegie, 2), basis);
    for (const z of e.zuschlaege) zuschlag(gewichte, jeLg, toScaled(z.betrag, 2), a.zuschlaege?.find((x) => x.id === z.id)?.lgs);
    if (summe(gewichte) === 0n) dazu(gewichte, 1n, basis);
    const gesamt = toScaled(e.gesamtleistung, 2);
    const angefordert = gesamt + toScaled(e.ruecklass, 2);
    const gA = verteilen(gesamt, gewichte, ids), fA = verteilen(angefordert, gewichte, ids);
    const netto: Anteile = new Map(ids.map((id) => [id, fA.get(id)! - (bisher.get(id) ?? 0n)]));
    const ust = verteilen(toScaled(e.ust, 2), netto, ids);
    const f = (x: bigint | undefined) => fromScaled(x ?? 0n, 2);
    const zeilen = ids.map((id): SplitZeile => ({
      ...kopf(id), auftrag: f(auftragAnteil.get(id)),
      jeLg: Object.fromEntries([...jeLg].filter(([, x]) => (x.get(id) ?? 0n) !== 0n).map(([lg, x]) => [lg, f(divRound(x.get(id)!, SKALA))])),
      gesamtleistung: f(gA.get(id)),
      anteilProzent: gesamt === 0n ? '0.00' : fromScaled(divRound(gA.get(id)! * 10_000n, gesamt), 2),
      ruecklass: f(fA.get(id)! - gA.get(id)!), bisherige: f(-(bisher.get(id) ?? 0n)),
      netto: f(netto.get(id)), ust: f(ust.get(id)), brutto: f(netto.get(id)! + ust.get(id)!),
    }));
    bisher = fA;
    return {
      rechnungId: r.id, nr: r.nr, zeilen,
      summe: { auftrag: stand.auftragssumme, gesamtleistung: e.gesamtleistung, ruecklass: e.ruecklass, bisherige: e.bisherige, netto: e.netto, ust: e.ust, brutto: e.brutto },
    };
  });
}
