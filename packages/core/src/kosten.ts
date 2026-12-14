/**
 * Kostenplanung nach ÖNORM B 1801-1 (Kostengruppen 0–9), Kostenverfolgung je
 * Projekt und Preisdatenbank aus bisherigen Vergaben.
 */
import { zusammenstellung } from './calc.js';
import { abrechnungsstand } from './abrechnung.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { betrag, divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export const KOSTENGRUPPEN: { kg: string; titel: string }[] = [
  { kg: '0', titel: 'Grund' },
  { kg: '1', titel: 'Aufschließung' },
  { kg: '2', titel: 'Bauwerk – Rohbau' },
  { kg: '3', titel: 'Bauwerk – Technik' },
  { kg: '4', titel: 'Bauwerk – Ausbau' },
  { kg: '5', titel: 'Einrichtung' },
  { kg: '6', titel: 'Außenanlagen' },
  { kg: '7', titel: 'Planungsleistungen' },
  { kg: '8', titel: 'Nebenleistungen' },
  { kg: '9', titel: 'Reserven' },
];

export const KOSTENSTUFEN = ['Kostenrahmen', 'Kostenschätzung', 'Kostenberechnung', 'Kostenanschlag', 'Kostenfeststellung'] as const;

export interface KostenEintrag {
  id: string;
  /** Kostengruppe, z.B. „2“ oder „2C“ */
  kg: string;
  bezeichnung: string;
  menge?: string;
  einheit?: string;
  /** Kostenkennwert je Einheit */
  kennwert?: string;
  /** Betrag netto; wenn leer: Menge × Kennwert */
  betrag?: string;
}

/** Festgeschriebener Stand einer Kostenstufe (Summen je Hauptkostengruppe) */
export interface KostenStand {
  id: string;
  stufe?: (typeof KOSTENSTUFEN)[number];
  datum: string;
  bezeichnung?: string;
  /** Hauptkostengruppe → Betrag netto */
  summen: Record<string, string>;
}

export interface Kostenplan {
  stufe?: (typeof KOSTENSTUFEN)[number];
  /** Festgeschriebene Stände (Kostenrahmen, Kostenschätzung, …) zum Vergleich */
  staende?: KostenStand[];
  /** Stand (Datum) */
  stand?: string;
  /** Bezugsgröße, z.B. Brutto-Grundfläche in m² */
  bgf?: string;
  ustProzent?: string;
  eintraege: KostenEintrag[];
}

export const leererKostenplan = (): Kostenplan => ({ stufe: 'Kostenschätzung', eintraege: [] });
export const neuerKostenEintrag = (kg: string, bezeichnung = ''): KostenEintrag => ({ id: newId('k'), kg, bezeichnung });

export function eintragsBetrag(e: KostenEintrag): string {
  if (e.betrag !== undefined && e.betrag !== '') return normalizeDecimal(e.betrag) ?? '0';
  if (e.menge && e.kennwert) return betrag(e.menge, e.kennwert);
  return '0.00';
}

const hauptgruppe = (kg: string | undefined) => (kg ?? '').trim().charAt(0);

/** Kennzahlen eines LV für die Kostenverfolgung */
export interface LvKennzahlen {
  id: string;
  bezeichnung: string;
  art: Leistungsverzeichnis['art'];
  kostengruppe?: string;
  /** Ausschreibungs-LV: Summe der eingetragenen (geschätzten) Preise = Kostenberechnung */
  berechnet?: string;
  /** Auftrags-LV: Auftragssumme inkl. beauftragter Nachträge */
  auftrag?: string;
  /** Auftrags-LV: zuletzt abgerechnete Gesamtleistung */
  abgerechnet?: string;
  /** Auftrags-LV: Ausschreibungs-LV, aus dem es entstanden ist */
  ausschreibungId?: string;
}

export function lvKennzahlen(lv: Leistungsverzeichnis): LvKennzahlen {
  const k: LvKennzahlen = {
    id: lv.id,
    bezeichnung: [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' '),
    art: lv.art,
    kostengruppe: lv.kostengruppe,
    ausschreibungId: lv.ausschreibungId,
  };
  if (lv.art === 'ausschreibungs-lv') k.berechnet = zusammenstellung(lv).leistungssumme;
  if (lv.art === 'angebots-lv') {
    const a = abrechnungsstand(lv);
    k.auftrag = a.auftragssumme;
    k.abgerechnet = a.rechnungen.at(-1)?.gesamtleistung ?? '0.00';
  }
  return k;
}

export interface KostenverfolgungZeile {
  kg: string;
  titel: string;
  /** Budget laut Kostenplan */
  budget: string;
  /** Kostenberechnung aus Ausschreibungs-LVs (noch nicht vergeben) */
  berechnet: string;
  auftrag: string;
  abgerechnet: string;
  /** Prognose: Aufträge + noch nicht vergebene Kostenberechnung bzw. Budget */
  prognose: string;
  /** Prognose − Budget (positiv = Überschreitung) */
  abweichung: string;
  lvs: LvKennzahlen[];
}

export interface Kostenverfolgung {
  zeilen: KostenverfolgungZeile[];
  summe: Omit<KostenverfolgungZeile, 'kg' | 'titel' | 'lvs'>;
  ohneKostengruppe: LvKennzahlen[];
}

/**
 * Kostenverfolgung je Hauptkostengruppe. Ein Ausschreibungs-LV, aus dem bereits
 * ein Auftrags-LV derselben Kostengruppe entstanden ist, wird nur mit dem Auftrag gezählt.
 */
export function kostenverfolgung(plan: Kostenplan, lvs: LvKennzahlen[]): Kostenverfolgung {
  const z = (x: string) => toScaled(x, 2);
  const zeilen = KOSTENGRUPPEN.map(({ kg, titel }) => {
    const budget = plan.eintraege.filter((e) => hauptgruppe(e.kg) === kg).reduce((s, e) => s + z(eintragsBetrag(e)), 0n);
    const eigene = lvs.filter((l) => hauptgruppe(l.kostengruppe) === kg);
    const auftrag = eigene.reduce((s, l) => s + z(l.auftrag ?? '0'), 0n);
    const abgerechnet = eigene.reduce((s, l) => s + z(l.abgerechnet ?? '0'), 0n);
    const vergebeneAusschreibungen = new Set(lvs.map((l) => l.ausschreibungId).filter(Boolean));
    const offen = eigene.filter((l) => l.art === 'ausschreibungs-lv' && !vergebeneAusschreibungen.has(l.id));
    const berechnet = offen.reduce((s, l) => s + z(l.berechnet ?? '0'), 0n);
    // Prognose: Aufträge + Kostenberechnung noch nicht vergebener LVs; ohne LVs gilt das Budget
    const prognose = eigene.length === 0 ? budget : auftrag + berechnet;
    return { kg, titel, budget, berechnet, auftrag, abgerechnet, prognose, lvs: eigene };
  });
  const sum = (f: (x: (typeof zeilen)[number]) => bigint) => zeilen.reduce((s, x) => s + f(x), 0n);
  const fmt = (x: (typeof zeilen)[number]): KostenverfolgungZeile => ({
    kg: x.kg, titel: x.titel, lvs: x.lvs,
    budget: fromScaled(x.budget, 2), berechnet: fromScaled(x.berechnet, 2), auftrag: fromScaled(x.auftrag, 2),
    abgerechnet: fromScaled(x.abgerechnet, 2), prognose: fromScaled(x.prognose, 2), abweichung: fromScaled(x.prognose - x.budget, 2),
  });
  const sb = sum((x) => x.budget), sp = sum((x) => x.prognose);
  return {
    zeilen: zeilen.map(fmt),
    summe: {
      budget: fromScaled(sb, 2), berechnet: fromScaled(sum((x) => x.berechnet), 2), auftrag: fromScaled(sum((x) => x.auftrag), 2),
      abgerechnet: fromScaled(sum((x) => x.abgerechnet), 2), prognose: fromScaled(sp, 2), abweichung: fromScaled(sp - sb, 2),
    },
    ohneKostengruppe: lvs.filter((l) => !hauptgruppe(l.kostengruppe)),
  };
}

/** Summen des Kostenplans je Hauptkostengruppe */
export function kostenplanSummen(plan: Kostenplan): Record<string, string> {
  const m = new Map<string, bigint>();
  for (const e of plan.eintraege) {
    const kg = hauptgruppe(e.kg);
    if (!kg) continue;
    m.set(kg, (m.get(kg) ?? 0n) + toScaled(eintragsBetrag(e), 2));
  }
  return Object.fromEntries([...m].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, fromScaled(v, 2)]));
}

/** Aktuellen Stand des Kostenplans festschreiben (z.B. beim Abschluss der Kostenschätzung) */
export function kostenstandFestschreiben(plan: Kostenplan, datum = new Date().toISOString().slice(0, 10), bezeichnung?: string): KostenStand {
  const st: KostenStand = { id: newId('ks'), stufe: plan.stufe, datum, bezeichnung, summen: kostenplanSummen(plan) };
  (plan.staende ??= []).push(st);
  return st;
}

/** Anteile der Hauptkostengruppen in % (z.B. aus einem abgeschlossenen Projekt als Vorlage) */
export function kostenAnteile(summen: Record<string, string>): Record<string, string> {
  const gesamt = Object.values(summen).reduce((s, v) => s + toScaled(v, 2), 0n);
  if (gesamt === 0n) return {};
  return Object.fromEntries(Object.entries(summen).filter(([, v]) => toScaled(v, 2) !== 0n)
    .map(([kg, v]) => [kg, fromScaled(divRound(toScaled(v, 2) * 1000000n, gesamt), 4)]));
}

/**
 * Kostenschätzung über den Gesamtbetrag: verteilt einen Betrag nach Prozentsätzen auf die
 * Hauptkostengruppen. Die Beträge werden auf Euro gerundet; die Rundungsdifferenz trägt die
 * größte Gruppe, damit die Summe dem Gesamtbetrag entspricht.
 */
export function kostenschaetzungVerteilen(gesamt: string, anteile: Record<string, string>, o: { bgf?: string; bezeichnung?: string } = {}): KostenEintrag[] {
  const g = toScaled(gesamt, 2);
  const liste = Object.entries(anteile).filter(([, p]) => toScaled(p, 4) !== 0n).sort(([a], [b]) => a.localeCompare(b));
  const summeP = liste.reduce((s, [, p]) => s + toScaled(p, 4), 0n);
  if (!liste.length || summeP === 0n) return [];
  const betraege = liste.map(([kg, p]) => ({ kg, b: divRound(divRound(g * toScaled(p, 4), summeP), 100n) * 100n }));
  const diff = g - betraege.reduce((s, x) => s + x.b, 0n);
  const groesste = betraege.reduce((m, x) => (x.b > m.b ? x : m), betraege[0]!);
  groesste.b += diff;
  return betraege.map(({ kg, b }) => {
    const titel = KOSTENGRUPPEN.find((k) => k.kg === kg)?.titel ?? '';
    const e: KostenEintrag = { id: newId('k'), kg, bezeichnung: `${o.bezeichnung ?? 'Kostenschätzung'}: ${titel}`.trim(), betrag: fromScaled(b, 2) };
    if (o.bgf && toScaled(o.bgf, 2) > 0n) { e.menge = normalizeDecimal(o.bgf); e.einheit = 'm² BGF'; e.kennwert = fromScaled(divRound(b * 100n, toScaled(o.bgf, 2)), 2); }
    return e;
  });
}

/** Kostenplan-Einträge aus Tabellenzeilen (Excel/CSV): KG | Bezeichnung | Menge | EH | Kennwert | Betrag */
export function kostenEintraegeAusZeilen(zeilen: unknown[][]): { eintraege: KostenEintrag[]; uebersprungen: number } {
  const txt = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'object' && 'result' in (v as object) ? String((v as { result: unknown }).result ?? '') : String(v)).trim();
  const zahl = (v: unknown) => {
    if (typeof v === 'number') return normalizeDecimal(String(v));
    const t = txt(v).replace(/\s|€/g, '');
    if (!t) return undefined;
    return normalizeDecimal(t);
  };
  // Kopfzeile suchen
  let start = 0;
  const kopf = zeilen.findIndex((z) => z.some((c) => /^(kg|kostengruppe)$/i.test(txt(c))));
  let sp = { kg: 0, bez: 1, menge: 2, eh: 3, kw: 4, betrag: 5 };
  if (kopf >= 0) {
    const k = zeilen[kopf]!.map((c) => txt(c).toLowerCase());
    const finde = (re: RegExp, d: number) => { const i = k.findIndex((c) => re.test(c)); return i >= 0 ? i : d; };
    sp = { kg: finde(/^(kg|kostengruppe)$/, 0), bez: finde(/bezeichnung|text/, 1), menge: finde(/^menge/, 2), eh: finde(/^(eh|einheit)/, 3), kw: finde(/kennwert|einheitspreis|ep/, 4), betrag: finde(/betrag|summe|kosten/, 5) };
    start = kopf + 1;
  }
  const eintraege: KostenEintrag[] = [];
  let uebersprungen = 0;
  for (const z of zeilen.slice(start)) {
    const kg = txt(z[sp.kg]);
    if (/^summe/i.test(txt(z[sp.bez])) || /^summe/i.test(kg)) continue;
    if (!/^\d/.test(kg)) { if (z.some((c) => txt(c))) uebersprungen++; continue; }
    const e: KostenEintrag = { id: newId('k'), kg, bezeichnung: txt(z[sp.bez]) };
    const menge = zahl(z[sp.menge]), kw = zahl(z[sp.kw]), b = zahl(z[sp.betrag]);
    if (menge) e.menge = menge;
    if (txt(z[sp.eh])) e.einheit = txt(z[sp.eh]);
    if (kw) e.kennwert = kw;
    if (b && !(menge && kw && toScaled(betrag(menge, kw), 2) === toScaled(b, 2))) e.betrag = b;
    eintraege.push(e);
  }
  return { eintraege, uebersprungen };
}

// ---------------------------------------------------------------------------
// Preisdatenbank

export interface Preisbeobachtung {
  ep: string;
  /** Herkunft, z.B. „Angebot Alpha Bau, LV 01 Baumeisterarbeiten“ */
  quelle: string;
  datum?: string;
}

export interface Preisstatistik {
  schluessel: string;
  stichwort: string;
  einheit?: string;
  anzahl: number;
  min: string;
  median: string;
  mittel: string;
  max: string;
  werte: Preisbeobachtung[];
}

/**
 * Schlüssel für vergleichbare Positionen: Standardpositionen über Positionsnummer
 * und Einheit, frei formulierte über Stichwort und Einheit.
 */
export function preisSchluessel(nr: string, p: Position): string {
  const eh = (p.einheit ?? '').toLowerCase();
  if (p.herkunftskennzeichen && p.herkunftskennzeichen !== 'Z') return `lb:${nr}|${eh}`;
  const sw = (p.stichwort ?? `${p.stichwortKurz ?? ''} ${p.stichwortLuecke ?? ''}`).toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
  return `z:${sw}|${eh}`;
}

export type Preisdatenbank = Map<string, Preisstatistik>;

export function preisdatenbank(lvs: Leistungsverzeichnis[]): Preisdatenbank {
  const roh = new Map<string, { stichwort: string; einheit?: string; werte: Preisbeobachtung[] }>();
  const add = (key: string, p: Position, w: Preisbeobachtung) => {
    const e = roh.get(key) ?? { stichwort: p.stichwort ?? `${p.stichwortKurz ?? ''} ${p.stichwortLuecke ?? ''}`.trim(), einheit: p.einheit, werte: [] };
    e.werte.push(w);
    roh.set(key, e);
  };
  for (const lv of lvs) {
    const lvName = [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ');
    for (const k of allePositionen(lv)) {
      if (k.pos.einheit === undefined) continue;
      const key = preisSchluessel(k.nr, k.pos);
      if (lv.art === 'angebots-lv' && k.pos.einheitspreis) {
        add(key, k.pos, { ep: normalizeDecimal(k.pos.einheitspreis)!, quelle: `Auftrag ${lvName}` });
      }
      if (lv.vergabe) {
        const ps = positionsSchluessel(k.nr, k.pos.mfv);
        for (const a of lv.vergabe.angebote) {
          if (a.ausgeschieden) continue;
          const ep = a.preise[ps]?.ep;
          if (ep === undefined || toScaled(ep, 2) === 0n) continue;
          const b = lv.vergabe.bieter.find((x) => x.id === a.bieterId)?.name ?? 'Bieter';
          add(key, k.pos, { ep: normalizeDecimal(ep)!, quelle: `Angebot ${b}, ${lvName}`, datum: a.eingelangtAm });
        }
      }
    }
  }
  const db: Preisdatenbank = new Map();
  for (const [key, e] of roh) {
    const xs = e.werte.map((w) => toScaled(w.ep, 2)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const m = Math.floor(xs.length / 2);
    const med = xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2n;
    db.set(key, {
      schluessel: key, stichwort: e.stichwort, einheit: e.einheit, anzahl: xs.length,
      min: fromScaled(xs[0]!, 2), max: fromScaled(xs.at(-1)!, 2), median: fromScaled(med, 2),
      mittel: fromScaled(xs.reduce((a, b) => a + b, 0n) / BigInt(xs.length), 2),
      werte: e.werte.slice(0, 50),
    });
  }
  return db;
}
