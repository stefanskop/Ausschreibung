/**
 * Leistungs- und Mittelabflussplanung.
 *
 * Planungsdiagramme legen fest, in welchem Zeitraum und mit welchem Verlauf die Leistung einer
 * Leistungsgruppe, Unterleistungsgruppe oder Position erbracht wird. Positionen ohne eigenes Diagramm
 * verwenden das ihrer ULG, dann ihrer LG, sonst das Standarddiagramm des LV.
 *
 *  - Erstplanung: Planmenge (Prognosemenge, sonst LV-Menge) × EP über den Diagrammzeitraum verteilt
 *  - Folgeplanung zu einem Stichtag: abgerechnete Mengen (Leistung bis Stichtag) als Ist in den
 *    Monaten der Rechnungen, die Restmenge (Planmenge − Ist) über den verbleibenden Diagrammzeitraum
 *
 * Verläufe (Anteil der Leistung bis zum Zeitpunkt t ∈ [0,1]):
 *   linear  F = t           gleichmäßig
 *   anlauf  F = t²          langsam beginnend, zum Ende steigend
 *   auslauf F = 1 − (1−t)²  stark beginnend, zum Ende fallend
 *   glocke  F = 3t² − 2t³   Hauptleistung in der Mitte
 *
 * Beträge sind Positionsbeträge netto ohne Nachlass; Stunden aus Aufwandswert × Menge der Kalkulation.
 */
import { rechnungsMenge } from './abrechnung.js';
import { zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import { betrag, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export type PlanungsVerlauf = 'linear' | 'anlauf' | 'auslauf' | 'glocke';

export const PLANUNGS_VERLAEUFE: Record<PlanungsVerlauf, string> = {
  linear: 'gleichmäßig',
  anlauf: 'Anlauf (steigend)',
  auslauf: 'Auslauf (fallend)',
  glocke: 'Glocke (Schwerpunkt Mitte)',
};

export interface PlanungsDiagramm {
  id: string;
  name: string;
  /** JJJJ-MM-TT */
  beginn: string;
  ende: string;
  verlauf: PlanungsVerlauf;
}

export interface Planung {
  diagramme: PlanungsDiagramm[];
  /** Standarddiagramm des LV */
  standardId?: string;
  /** LG-, ULG- oder Positions-ID → Diagramm-ID */
  zuordnung: Record<string, string>;
  /** Planmenge: Prognosemenge (falls vorhanden) oder LV-Menge */
  mengenbasis?: 'prognose' | 'lv';
  /** Festgehaltene Planungen zum Vergleich */
  staende?: { id: string; datum: string; art: 'erst' | 'folge'; stichtag?: string; monate: { monat: string; betrag: string }[] }[];
}

export const neuesDiagramm = (name = 'Gesamtleistung', beginn = new Date().toISOString().slice(0, 10), monate = 6): PlanungsDiagramm => {
  const b = new Date(`${beginn}T00:00:00Z`);
  const e = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + monate, b.getUTCDate() - 1));
  return { id: newId('pd'), name, beginn, ende: e.toISOString().slice(0, 10), verlauf: 'linear' };
};

export const leerePlanung = (beginn?: string): Planung => {
  const d = neuesDiagramm('Gesamtleistung', beginn);
  return { diagramme: [d], standardId: d.id, zuordnung: {}, mengenbasis: 'prognose' };
};

const F: Record<PlanungsVerlauf, (t: number) => number> = {
  linear: (t) => t,
  anlauf: (t) => t * t,
  auslauf: (t) => 1 - (1 - t) * (1 - t),
  glocke: (t) => 3 * t * t - 2 * t * t * t,
};

const tag = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000;
const monatVonTag = (t: number) => new Date(t * 86400000).toISOString().slice(0, 7);
const monatsbeginn = (m: string) => tag(`${m}-01`);
const naechsterMonat = (m: string) => { const [y, mo] = m.split('-').map(Number) as [number, number]; return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };

/** Monatsanteile eines Diagramms (Summe 1), optional nur ab einem Stichtag (Rest renormiert) */
export function monatsanteile(d: PlanungsDiagramm, ab?: string): Map<string, number> {
  const b = tag(d.beginn), e = tag(d.ende) + 1; // Ende inklusive
  const dauer = Math.max(e - b, 1);
  const f = F[d.verlauf] ?? F.linear;
  const t = (x: number) => f(Math.min(Math.max((x - b) / dauer, 0), 1));
  const start = ab ? Math.max(tag(ab) + 1, b) : b;
  const out = new Map<string, number>();
  if (start >= e) return out;
  const rest = 1 - t(start);
  if (rest <= 1e-12) return out;
  let m = monatVonTag(start);
  let von = start;
  while (von < e) {
    const bis = Math.min(monatsbeginn(naechsterMonat(m)), e);
    const anteil = (t(bis) - t(von)) / rest;
    if (anteil > 0) out.set(m, (out.get(m) ?? 0) + anteil);
    von = bis;
    m = naechsterMonat(m);
  }
  return out;
}

export interface PlanungsZeile {
  monat: string;
  /** Erstplanung */
  plan: string;
  /** Abgerechnet (Ist) im Monat */
  ist: string;
  /** Folgeplanung: Ist bis Stichtag, danach Restleistung */
  prognose: string;
  planKumuliert: string;
  prognoseKumuliert: string;
  /** Lohnstunden laut Kalkulation (Erstplanung) */
  stunden: string;
}

export interface PlanungsErgebnis {
  monate: PlanungsZeile[];
  /** Summen je LG und Monat (Folgeplanung, ohne Stichtag = Erstplanung) */
  jeLg: { nr: string; bezeichnung: string; summe: string; monate: Record<string, string> }[];
  summePlan: string;
  summeIst: string;
  summePrognose: string;
  stunden: string;
  /** Positionen ohne Diagramm (kein Standarddiagramm) */
  ohneDiagramm: string[];
  stichtag?: string;
  hinweise: string[];
}

/** Diagramm einer Position (Position → ULG → LG → Standard) */
export function diagrammFuer(p: Planung, ids: { pos: string; ulg: string; lg: string }): PlanungsDiagramm | undefined {
  const id = p.zuordnung[ids.pos] ?? p.zuordnung[ids.ulg] ?? p.zuordnung[ids.lg] ?? p.standardId;
  return p.diagramme.find((d) => d.id === id);
}

/** Abgerechnete Menge je Position und Monat (Zuwachs je Rechnung, Monat von „Leistung bis“ bzw. Rechnungsdatum) */
function istMengen(lv: Leistungsverzeichnis, stichtag?: string): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].filter((r) => r.status !== 'entwurf' || r.leistungBis || r.datum).sort((a, b) => a.nr - b.nr);
  const vorher = new Map<string, number>();
  for (const r of rechnungen) {
    const datum = r.leistungBis ?? r.datum;
    if (!datum) continue;
    if (stichtag && datum > stichtag) break;
    const monat = datum.slice(0, 7);
    for (const key of Object.keys(r.mengen)) {
      const q = Number(rechnungsMenge(r, key, lv) ?? 0);
      const zuwachs = q - (vorher.get(key) ?? 0);
      vorher.set(key, q);
      if (!zuwachs) continue;
      const m = out.get(key) ?? new Map<string, number>();
      m.set(monat, (m.get(monat) ?? 0) + zuwachs);
      out.set(key, m);
    }
  }
  return out;
}

const cent = (x: number) => Math.round(x * 100) / 100;
const s2 = (x: number) => fromScaled(toScaled(cent(x).toFixed(2), 2), 2);

export function planungRechnen(lv: Leistungsverzeichnis, o: { stichtag?: string } = {}): PlanungsErgebnis {
  const p = lv.planung ?? leerePlanung();
  const hinweise: string[] = [];
  const plan = new Map<string, number>(), ist = new Map<string, number>(), prog = new Map<string, number>(), std = new Map<string, number>();
  const lgSummen = new Map<string, { nr: string; bezeichnung: string; monate: Map<string, number> }>();
  const ohneDiagramm: string[] = [];
  const add = (m: Map<string, number>, k: string, v: number) => { if (v) m.set(k, (m.get(k) ?? 0) + v); };
  const ists = lv.abrechnung?.rechnungen?.length ? istMengen(lv, o.stichtag) : new Map<string, Map<string, number>>();
  if (o.stichtag && !lv.abrechnung?.rechnungen?.length) hinweise.push('Es gibt noch keine Rechnungen; die Folgeplanung entspricht der Erstplanung ab dem Stichtag.');
  const kalk = lv.kalkulation?.positionen ?? {};
  for (const k of allePositionen(lv)) {
    const pos = k.pos;
    if (pos.einheit === undefined || !zaehltZurSumme(pos)) continue;
    const key = positionsSchluessel(k.nr, pos.mfv);
    const d = diagrammFuer(p, { pos: pos.id, ulg: k.ulg.id, lg: k.lg.id });
    if (!d) { ohneDiagramm.push(key); continue; }
    const menge = Number((p.mengenbasis !== 'lv' ? pos.prognoseMenge : undefined) ?? pos.menge ?? 0);
    const ep = Number(pos.einheitspreis ?? 0);
    const lg = lgSummen.get(k.lg.id) ?? { nr: k.lg.nr, bezeichnung: k.lg.ueberschrift ?? '', monate: new Map() };
    lgSummen.set(k.lg.id, lg);
    const gesamt = Number(betrag(String(menge), pos.einheitspreis ?? '0'));
    const aw = Number(kalk[pos.id]?.aufwandswert ?? 0);
    for (const [m, a] of monatsanteile(d)) {
      add(plan, m, gesamt * a);
      if (aw) add(std, m, menge * aw * a);
    }
    if (!o.stichtag) {
      for (const [m, a] of monatsanteile(d)) { add(prog, m, gesamt * a); add(lg.monate, m, gesamt * a); }
      continue;
    }
    // Folgeplanung
    let istMenge = 0;
    for (const [m, q] of ists.get(key) ?? []) {
      istMenge += q;
      add(ist, m, q * ep); add(prog, m, q * ep); add(lg.monate, m, q * ep);
    }
    const rest = Math.max(menge - istMenge, 0) * ep;
    if (!rest) continue;
    let anteile = monatsanteile(d, o.stichtag);
    if (!anteile.size) anteile = new Map([[naechsterMonat(o.stichtag.slice(0, 7)), 1]]); // Diagramm abgelaufen → Rest im Folgemonat
    for (const [m, a] of anteile) { add(prog, m, rest * a); add(lg.monate, m, rest * a); }
  }
  if (ohneDiagramm.length) hinweise.push(`${ohneDiagramm.length} Positionen ohne Planungsdiagramm.`);
  const alle = [...new Set([...plan.keys(), ...ist.keys(), ...prog.keys()])].sort();
  // Lücken füllen
  const monate: string[] = [];
  if (alle.length) for (let m = alle[0]!; m <= alle.at(-1)!; m = naechsterMonat(m)) monate.push(m);
  let kp = 0, kprog = 0;
  const zeilen = monate.map((m) => {
    kp += plan.get(m) ?? 0; kprog += prog.get(m) ?? 0;
    return { monat: m, plan: s2(plan.get(m) ?? 0), ist: s2(ist.get(m) ?? 0), prognose: s2(prog.get(m) ?? 0), planKumuliert: s2(kp), prognoseKumuliert: s2(kprog), stunden: (std.get(m) ?? 0).toFixed(1) };
  });
  const summe = (m: Map<string, number>) => s2([...m.values()].reduce((a, b) => a + b, 0));
  return {
    monate: zeilen,
    jeLg: [...lgSummen.values()].sort((a, b) => a.nr.localeCompare(b.nr)).map((l) => ({ nr: l.nr, bezeichnung: l.bezeichnung, summe: summe(l.monate), monate: Object.fromEntries([...l.monate].map(([m, v]) => [m, s2(v)])) })),
    summePlan: summe(plan), summeIst: summe(ist), summePrognose: summe(prog),
    stunden: [...std.values()].reduce((a, b) => a + b, 0).toFixed(1),
    ohneDiagramm, stichtag: o.stichtag, hinweise,
  };
}

/** Planungsstand festhalten (für den späteren Vergleich) */
export function planungFesthalten(lv: Leistungsverzeichnis, e: PlanungsErgebnis, datum = new Date().toISOString().slice(0, 10)): void {
  lv.planung ??= leerePlanung();
  (lv.planung.staende ??= []).push({ id: newId('ps'), datum, art: e.stichtag ? 'folge' : 'erst', stichtag: e.stichtag, monate: e.monate.map((z) => ({ monat: z.monat, betrag: z.prognose })) });
}
