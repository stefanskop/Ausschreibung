/**
 * Unternehmerseite, Teil 2:
 *  - Nachunternehmer-Preisanfragen (Umfang, erhaltene Preise, Preisspiegel, Übernahme als Fremdleistung in die Kalkulation)
 *  - Stundenvorgabe (Aufwandswert × Menge, je LG und gesamt, Arbeitstage der Partie)
 *  - Controlling (Soll aus Kalkulation × Leistungsmenge gegen Ist-Kosten und -Stunden je LG)
 *  - Angebotsbuch (Angebotsstatus des LV)
 */
import { rechnungsMenge } from './abrechnung.js';
import { aufmassblaetter, blaetterAuswaehlen, blattAuswerten, type BlattAuswahl } from './aufmassblatt.js';
import { zaehltZurSumme } from './calc.js';
import { leereKalkulation, mittellohn, positionsPreis, umlagenRechnen, type KomponentenArt } from './kalkulation.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

// ---------------------------------------------------------------------------
// Nachunternehmer-Anfragen

export type NuAnfrageStatus = 'vorbereitet' | 'angefragt' | 'erhalten' | 'beauftragt' | 'abgesagt';
export const NU_STATUS: Record<NuAnfrageStatus, string> = { vorbereitet: 'vorbereitet', angefragt: 'angefragt', erhalten: 'Angebot erhalten', beauftragt: 'beauftragt', abgesagt: 'abgesagt' };

export interface NuAnfrage {
  id: string;
  /** Firma (Stammdaten-Lieferant, falls verknüpft) */
  lieferantId?: string;
  firma: string;
  /** Leistungsumfang: Positionsschlüssel */
  positionen: string[];
  /** Angebotene Einheitspreise je Positionsschlüssel */
  preise: Record<string, string>;
  status: NuAnfrageStatus;
  angefragtAm?: string;
  frist?: string;
  /** Nachlass des Nachunternehmers in % */
  nachlassProzent?: string;
  anmerkung?: string;
}

export function nuAnfrageAnlegen(lv: Leistungsverzeichnis, d: { firma: string; lieferantId?: string; positionen: string[] }): NuAnfrage {
  const a: NuAnfrage = { id: newId('nu'), firma: d.firma, ...(d.lieferantId ? { lieferantId: d.lieferantId } : {}), positionen: [...new Set(d.positionen)], preise: {}, status: 'vorbereitet' };
  (lv.nuAnfragen ??= []).push(a);
  return a;
}

const schluesselKarte = (lv: Leistungsverzeichnis) => {
  const m = new Map<string, Position>();
  for (const k of allePositionen(lv)) m.set(positionsSchluessel(k.nr, k.pos.mfv), k.pos);
  return m;
};
const netto = (ep: string, nl?: string) => (nl ? fromScaled(divRound(toScaled(ep, 2) * (10000n - toScaled(nl, 2)), 10000n), 2) : fromScaled(toScaled(ep, 2), 2));
const mal = (menge: string | undefined, ep: string) => divRound(toScaled(menge ?? '0', 3) * toScaled(ep, 2), 1000n);

/** Preise aus dem zurückgesandten LV eines Nachunternehmers (ONLV/GAEB/Excel) in die Anfrage übernehmen */
export function nuPreiseAusLv(anfrage: NuAnfrage, angebot: Leistungsverzeichnis): { uebernommen: number; fehlend: string[] } {
  const preise = new Map<string, string>();
  for (const k of allePositionen(angebot)) if (k.pos.einheitspreis !== undefined) preise.set(positionsSchluessel(k.nr, k.pos.mfv), k.pos.einheitspreis);
  let n = 0;
  const fehlend: string[] = [];
  for (const key of anfrage.positionen) {
    const p = preise.get(key);
    if (p === undefined) { fehlend.push(key); continue; }
    anfrage.preise[key] = fromScaled(toScaled(p, 2), 2);
    n++;
  }
  if (n && anfrage.status !== 'beauftragt') anfrage.status = 'erhalten';
  return { uebernommen: n, fehlend };
}

export interface NuSpiegelZeile {
  key: string;
  stichwort?: string;
  einheit?: string;
  menge?: string;
  /** Anfrage-ID → Einheitspreis netto (nach Nachlass) */
  preise: Record<string, string>;
  /** Anfrage mit dem niedrigsten Preis */
  bester?: string;
  /** Eigener kalkulierter Einheitspreis bzw. EP im LV */
  eigen?: string;
}

export interface NuPreisspiegel {
  anfragen: { id: string; firma: string; status: NuAnfrageStatus; summe: string; vollstaendig: boolean; fehlend: number; rang?: number }[];
  zeilen: NuSpiegelZeile[];
}

/** Preisspiegel der Nachunternehmer-Angebote über alle angefragten Positionen */
export function nuPreisspiegel(lv: Leistungsverzeichnis): NuPreisspiegel {
  const pos = schluesselKarte(lv);
  const anfragen = lv.nuAnfragen ?? [];
  const keys = [...new Set(anfragen.flatMap((a) => a.positionen))];
  const reihenfolge = [...pos.keys()];
  keys.sort((a, b) => reihenfolge.indexOf(a) - reihenfolge.indexOf(b));
  const zeilen: NuSpiegelZeile[] = keys.map((key) => {
    const p = pos.get(key);
    const preise: Record<string, string> = {};
    for (const a of anfragen) if (a.positionen.includes(key) && a.preise[key] !== undefined) preise[a.id] = netto(a.preise[key]!, a.nachlassProzent);
    const bester = Object.entries(preise).sort((x, y) => Number(toScaled(x[1], 2) - toScaled(y[1], 2)))[0]?.[0];
    return { key, stichwort: p?.stichwort ?? p?.stichwortKurz, einheit: p?.einheit, menge: p?.menge, preise, ...(bester ? { bester } : {}), ...(p?.einheitspreis ? { eigen: p.einheitspreis } : {}) };
  });
  const kopf: NuPreisspiegel['anfragen'] = anfragen.map((a) => {
    let s = 0n, fehlend = 0;
    for (const key of a.positionen) {
      const ep = a.preise[key];
      if (ep === undefined) { fehlend++; continue; }
      s += mal(pos.get(key)?.menge, netto(ep, a.nachlassProzent));
    }
    return { id: a.id, firma: a.firma, status: a.status, summe: fromScaled(s, 2), vollstaendig: fehlend === 0 && a.positionen.length > 0, fehlend };
  });
  // Rang unter den vollständigen Angeboten
  const voll = kopf.filter((k) => k.vollstaendig).sort((a, b) => Number(toScaled(a.summe, 2) - toScaled(b.summe, 2)));
  voll.forEach((k, i) => { k.rang = i + 1; });
  return { anfragen: kopf, zeilen };
}

/**
 * Übernimmt die Preise einer Anfrage als Fremdleistung in die Kalkulation (je Position eine Komponente,
 * eine bereits übernommene Komponente derselben Anfrage wird ersetzt). Optional mit eigenem Zuschlag.
 */
export function nuPreiseUebernehmen(lv: Leistungsverzeichnis, anfrageId: string, o: { zuschlagProzent?: string } = {}): { positionen: number } {
  const a = lv.nuAnfragen?.find((x) => x.id === anfrageId);
  if (!a) throw new Error('Anfrage nicht gefunden.');
  lv.kalkulation ??= leereKalkulation();
  const ids = new Map<string, string>();
  for (const k of allePositionen(lv)) ids.set(positionsSchluessel(k.nr, k.pos.mfv), k.pos.id);
  let n = 0;
  for (const key of a.positionen) {
    const ep = a.preise[key];
    const id = ids.get(key);
    if (ep === undefined || !id) continue;
    const pk = (lv.kalkulation.positionen[id] ??= { komponenten: [] });
    pk.komponenten = pk.komponenten.filter((c) => c.nuAnfrageId !== a.id);
    pk.komponenten.push({ id: newId('ko'), art: 'fremdleistung', bezeichnung: `NU ${a.firma}`, menge: '1', preis: netto(ep, a.nachlassProzent), ...(o.zuschlagProzent !== undefined && o.zuschlagProzent !== '' ? { zuschlagProzent: o.zuschlagProzent } : {}), nuAnfrageId: a.id });
    n++;
  }
  return { positionen: n };
}

// ---------------------------------------------------------------------------
// Stundenvorgabe

export interface StundenZeile { key: string; lg: string; stichwort?: string; einheit?: string; menge: string; aufwandswert: string; stunden: string }
export interface Stundenvorgabe {
  zeilen: StundenZeile[];
  jeLg: { lg: string; titel?: string; stunden: string }[];
  stunden: string;
  /** Anzahl Arbeitskräfte der Partie (K3) */
  partie: string;
  stundenProTag: string;
  /** Arbeitstage = Stunden / (Partie × Stunden pro Tag) */
  arbeitstage?: string;
}

/** Vorgabestunden aus Aufwandswert × Menge (LV-Menge oder Leistungsmenge der letzten Rechnung) */
export function stundenvorgabe(lv: Leistungsverzeichnis, o: { basis?: 'lv' | 'leistung'; stundenProTag?: string } = {}): Stundenvorgabe {
  const kalk = lv.kalkulation;
  const menge = mengenquelle(lv, o.basis ?? 'lv');
  const zeilen: StundenZeile[] = [];
  const jeLg = new Map<string, { titel?: string; s: bigint }>();
  let summe = 0n;
  for (const k of allePositionen(lv)) {
    const aw = kalk?.positionen[k.pos.id]?.aufwandswert;
    if (!aw || toScaled(aw, 4) === 0n || !zaehltZurSumme(k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const m = menge(key, k.pos);
    if (!m) continue;
    const st = divRound(toScaled(aw, 4) * toScaled(m, 3), 10n ** 5n); // 2 NK
    zeilen.push({ key, lg: k.lg.nr, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz, einheit: k.pos.einheit, menge: m, aufwandswert: aw, stunden: fromScaled(st, 2) });
    const e = jeLg.get(k.lg.nr) ?? { titel: k.lg.ueberschrift, s: 0n };
    e.s += st;
    jeLg.set(k.lg.nr, e);
    summe += st;
  }
  const partie = kalk ? mittellohn(kalk.grundlagen).anzahl : '0';
  const spt = o.stundenProTag ?? '8';
  const nenner = toScaled(partie, 2) * toScaled(spt, 2);
  return {
    zeilen, jeLg: [...jeLg].map(([lg, e]) => ({ lg, titel: e.titel, stunden: fromScaled(e.s, 2) })), stunden: fromScaled(summe, 2),
    partie, stundenProTag: spt, ...(nenner > 0n ? { arbeitstage: fromScaled(divRound(summe * 10000n, nenner), 2) } : {}),
  };
}

export interface VorgabeBlatt {
  blattId: string;
  nr: string;
  bezeichnung?: string;
  bauteil?: string;
  leistungVon?: string;
  leistungBis?: string;
  zeilen: StundenZeile[];
  stunden: string;
  /** Positionen ohne Aufwandswert in der Kalkulation */
  ohneAufwandswert: string[];
}

/**
 * Stundenvorgabe gegliedert nach Aufmaßblättern: die (geprüften) Mengen jedes Blatts × Aufwandswert der Kalkulation.
 * Grundlage für Vorgabescheine an die Partie und den Vergleich mit den Ist-Stunden.
 */
export function stundenvorgabeBlaetter(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = { mitAbgrenzung: true }): { blaetter: VorgabeBlatt[]; stunden: string } {
  const info = new Map<string, { lg: string; stichwort?: string; einheit?: string; aw?: string }>();
  for (const k of allePositionen(lv)) {
    if (!zaehltZurSumme(k.pos)) continue;
    info.set(positionsSchluessel(k.nr, k.pos.mfv), { lg: k.lg.nr, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz, einheit: k.pos.einheit, aw: lv.kalkulation?.positionen[k.pos.id]?.aufwandswert });
  }
  let gesamt = 0n;
  const blaetter = blaetterAuswaehlen(lv, auswahl).map((b): VorgabeBlatt => {
    const a = blattAuswerten(lv, b);
    const zeilen: StundenZeile[] = [];
    const ohne: string[] = [];
    let summe = 0n;
    for (const [key, p] of Object.entries(a.positionen)) {
      const i = info.get(key);
      if (!i || toScaled(p.geprueft, 3) === 0n) continue;
      if (!i.aw || toScaled(i.aw, 4) === 0n) { ohne.push(key); continue; }
      const st = divRound(toScaled(i.aw, 4) * toScaled(p.geprueft, 3), 10n ** 5n);
      zeilen.push({ key, lg: i.lg, stichwort: i.stichwort, einheit: i.einheit, menge: p.geprueft, aufwandswert: i.aw, stunden: fromScaled(st, 2) });
      summe += st;
    }
    zeilen.sort((x, y) => x.key.localeCompare(y.key));
    gesamt += summe;
    return { blattId: b.id, nr: b.nr, bezeichnung: b.bezeichnung, bauteil: b.bauteil, leistungVon: b.leistungVon, leistungBis: b.leistungBis, zeilen, stunden: fromScaled(summe, 2), ohneAufwandswert: ohne };
  });
  return { blaetter, stunden: fromScaled(gesamt, 2) };
}

/** Menge je Position: LV-Menge oder kumulierte Menge der letzten Rechnung */
function mengenquelle(lv: Leistungsverzeichnis, basis: 'lv' | 'leistung') {
  const letzte = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => b.nr - a.nr)[0];
  return (key: string, p: Position): string | undefined => {
    if (basis === 'leistung') {
      const manuell = lv.controlling?.leistung?.[key];
      if (manuell !== undefined) return manuell;
      return letzte ? rechnungsMenge(letzte, key, lv) : undefined;
    }
    return p.menge;
  };
}

// ---------------------------------------------------------------------------
// Controlling

export type KostenArt = 'lohn' | KomponentenArt;
export const KOSTEN_ARTEN: Record<KostenArt, string> = { lohn: 'Lohn', material: 'Material', geraet: 'Gerät', fremdleistung: 'Fremdleistung', sonstiges: 'Sonstiges' };

export interface IstBuchung {
  id: string;
  datum?: string;
  art: KostenArt;
  /** Leistungsgruppe (leer = nicht zugeordnet) */
  lg?: string;
  betrag: string;
  /** Lohnstunden (bei Art Lohn) */
  stunden?: string;
  text?: string;
  beleg?: string;
}

export interface Controlling {
  buchungen: IstBuchung[];
  /** Leistungsmenge je Positionsschlüssel (überschreibt die Menge der letzten Rechnung) */
  leistung?: Record<string, string>;
  /** Stichtag des Leistungsstands */
  stichtag?: string;
  /** Leistungsbewertung zum Stichtag (Bauerlös für die Buchhaltung) */
  bewertung?: Leistungsbewertungsdaten;
  /** Bauarbeitsschlüssel-Tabelle (Tätigkeiten für die Stundenkontierung) */
  basTabelle?: BasSchluessel[];
  /** Erfasste Ist-Stunden je BAS (Stundenberichte) */
  basStunden?: BasStunden[];
}

export interface BasSchluessel {
  /** Nummer 0–9999; 0 = nicht zugeordnet */
  nr: string;
  bezeichnung: string;
  anmerkung?: string;
}

export interface BasStunden {
  id: string;
  bas: string;
  /** Datum (ISO) oder Monat (JJJJ-MM) */
  datum?: string;
  /** Leistungszeitraum (Rechnungsnummer) */
  lz?: number;
  bauteil?: string;
  stunden: string;
  text?: string;
  /** Herkunft, z.B. „btb:<Eintrag>:<Zeile>“ bei Übernahme aus dem Bautagebuch */
  herkunft?: string;
}

export interface Leistungsbewertungsdaten {
  /** Erbrachte, noch nicht abgerechnete Leistung (zusätzlich zu den Abgrenzungsblättern) */
  abgrenzung?: { id: string; text: string; betrag: string }[];
  /** Vorräte auf der Baustelle zum Stichtag (Material, vorgefertigte Teile) */
  vorraete?: { id: string; text: string; betrag: string }[];
  /** Voraussichtliche Umsätze nach dem Stichtag bis Bauende (JJJJ-MM → Betrag) */
  auftragsentwicklung?: { monat: string; betrag: string }[];
}

export interface ControllingZeile {
  lg: string;
  titel?: string;
  /** Leistung zu Einheitspreisen (Erlös) */
  leistung: string;
  sollStunden: string;
  istStunden: string;
  soll: Record<KostenArt, string> & { gesamt: string };
  ist: Record<KostenArt, string> & { gesamt: string };
  /** Ist − Soll (positiv = Mehrkosten) */
  abweichung: string;
  /** Leistung − Ist-Kosten */
  ergebnis: string;
  /** Restaufwand: Soll-Kosten der noch nicht erbrachten Menge (Auftragsmenge − Leistungsmenge) */
  restaufwand: string;
  /** Prognose Endkosten = Ist + Restaufwand */
  prognoseKosten: string;
  /** Auftragswert (LV-Menge × EP) − Prognose Endkosten */
  prognoseErgebnis: string;
}

const NULLEN = (): Record<KostenArt, bigint> => ({ lohn: 0n, material: 0n, geraet: 0n, fremdleistung: 0n, sonstiges: 0n });

/**
 * Soll-Ist-Vergleich je Leistungsgruppe: Soll-Kosten (ohne Zuschläge) und Soll-Stunden aus der Kalkulation
 * × Leistungsmenge, Ist-Kosten und -Stunden aus den Buchungen, Leistung zu Einheitspreisen.
 */
export function controllingAuswerten(lv: Leistungsverzeichnis): { zeilen: ControllingZeile[]; summe: ControllingZeile; ohneKalkulation: number } {
  const kalk = lv.kalkulation;
  const ml = kalk ? mittellohn(kalk.grundlagen) : undefined;
  const menge = mengenquelle(lv, 'leistung');
  type Acc = { titel?: string; leistung: bigint; sollH: bigint; istH: bigint; soll: Record<KostenArt, bigint>; ist: Record<KostenArt, bigint>; auftrag: bigint; rest: bigint };
  const lgs = new Map<string, Acc>();
  const acc = (lg: string, titel?: string) => { let a = lgs.get(lg); if (!a) { a = { titel, leistung: 0n, sollH: 0n, istH: 0n, soll: NULLEN(), ist: NULLEN(), auftrag: 0n, rest: 0n }; lgs.set(lg, a); } return a; };
  for (const lg of lv.leistungsgruppen) acc(lg.nr, lg.ueberschrift);
  let ohneKalkulation = 0;
  for (const k of allePositionen(lv)) {
    if (!zaehltZurSumme(k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const m = menge(key, k.pos) ?? '0';
    const lvMenge = toScaled(k.pos.menge ?? '0', 3);
    const m3 = toScaled(m, 3);
    if (m3 === 0n && lvMenge === 0n) continue;
    const a = acc(k.lg.nr, k.lg.ueberschrift);
    a.leistung += divRound(m3 * toScaled(k.pos.einheitspreis ?? '0', 2), 1000n);
    a.auftrag += divRound(lvMenge * toScaled(k.pos.einheitspreis ?? '0', 2), 1000n);
    const pk = kalk?.positionen[k.pos.id];
    if (!pk || !ml) { if (m3 !== 0n) ohneKalkulation++; continue; }
    const pp = positionsPreis(kalk!.grundlagen, pk, ml);
    const restMenge = lvMenge > m3 ? lvMenge - m3 : 0n;
    if (restMenge) a.rest += divRound(toScaled(pp.kostenLohn, 4) * restMenge, 10n ** 5n) + divRound(toScaled(pp.kostenSonstiges, 4) * restMenge, 10n ** 5n);
    a.sollH += divRound(toScaled(pk.aufwandswert ?? '0', 4) * m3, 10n ** 5n);
    a.soll.lohn += divRound(toScaled(pp.kostenLohn, 4) * m3, 10n ** 5n);
    for (const art of ['material', 'geraet', 'fremdleistung', 'sonstiges'] as const) a.soll[art] += divRound(toScaled(pp.jeArt[art], 4) * m3, 10n ** 5n);
  }
  for (const b of lv.controlling?.buchungen ?? []) {
    const a = acc(b.lg ?? '', b.lg ? undefined : 'nicht zugeordnet');
    a.ist[b.art] += toScaled(b.betrag, 2);
    if (b.stunden) a.istH += toScaled(b.stunden, 2);
  }
  const zeile = (lg: string, a: Acc): ControllingZeile => {
    const sg = Object.values(a.soll).reduce((s, x) => s + x, 0n);
    const ig = Object.values(a.ist).reduce((s, x) => s + x, 0n);
    const f = (r: Record<KostenArt, bigint>, g: bigint) => ({ ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fromScaled(v, 2)])), gesamt: fromScaled(g, 2) }) as Record<KostenArt, string> & { gesamt: string };
    return {
      lg, titel: a.titel, leistung: fromScaled(a.leistung, 2), sollStunden: fromScaled(a.sollH, 2), istStunden: fromScaled(a.istH, 2), soll: f(a.soll, sg), ist: f(a.ist, ig),
      abweichung: fromScaled(ig - sg, 2), ergebnis: fromScaled(a.leistung - ig, 2),
      restaufwand: fromScaled(a.rest, 2), prognoseKosten: fromScaled(ig + a.rest, 2), prognoseErgebnis: fromScaled(a.auftrag - ig - a.rest, 2),
    };
  };
  const zeilen = [...lgs].filter(([, a]) => a.leistung || a.rest || Object.values(a.ist).some((x) => x) || Object.values(a.soll).some((x) => x)).map(([lg, a]) => zeile(lg, a));
  const ges: Acc = { titel: 'Gesamt', leistung: 0n, sollH: 0n, istH: 0n, soll: NULLEN(), ist: NULLEN(), auftrag: 0n, rest: 0n };
  for (const a of lgs.values()) {
    ges.leistung += a.leistung; ges.sollH += a.sollH; ges.istH += a.istH; ges.auftrag += a.auftrag; ges.rest += a.rest;
    for (const k of Object.keys(ges.soll) as KostenArt[]) { ges.soll[k] += a.soll[k]; ges.ist[k] += a.ist[k]; }
  }
  return { zeilen, summe: zeile('', ges), ohneKalkulation };
}

export const neueBuchung = (d: Partial<IstBuchung> = {}): IstBuchung => ({ id: newId('ib'), art: 'material', betrag: '0', ...d });

// ---------------------------------------------------------------------------
// Angebotsbuch

export type AngebotsStatus = 'in-bearbeitung' | 'abgegeben' | 'beauftragt' | 'nicht-beauftragt' | 'zurueckgezogen';
export const ANGEBOTS_STATUS: Record<AngebotsStatus, string> = { 'in-bearbeitung': 'in Bearbeitung', abgegeben: 'abgegeben', beauftragt: 'beauftragt', 'nicht-beauftragt': 'nicht beauftragt', zurueckgezogen: 'zurückgezogen' };

export interface Angebotsdaten {
  /** Laufende Angebotsnummer */
  nr?: string;
  status: AngebotsStatus;
  auftraggeber?: string;
  abgabeAm?: string;
  /** Bindefrist */
  bindefrist?: string;
  /** Angebotssumme netto (bei Abgabe festgehalten) */
  summe?: string;
  /** Rang bei der Angebotsöffnung bzw. Abstand zum Bestbieter */
  rang?: string;
  bestbieterSumme?: string;
  bearbeiter?: string;
  anmerkung?: string;
}

export interface AngebotsbuchEintrag extends Angebotsdaten {
  lvId: string;
  lvCode?: string;
  bezeichnung?: string;
  vorhaben?: string;
  projektId?: string;
  /** Abstand zum Bestbieter in % */
  abstandProzent?: string;
}

export function angebotsbuchEintrag(lv: Leistungsverzeichnis, summe?: string): AngebotsbuchEintrag | undefined {
  const a = lv.angebot;
  if (!a) return undefined;
  const s = a.summe ?? summe;
  const abstand = s && a.bestbieterSumme && toScaled(a.bestbieterSumme, 2) > 0n
    ? fromScaled(divRound((toScaled(s, 2) - toScaled(a.bestbieterSumme, 2)) * 10000n, toScaled(a.bestbieterSumme, 2)), 2) : undefined;
  return { ...a, ...(s ? { summe: s } : {}), lvId: lv.id, lvCode: lv.kenndaten.lvCode, bezeichnung: lv.kenndaten.lvBezeichnung, vorhaben: lv.kenndaten.vorhaben, projektId: lv.projektId, ...(abstand ? { abstandProzent: abstand } : {}) };
}

/** Angebotsbuch-Statistik: Anzahl und Summen je Status, Trefferquote */
export function angebotsStatistik(eintraege: AngebotsbuchEintrag[]): { jeStatus: Record<AngebotsStatus, { anzahl: number; summe: string }>; trefferquote?: string } {
  const jeStatus = Object.fromEntries(Object.keys(ANGEBOTS_STATUS).map((k) => [k, { anzahl: 0, s: 0n }])) as Record<AngebotsStatus, { anzahl: number; s: bigint }>;
  for (const e of eintraege) { const x = jeStatus[e.status]; if (!x) continue; x.anzahl++; x.s += toScaled(e.summe ?? '0', 2); }
  const entschieden = jeStatus.beauftragt.anzahl + jeStatus['nicht-beauftragt'].anzahl;
  return {
    jeStatus: Object.fromEntries(Object.entries(jeStatus).map(([k, v]) => [k, { anzahl: v.anzahl, summe: fromScaled(v.s, 2) }])) as Record<AngebotsStatus, { anzahl: number; summe: string }>,
    ...(entschieden ? { trefferquote: (jeStatus.beauftragt.anzahl * 100 / entschieden).toFixed(1) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Deckungsbeiträge, Umlageverfolgung und Bauerlösabgrenzung

export interface DeckungsbeitragZeile {
  key: string;
  lg: string;
  stichwort?: string;
  einheit?: string;
  /** Auftragsmenge (LV) */
  menge: string;
  /** Leistungsmenge zum Stichtag */
  leistung: string;
  /** Einheitspreis des LV (Angebots-/Auftragspreis) */
  ep: string;
  /** Einzelkosten je Einheit (Lohn + Sonstiges ohne Zuschläge) */
  kosten: string;
  /** Deckungsbeitrag je Einheit = EP − Einzelkosten */
  db: string;
  dbProzent?: string;
  /** Deckungsbeitrag × Auftragsmenge */
  dbAuftrag: string;
  /** Kalkulierter EP vor Umlagen */
  epKalkuliert: string;
  /** Änderung des EP durch Umlagen (je Einheit) */
  umlage: string;
  /** Umlage × Leistungsmenge = durch Umlagen vorgezogener (+) bzw. zurückgehaltener (−) Erlös */
  umlageLeistung: string;
}

export interface Deckungsbeitraege {
  zeilen: DeckungsbeitragZeile[];
  auftrag: string;
  kosten: string;
  db: string;
  dbProzent?: string;
  /** Leistung zu Einheitspreisen */
  leistung: string;
  /** Rückstellungsbetrag = Σ Umlage × Leistungsmenge (positiv: Erlös zum Stichtag durch Umlagen zu hoch) */
  rueckstellung: string;
  /** Bereinigte Leistung = Leistung − Rückstellungsbetrag (Bauerlösabgrenzung) */
  leistungBereinigt: string;
}

/**
 * Deckungsbeitragsliste je Position (EP − Einzelkosten der Kalkulation) mit Umlageverfolgung:
 * Umlagen verschieben Erlös zwischen Positionen; werden die begünstigten Positionen früher
 * gebaut, ist die Leistung zum Stichtag zu hoch. Der Rückstellungsbetrag gleicht das aus.
 */
export function deckungsbeitraege(lv: Leistungsverzeichnis): Deckungsbeitraege {
  const kalk = lv.kalkulation;
  const zeilen: DeckungsbeitragZeile[] = [];
  let auftrag = 0n, kosten = 0n, leistung = 0n, rueck = 0n;
  if (!kalk) return { zeilen, auftrag: '0.00', kosten: '0.00', db: '0.00', leistung: '0.00', rueckstellung: '0.00', leistungBereinigt: '0.00' };
  const ml = mittellohn(kalk.grundlagen);
  const umlagen = umlagenRechnen(lv).preise;
  const lmenge = mengenquelle(lv, 'leistung');
  for (const k of allePositionen(lv)) {
    const pk = kalk.positionen[k.pos.id];
    if (!pk || k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const pp = positionsPreis(kalk.grundlagen, pk, ml);
    const u = umlagen.get(k.pos.id);
    const ep = toScaled(k.pos.einheitspreis ?? u?.ep ?? pp.ep, 2);
    const ek4 = toScaled(pp.kostenLohn, 4) + toScaled(pp.kostenSonstiges, 4);
    const db4 = ep * 100n - ek4;
    const m = toScaled(k.pos.menge ?? '0', 3);
    const l = toScaled(lmenge(key, k.pos) ?? '0', 3);
    const delta = toScaled(u?.delta ?? '0', 2);
    const ul = divRound(delta * l, 1000n);
    const a = divRound(ep * m, 1000n), e = divRound(ek4 * m, 10n ** 5n);
    auftrag += a; kosten += e; rueck += ul;
    leistung += divRound(ep * l, 1000n);
    zeilen.push({
      key, lg: k.lg.nr, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz, einheit: k.pos.einheit, menge: fromScaled(m, 3), leistung: fromScaled(l, 3),
      ep: fromScaled(ep, 2), kosten: fromScaled(divRound(ek4, 100n), 2), db: fromScaled(divRound(db4, 100n), 2),
      ...(ep > 0n ? { dbProzent: fromScaled(divRound(db4 * 100n, ep), 2) } : {}),
      dbAuftrag: fromScaled(a - e, 2), epKalkuliert: pp.ep, umlage: fromScaled(delta, 2), umlageLeistung: fromScaled(ul, 2),
    });
  }
  return {
    zeilen, auftrag: fromScaled(auftrag, 2), kosten: fromScaled(kosten, 2), db: fromScaled(auftrag - kosten, 2),
    ...(auftrag > 0n ? { dbProzent: fromScaled(divRound((auftrag - kosten) * 10000n, auftrag), 2) } : {}),
    leistung: fromScaled(leistung, 2), rueckstellung: fromScaled(rueck, 2), leistungBereinigt: fromScaled(leistung - rueck, 2),
  };
}

// ---------------------------------------------------------------------------
// Leistungsbewertung und Auftragsentwicklung

export interface Leistungsbewertung {
  stichtag?: string;
  /** Auftragswert (LV-Menge × EP) */
  auftrag: string;
  /** Leistung zu Einheitspreisen laut Leistungsstand (letzte Rechnung bzw. erfasste Leistung) */
  abgerechnet: string;
  /** Abgrenzungsblätter (geprüfte Menge × EP) */
  abgrenzungBlaetter: string;
  /** Weitere Abgrenzungen (manuell) */
  abgrenzungSonstige: string;
  vorraete: string;
  /** Bewertete Gesamtleistung = abgerechnet + Abgrenzungen + Vorräte */
  gesamt: string;
  /** Rückstellung aus Umlagen (siehe Deckungsbeiträge), wird abgezogen */
  rueckstellung: string;
  bereinigt: string;
  /** Leistungsgrad in % des Auftrags */
  leistungsgradProzent?: string;
  /** Auftragsentwicklung: voraussichtliche Umsätze bis Bauende */
  restumsatz: string;
  /** Erwarteter Endumsatz = bereinigte Leistung + Restumsatz */
  endumsatz: string;
  /** Endumsatz − Auftrag (Mehr- bzw. Minderumsatz) */
  abweichung: string;
  monate: { monat: string; betrag: string; kumuliert: string }[];
}

const summe = (l?: { betrag: string }[]) => (l ?? []).reduce((s, x) => s + toScaled(x.betrag || '0', 2), 0n);

/** Bewertung der erbrachten Leistung zum Stichtag (Bauerlös) und erwarteter Endumsatz */
export function leistungsbewertung(lv: Leistungsverzeichnis): Leistungsbewertung {
  const b = lv.controlling?.bewertung;
  const c = controllingAuswerten(lv);
  let auftrag = 0n;
  const ep = new Map<string, bigint>();
  for (const k of allePositionen(lv)) {
    if (!zaehltZurSumme(k.pos) || k.pos.einheit === undefined) continue;
    const e = toScaled(k.pos.einheitspreis ?? '0', 2);
    ep.set(positionsSchluessel(k.nr, k.pos.mfv), e);
    auftrag += divRound(toScaled(k.pos.menge ?? '0', 3) * e, 1000n);
  }
  let blaetter = 0n;
  for (const blatt of aufmassblaetter(lv).filter((x) => x.abgrenzung)) {
    for (const [key, p] of Object.entries(blattAuswerten(lv, blatt).positionen)) blaetter += divRound(toScaled(p.geprueft, 3) * (ep.get(key) ?? 0n), 1000n);
  }
  const abgerechnet = toScaled(c.summe.leistung, 2);
  const sonst = summe(b?.abgrenzung), vorr = summe(b?.vorraete);
  const gesamt = abgerechnet + blaetter + sonst + vorr;
  const rueck = toScaled(deckungsbeitraege(lv).rueckstellung, 2);
  const bereinigt = gesamt - rueck;
  let kum = bereinigt;
  const monate = [...(b?.auftragsentwicklung ?? [])].sort((x, y) => x.monat.localeCompare(y.monat)).map((m) => {
    kum += toScaled(m.betrag || '0', 2);
    return { monat: m.monat, betrag: fromScaled(toScaled(m.betrag || '0', 2), 2), kumuliert: fromScaled(kum, 2) };
  });
  const rest = kum - bereinigt;
  return {
    stichtag: lv.controlling?.stichtag, auftrag: fromScaled(auftrag, 2), abgerechnet: fromScaled(abgerechnet, 2), abgrenzungBlaetter: fromScaled(blaetter, 2),
    abgrenzungSonstige: fromScaled(sonst, 2), vorraete: fromScaled(vorr, 2), gesamt: fromScaled(gesamt, 2), rueckstellung: fromScaled(rueck, 2), bereinigt: fromScaled(bereinigt, 2),
    ...(auftrag > 0n ? { leistungsgradProzent: fromScaled(divRound(bereinigt * 10000n, auftrag), 2) } : {}),
    restumsatz: fromScaled(rest, 2), endumsatz: fromScaled(kum, 2), abweichung: fromScaled(kum - auftrag, 2), monate,
  };
}
