/**
 * Kalkulation nach ÖNORM B 2061 (vereinfachte Form der K-Blätter):
 *
 *  - K3 Mittellohnpreis: gewichteter Mittellohn der Partie, Aufzahlungen
 *    (Mehrarbeit, Erschwernisse), umgelegte Lohnnebenkosten → Mittellohnkosten;
 *    mit dem Gesamtzuschlag auf Lohn → Mittellohnpreis
 *  - K6 Gesamtzuschlag: Geschäftsgemeinkosten, Bauzinsen, Wagnis, Gewinn,
 *    getrennt für Lohn und Sonstiges (Zuschläge auf die Kosten)
 *  - K7 Positionskalkulation: Aufwandswert (Std/EH) × Mittellohnpreis = Preisanteil Lohn;
 *    Material, Geräte, Fremdleistungen und Sonstiges je Einheit × (1 + Zuschlag) = Preisanteil Sonstiges
 *
 * Gerechnet wird exakt mit Dezimalzahlen; Preisanteile werden auf Cent gerundet,
 * der Einheitspreis ist ihre Summe (wie in der Angebots-ONLV).
 */
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';
import { childElements, el } from './xml/tree.js';
import type { K3Uebernahme } from './k3.js';

export interface Arbeitskraft {
  id: string;
  /** z.B. „Vorarbeiter“, „Facharbeiter“, „Hilfsarbeiter“ */
  bezeichnung: string;
  anzahl: string;
  /** Kollektivvertragslohn bzw. Ist-Lohn je Stunde */
  stundenlohn: string;
}

/** Zuschläge in Prozent auf die Kosten (K6) */
export interface Zuschlaege {
  geschaeftsgemeinkosten?: string;
  bauzinsen?: string;
  wagnis?: string;
  gewinn?: string;
  /** Weitere Zuschläge, z.B. umgelegte Baustellengemeinkosten */
  sonstige?: string;
}

export interface Kalkulationsgrundlagen {
  /** K3: Zusammensetzung der Partie */
  arbeitskraefte: Arbeitskraft[];
  /** Aufzahlungen auf den Lohn in % (Mehrarbeit, Erschwernisse, Montage …) */
  aufzahlungenProzent?: string;
  /** Umgelegte Lohnnebenkosten in % (Sonderzahlungen, Sozialabgaben, Urlaub, Feiertage …) */
  lohnnebenkostenProzent?: string;
  /** Sonstige lohngebundene Kosten je Stunde (z.B. Fahrtkosten, Kleingerät) */
  lohngebundenJeStunde?: string;
  /** K6 */
  zuschlagLohn: Zuschlaege;
  zuschlagSonstiges: Zuschlaege;
  /** Aus diesem K3-Satz übernommen (Bruttomittellohn) */
  k3?: K3Uebernahme;
}

export type KomponentenArt = 'material' | 'geraet' | 'fremdleistung' | 'sonstiges';

export const KOMPONENTEN_ARTEN: { art: KomponentenArt; titel: string }[] = [
  { art: 'material', titel: 'Material' },
  { art: 'geraet', titel: 'Gerät' },
  { art: 'fremdleistung', titel: 'Fremdleistung' },
  { art: 'sonstiges', titel: 'Sonstiges' },
];

export interface Komponente {
  id: string;
  art: KomponentenArt;
  bezeichnung: string;
  /** Menge je Einheit der Position (z.B. 1,05 m² Fliesen je m²) */
  menge: string;
  einheit?: string;
  /** Kosten je Einheit der Komponente (ohne Zuschlag) */
  preis: string;
  /** Abweichender Zuschlag in % (sonst Gesamtzuschlag Sonstiges) */
  zuschlagProzent?: string;
  /** Verweis auf ein Betriebsmittel der Stammdaten (Preis aktualisierbar) */
  betriebsmittelId?: string;
  /** Aus dieser Nachunternehmer-Anfrage übernommen */
  nuAnfrageId?: string;
}

export interface PositionsKalkulation {
  /** Aufwandswert in Stunden je Einheit */
  aufwandswert?: string;
  komponenten: Komponente[];
  anmerkung?: string;
}

export interface Kalkulation {
  grundlagen: Kalkulationsgrundlagen;
  /** Positions-ID → Kalkulation */
  positionen: Record<string, PositionsKalkulation>;
}

export const leereKalkulation = (): Kalkulation => ({
  grundlagen: {
    arbeitskraefte: [
      { id: newId('ak'), bezeichnung: 'Vorarbeiter', anzahl: '1', stundenlohn: '22.00' },
      { id: newId('ak'), bezeichnung: 'Facharbeiter', anzahl: '3', stundenlohn: '19.50' },
      { id: newId('ak'), bezeichnung: 'Hilfsarbeiter', anzahl: '1', stundenlohn: '16.50' },
    ],
    aufzahlungenProzent: '10',
    lohnnebenkostenProzent: '95',
    zuschlagLohn: { geschaeftsgemeinkosten: '8', bauzinsen: '1', wagnis: '2', gewinn: '3' },
    zuschlagSonstiges: { geschaeftsgemeinkosten: '6', bauzinsen: '1', wagnis: '2', gewinn: '3' },
  },
  positionen: {},
});

// Interne Skala: 6 Nachkommastellen, damit Zwischenergebnisse nicht vorzeitig gerundet werden
const S = 6;
const E = 10n ** BigInt(S);
const z = (v: string | undefined) => toScaled(v && v.trim() ? v : '0', S);
const mal = (a: bigint, b: bigint) => divRound(a * b, E);
const prozent = (betrag: bigint, p: bigint) => divRound(betrag * p, 100n * E);
const aufCent = (v: bigint) => fromScaled(divRound(v, 10n ** BigInt(S - 2)), 2);
const aus = (v: bigint, stellen = 2) => fromScaled(divRound(v, 10n ** BigInt(S - stellen)), stellen);

export const zuschlagSumme = (zs: Zuschlaege): bigint =>
  z(zs.geschaeftsgemeinkosten) + z(zs.bauzinsen) + z(zs.wagnis) + z(zs.gewinn) + z(zs.sonstige);

export interface Mittellohn {
  /** Summe der Arbeitskräfte */
  anzahl: string;
  /** Gewichteter Mittellohn je Stunde */
  mittellohn: string;
  aufzahlungen: string;
  lohnnebenkosten: string;
  lohngebunden: string;
  /** Mittellohnkosten je Stunde */
  mittellohnkosten: string;
  /** Gesamtzuschlag Lohn in % */
  gesamtzuschlagLohn: string;
  /** Gesamtzuschlag Sonstiges in % */
  gesamtzuschlagSonstiges: string;
  /** Mittellohnpreis je Stunde (auf Cent) */
  mittellohnpreis: string;
}

export function mittellohn(g: Kalkulationsgrundlagen): Mittellohn {
  let n = 0n, summe = 0n;
  for (const a of g.arbeitskraefte) {
    const k = z(a.anzahl);
    n += k;
    summe += mal(k, z(a.stundenlohn));
  }
  const ml = n === 0n ? 0n : divRound(summe * E, n);
  const aufz = prozent(ml, z(g.aufzahlungenProzent));
  const lnk = prozent(ml + aufz, z(g.lohnnebenkostenProzent));
  const geb = z(g.lohngebundenJeStunde);
  const mlk = ml + aufz + lnk + geb;
  const gzL = zuschlagSumme(g.zuschlagLohn);
  const mlp = mlk + prozent(mlk, gzL);
  return {
    anzahl: aus(n, 2),
    mittellohn: aus(ml, 4),
    aufzahlungen: aus(aufz, 4),
    lohnnebenkosten: aus(lnk, 4),
    lohngebunden: aus(geb, 4),
    mittellohnkosten: aus(mlk, 4),
    gesamtzuschlagLohn: aus(gzL, 2),
    gesamtzuschlagSonstiges: aus(zuschlagSumme(g.zuschlagSonstiges), 2),
    mittellohnpreis: aufCent(mlp),
  };
}

export interface KomponentenErgebnis {
  id: string;
  /** Kosten je Einheit der Position (Menge × Preis) */
  kosten: string;
  zuschlagProzent: string;
  /** Preis je Einheit der Position inkl. Zuschlag */
  preis: string;
}

export interface PositionsPreis {
  /** Lohnkosten je Einheit (Aufwandswert × Mittellohnkosten) */
  kostenLohn: string;
  /** Kosten Sonstiges je Einheit (ohne Zuschlag) */
  kostenSonstiges: string;
  /** Preisanteil Lohn (auf Cent) */
  lohn: string;
  /** Preisanteil Sonstiges (auf Cent) */
  sonstiges: string;
  /** Einheitspreis = Lohn + Sonstiges */
  ep: string;
  /** Kosten je Art (Material, Gerät, …) ohne Zuschlag */
  jeArt: Record<KomponentenArt, string>;
  komponenten: KomponentenErgebnis[];
}

export function positionsPreis(g: Kalkulationsgrundlagen, pk: PositionsKalkulation, ml: Mittellohn = mittellohn(g)): PositionsPreis {
  const aw = z(pk.aufwandswert);
  const kostenLohn = mal(aw, z(ml.mittellohnkosten));
  const lohn = mal(aw, z(ml.mittellohnpreis));
  const gzS = z(ml.gesamtzuschlagSonstiges);
  let kostenS = 0n, preisS = 0n;
  const jeArt: Record<KomponentenArt, bigint> = { material: 0n, geraet: 0n, fremdleistung: 0n, sonstiges: 0n };
  const komponenten = pk.komponenten.map((k) => {
    const kosten = mal(z(k.menge), z(k.preis));
    const zs = k.zuschlagProzent !== undefined && k.zuschlagProzent !== '' ? z(k.zuschlagProzent) : gzS;
    const preis = kosten + prozent(kosten, zs);
    kostenS += kosten;
    preisS += preis;
    jeArt[k.art] = (jeArt[k.art] ?? 0n) + kosten;
    return { id: k.id, kosten: aus(kosten, 4), zuschlagProzent: aus(zs, 2), preis: aus(preis, 4) };
  });
  const lohnCent = aufCent(lohn), sonstCent = aufCent(preisS);
  return {
    kostenLohn: aus(kostenLohn, 4),
    kostenSonstiges: aus(kostenS, 4),
    lohn: lohnCent,
    sonstiges: sonstCent,
    ep: fromScaled(toScaled(lohnCent, 2) + toScaled(sonstCent, 2), 2),
    jeArt: Object.fromEntries(Object.entries(jeArt).map(([a, v]) => [a, aus(v, 4)])) as Record<KomponentenArt, string>,
    komponenten,
  };
}

/** Hat das LV ein Preisanteilmodell mit Lohn/Sonstiges? */
export function hatPreisanteile(lv: Leistungsverzeichnis): boolean {
  const m = lv.kenndaten.preisanteilmodell;
  return !!m && childElements(m).some((c) => c.name.replace(/^.*:/, '') === 'preisanteile');
}

/** Setzt das Preisanteilmodell Lohn/Sonstiges (für Angebote mit Preisanteilen) */
export function preisanteileEinschalten(lv: Leistungsverzeichnis): void {
  lv.kenndaten.preisanteilmodell = el('preisanteilmodell', {}, [
    el('preisanteile', {}, [el('preisanteilbez', {}, [el('preisanteil1bez', {}, ['Lohn']), el('preisanteil2bez', {}, ['Sonstiges'])])]),
  ]);
}

export interface KalkulationsUebernahme {
  positionen: number;
  mitPreisanteilen: boolean;
}

/**
 * Überträgt die kalkulierten Preise in die Positionen (Einheitspreis und,
 * wenn das LV Preisanteile vorsieht, Lohn/Sonstiges).
 */
export function kalkulationUebernehmen(lv: Leistungsverzeichnis, opts: { nurPositionen?: string[] } = {}): KalkulationsUebernahme {
  const k = lv.kalkulation;
  if (!k) return { positionen: 0, mitPreisanteilen: false };
  const ml = mittellohn(k.grundlagen);
  const mitPa = hatPreisanteile(lv);
  let n = 0;
  for (const { pos } of allePositionen(lv)) {
    const pk = k.positionen[pos.id];
    if (!pk || pos.einheit === undefined) continue;
    if (opts.nurPositionen && !opts.nurPositionen.includes(pos.id)) continue;
    const r = positionsPreis(k.grundlagen, pk, ml);
    setzePreis(pos, r, mitPa);
    n++;
  }
  return { positionen: n, mitPreisanteilen: mitPa };
}

function setzePreis(pos: Position, r: PositionsPreis, mitPa: boolean) {
  pos.einheitspreis = r.ep;
  if (mitPa) {
    pos.preisanteilLohn = r.lohn;
    pos.preisanteilSonstiges = r.sonstiges;
  } else {
    delete pos.preisanteilLohn;
    delete pos.preisanteilSonstiges;
  }
}

export const neueKomponente = (art: KomponentenArt = 'material', d: Partial<Komponente> = {}): Komponente => ({
  id: newId('kk'), art, bezeichnung: '', menge: '1', preis: '0', ...d,
});

/** Alle in diesem LV verwendeten Komponenten (für Vorschläge beim Erfassen), je Bezeichnung die zuletzt verwendete */
export function komponentenKatalog(k: Kalkulation | undefined): Komponente[] {
  const m = new Map<string, Komponente>();
  for (const pk of Object.values(k?.positionen ?? {})) for (const c of pk.komponenten) if (c.bezeichnung.trim()) m.set(`${c.art}|${c.bezeichnung.trim().toLowerCase()}`, c);
  return [...m.values()].sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung));
}

/**
 * Neuen Einheitspreis auf die Preisanteile Lohn/Sonstiges aufteilen: im bisherigen Verhältnis,
 * Lohn auf Cent gerundet, die Rundungsdifferenz trägt „Sonstiges“. Ohne bisherige Anteile
 * (oder bei bisherigem Preis 0) geht der ganze Preis in „Sonstiges“.
 */
export function epAufteilen(pos: Pick<Position, 'preisanteilLohn' | 'preisanteilSonstiges'>, neuerEp: string | undefined): Pick<Position, 'einheitspreis' | 'preisanteilLohn' | 'preisanteilSonstiges'> {
  if (neuerEp === undefined || neuerEp === '') return { einheitspreis: undefined, preisanteilLohn: undefined, preisanteilSonstiges: undefined };
  const neu = toScaled(neuerEp, 2);
  const l = toScaled(pos.preisanteilLohn || '0', 2), s = toScaled(pos.preisanteilSonstiges || '0', 2);
  const alt = l + s;
  const lohn = alt === 0n ? 0n : divRound(neu * l, alt);
  return { einheitspreis: fromScaled(neu, 2), preisanteilLohn: fromScaled(lohn, 2), preisanteilSonstiges: fromScaled(neu - lohn, 2) };
}

/** Einheitspreis als Summe der Preisanteile */
export function epAusAnteilen(lohn: string | undefined, sonstiges: string | undefined): Pick<Position, 'einheitspreis' | 'preisanteilLohn' | 'preisanteilSonstiges'> {
  if (!lohn && !sonstiges) return { einheitspreis: undefined, preisanteilLohn: undefined, preisanteilSonstiges: undefined };
  const l = toScaled(lohn || '0', 2), s = toScaled(sonstiges || '0', 2);
  return { einheitspreis: fromScaled(l + s, 2), preisanteilLohn: fromScaled(l, 2), preisanteilSonstiges: fromScaled(s, 2) };
}
