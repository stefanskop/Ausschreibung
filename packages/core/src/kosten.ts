/**
 * Kostenplanung nach ÖNORM B 1801-1 (Kostengruppen 0–9), Kostenverfolgung je
 * Projekt und Preisdatenbank aus bisherigen Vergaben.
 */
import { zusammenstellung } from './calc.js';
import { abrechnungsstand } from './abrechnung.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import type { Vergabeeinheitsbezug } from './vergabeeinheiten.js';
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
  /** Auftrags-LV aus einer Teilvergabe: beauftragte Leistungsgruppen */
  auftragLgs?: string[];
  /** Ausschreibungs-LV einer Vergabeeinheit: Gesamt-LV und übernommene Leistungsgruppen */
  vergabeeinheit?: Vergabeeinheitsbezug;
  /** Ausschreibungs-LV: berechnete Summe je Leistungsgruppe */
  berechnetJeLg?: Record<string, string>;
}

export function lvKennzahlen(lv: Leistungsverzeichnis): LvKennzahlen {
  const k: LvKennzahlen = {
    id: lv.id,
    bezeichnung: [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' '),
    art: lv.art,
    kostengruppe: lv.kostengruppe,
    ausschreibungId: lv.ausschreibungId,
    ...(lv.auftragLgs ? { auftragLgs: lv.auftragLgs } : {}),
    ...(lv.vergabeeinheit ? { vergabeeinheit: lv.vergabeeinheit } : {}),
  };
  if (lv.art === 'ausschreibungs-lv') {
    const z = zusammenstellung(lv);
    k.berechnet = z.leistungssumme;
    k.berechnetJeLg = Object.fromEntries(z.leistungsgruppen.map((l) => [l.nr, l.summe]));
  }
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
 * Noch nicht vergebene Kostenberechnung eines Ausschreibungs-LV. Leistungsgruppen, die beauftragt oder als
 * Vergabeeinheit in ein eigenes LV übernommen sind, zählen dort und werden hier abgezogen.
 */
export function offeneKostenberechnung(l: LvKennzahlen, lvs: LvKennzahlen[]): string {
  if (l.art !== 'ausschreibungs-lv') return '0.00';
  const erledigt = new Set<string>();
  for (const x of lvs) {
    if (x.ausschreibungId === l.id) {
      if (!x.auftragLgs) return '0.00';
      x.auftragLgs.forEach((nr) => erledigt.add(nr));
    }
    if (x.vergabeeinheit?.gesamtLvId === l.id) x.vergabeeinheit.lgs.forEach((nr) => erledigt.add(nr));
  }
  if (!erledigt.size || !l.berechnetJeLg) return l.berechnet ?? '0.00';
  return fromScaled(Object.entries(l.berechnetJeLg).reduce((s, [nr, b]) => s + (erledigt.has(nr) ? 0n : toScaled(b, 2)), 0n), 2);
}

/**
 * Kostenverfolgung je Hauptkostengruppe. Ein Ausschreibungs-LV, aus dem bereits Auftrags-LVs
 * entstanden sind, zählt nur noch mit den nicht vergebenen Leistungsgruppen.
 */
export function kostenverfolgung(plan: Kostenplan, lvs: LvKennzahlen[]): Kostenverfolgung {
  const z = (x: string) => toScaled(x, 2);
  const zeilen = KOSTENGRUPPEN.map(({ kg, titel }) => {
    const budget = plan.eintraege.filter((e) => hauptgruppe(e.kg) === kg).reduce((s, e) => s + z(eintragsBetrag(e)), 0n);
    const eigene = lvs.filter((l) => hauptgruppe(l.kostengruppe) === kg);
    const auftrag = eigene.reduce((s, l) => s + z(l.auftrag ?? '0'), 0n);
    const abgerechnet = eigene.reduce((s, l) => s + z(l.abgerechnet ?? '0'), 0n);
    const berechnet = eigene.reduce((s, l) => s + z(offeneKostenberechnung(l, lvs)), 0n);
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
// Preisdatenbank (Preisspeicher)

/** Auswahl und Umrechnung der Vergleichspreise */
export interface PreisspeicherEinstellung {
  /** Stammdaten-ID des Preisindex; ohne Index werden die Preise unverändert verglichen */
  indexId?: string;
  /** Preisstand, auf den umgerechnet wird (JJJJ-MM-TT, Standard heute) */
  stichtag?: string;
  /** Nur Preise, die am Stichtag höchstens so viele Jahre alt sind */
  maxAlterJahre?: string;
  /** Nur Preise aus diesen Projekten (leer = alle) */
  projektIds?: string[];
  /** Nur Auftragspreise oder nur Angebotspreise */
  herkunft?: 'auftrag' | 'angebot';
}

export interface PreisdatenbankOptionen extends Omit<PreisspeicherEinstellung, 'indexId'> {
  /** Indexwerte je Monat (JJJJ-MM) */
  index?: Record<string, string>;
}

export interface Preisbeobachtung {
  /** Einheitspreis, bei Umrechnung zum Preisstand des Stichtags */
  ep: string;
  /** Herkunft, z.B. „Angebot Alpha Bau, LV 01 Baumeisterarbeiten“ */
  quelle: string;
  datum?: string;
  projektId?: string;
  /** Umgerechnet: ursprünglicher Einheitspreis und Faktor */
  epOriginal?: string;
  faktor?: string;
  /** Index gewählt, aber nicht umrechenbar (Datum oder Indexwert fehlt) */
  nichtUmgerechnet?: boolean;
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
  /** Jüngster datierter Preis */
  neuester?: string;
  /** Preise ohne Umrechnung, obwohl ein Index gewählt ist */
  nichtUmgerechnet?: number;
  /** Jüngste zuerst, höchstens 50 */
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

/** Indexwert eines Monats, sonst der letzte davor veröffentlichte (Quartalsindizes, noch fehlende Monate) */
export function indexwert(index: Record<string, string>, monat: string): string | undefined {
  const m = Object.keys(index).filter((x) => x <= monat && toScaled(index[x], 4) > 0n).sort().at(-1);
  return m ? index[m] : undefined;
}

/** Faktor zur Umrechnung eines Preises vom Monat `von` auf den Monat `auf` (6 Nachkommastellen) */
export function preisstandFaktor(index: Record<string, string>, von: string | undefined, auf: string): string | undefined {
  const basis = von && indexwert(index, von), ziel = indexwert(index, auf);
  return basis && ziel ? fromScaled(divRound(toScaled(ziel, 4) * 1_000_000n, toScaled(basis, 4)), 6) : undefined;
}

const istDatum = (d?: string) => (d && /^\d{4}-\d{2}/.test(d) ? d : undefined);

/** Preisstand eines Auftrags-LV: gespeichertes Angebotsdatum, sonst Preisbasis der Preisgleitung, Auftragsdatum oder Eingang der Angebote */
export function preisstandVon(lv: Leistungsverzeichnis, ausschreibung?: Leistungsverzeichnis): string | undefined {
  return istDatum(lv.preisstand) ?? istDatum(lv.abrechnung?.preisgleitung?.basisMonat) ?? istDatum(lv.abrechnung?.rechnungsangaben?.auftragsdatum)
    ?? ausschreibung?.vergabe?.angebote.map((a) => istDatum(a.eingelangtAm)).filter((d) => !!d).sort().at(-1);
}

export type Preisdatenbank = Map<string, Preisstatistik>;

export function preisdatenbank(lvs: Leistungsverzeichnis[], o: PreisdatenbankOptionen = {}): Preisdatenbank {
  const stichtag = istDatum(o.stichtag) ?? new Date().toISOString().slice(0, 10);
  const jahre = Number(normalizeDecimal(o.maxAlterJahre) ?? 0);
  // Grenze monatsgenau: ältere Preise und (bei gesetzter Grenze) Preise ohne Datum bleiben draußen
  const abMonat = jahre > 0 ? (() => { const m = Number(stichtag.slice(0, 4)) * 12 + Number(stichtag.slice(5, 7)) - 1 - Math.round(jahre * 12); return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`; })() : undefined;
  const alle = new Map(lvs.map((l) => [l.id, l]));
  const roh = new Map<string, { stichwort: string; einheit?: string; werte: Preisbeobachtung[] }>();
  const add = (key: string, p: Position, w: Preisbeobachtung) => {
    if (abMonat && (!w.datum || w.datum.slice(0, 7) < abMonat)) return;
    if (o.index) {
      const f = preisstandFaktor(o.index, w.datum?.slice(0, 7), stichtag.slice(0, 7));
      if (f) { w.epOriginal = w.ep; w.faktor = f; w.ep = fromScaled(divRound(toScaled(w.ep, 2) * toScaled(f, 6), 1_000_000n), 2); }
      else w.nichtUmgerechnet = true;
    }
    const e = roh.get(key) ?? { stichwort: p.stichwort ?? `${p.stichwortKurz ?? ''} ${p.stichwortLuecke ?? ''}`.trim(), einheit: p.einheit, werte: [] };
    e.werte.push(w);
    roh.set(key, e);
  };
  for (const lv of lvs) {
    if (o.projektIds?.length && !o.projektIds.includes(lv.projektId ?? '')) continue;
    const lvName = [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ');
    const projekt = lv.projektId ? { projektId: lv.projektId } : {};
    const auftragsstand = lv.art === 'angebots-lv' ? preisstandVon(lv, lv.ausschreibungId ? alle.get(lv.ausschreibungId) : undefined) : undefined;
    for (const k of allePositionen(lv)) {
      if (k.pos.einheit === undefined) continue;
      const key = preisSchluessel(k.nr, k.pos);
      if (lv.art === 'angebots-lv' && k.pos.einheitspreis && o.herkunft !== 'angebot') {
        add(key, k.pos, { ep: normalizeDecimal(k.pos.einheitspreis)!, quelle: `Auftrag ${lvName}`, ...(auftragsstand ? { datum: auftragsstand } : {}), ...projekt });
      }
      if (lv.vergabe && o.herkunft !== 'auftrag') {
        const ps = positionsSchluessel(k.nr, k.pos.mfv);
        for (const a of lv.vergabe.angebote) {
          if (a.ausgeschieden) continue;
          const ep = a.preise[ps]?.ep;
          if (ep === undefined || toScaled(ep, 2) === 0n) continue;
          const b = lv.vergabe.bieter.find((x) => x.id === a.bieterId);
          add(key, k.pos, { ep: normalizeDecimal(ep)!, quelle: `Angebot ${b?.name ?? 'Bieter'}, ${lvName}`, datum: istDatum(b?.angebotsdatum) ?? a.eingelangtAm, ...projekt });
        }
      }
    }
  }
  const db: Preisdatenbank = new Map();
  for (const [key, e] of roh) {
    const xs = e.werte.map((w) => toScaled(w.ep, 2)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const m = Math.floor(xs.length / 2);
    const med = xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2n;
    const werte = [...e.werte].sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? ''));
    const nichtUmgerechnet = e.werte.filter((w) => w.nichtUmgerechnet).length;
    db.set(key, {
      schluessel: key, stichwort: e.stichwort, einheit: e.einheit, anzahl: xs.length,
      min: fromScaled(xs[0]!, 2), max: fromScaled(xs.at(-1)!, 2), median: fromScaled(med, 2),
      mittel: fromScaled(xs.reduce((a, b) => a + b, 0n) / BigInt(xs.length), 2),
      ...(werte[0]?.datum ? { neuester: werte[0].ep } : {}),
      ...(nichtUmgerechnet ? { nichtUmgerechnet } : {}),
      werte: werte.slice(0, 50),
    });
  }
  return db;
}
