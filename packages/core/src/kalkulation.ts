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
import { zaehltZurSumme } from './calc.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';
import { childElements, el, textOf, type XmlElement } from './xml/tree.js';
import type { K3Uebernahme } from './k3.js';
import { formelWert, type AusmassVariable } from './mengenermittlung.js';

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
  /** Kalkulationsvariablen, in allen K7-Ansätzen verwendbar (z.B. Dicke = 0,2; Verschnitt = 1,05) */
  variablen?: AusmassVariable[];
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
  /** Rechenansatz für die Menge bzw. die Kosten je Einheit (mit Variablen, z.B. „Dicke*Verschnitt“) */
  mengeFormel?: string;
  preisFormel?: string;
}

export interface PositionsKalkulation {
  /** Aufwandswert in Stunden je Einheit */
  aufwandswert?: string;
  /** Bauarbeitsschlüssel (BAS) für die Stundenkontrolle; leer = nicht zugeordnet */
  bas?: string;
  komponenten: Komponente[];
  anmerkung?: string;
  /** Rechenansatz für den Aufwandswert (mit Variablen) */
  aufwandswertFormel?: string;
  /** Variablen nur dieser Position (überschreiben gleichnamige Kalkulationsvariablen) */
  variablen?: AusmassVariable[];
}

/**
 * Umlage (Preisabstimmung): Der kalkulierte Betrag der Quellpositionen (z.B. Baustellengemeinkosten)
 * oder ein fester Betrag wird ganz oder teilweise auf die Zielpositionen verteilt.
 */
export interface Umlage {
  id: string;
  bezeichnung: string;
  /** Positions-IDs, deren Betrag umgelegt wird */
  quellen: string[];
  /** Anteil des Quellbetrags, der umgelegt wird (Standard 100 %) */
  anteilProzent?: string;
  /** Zusätzlicher fester Betrag (z.B. nicht als Position ausgeschriebene Gemeinkosten) */
  betrag?: string;
  /** Ziel: Leistungsgruppen-Nummern; leer = alle übrigen Positionen */
  zielLgs?: string[];
  /** Verteilung nach dem kalkulierten Gesamtpreis, nur auf Lohn oder nur auf Sonstiges */
  basis: 'gesamt' | 'lohn' | 'sonstiges';
}

export interface Kalkulation {
  grundlagen: Kalkulationsgrundlagen;
  /** Positions-ID → Kalkulation */
  positionen: Record<string, PositionsKalkulation>;
  umlagen?: Umlage[];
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

/** Bezeichnungen der beiden Preisanteile (z.B. Lohn/Sonstiges) oder undefined ohne Preisanteilmodell */
export function preisanteilBezeichnungen(lv: Leistungsverzeichnis): [string, string] | undefined {
  if (!hatPreisanteile(lv)) return undefined;
  const finde = (e: XmlElement, n: string): XmlElement | undefined => {
    for (const c of childElements(e)) { if (c.name.replace(/^.*:/, '') === n) return c; const t = finde(c, n); if (t) return t; }
    return undefined;
  };
  const m = lv.kenndaten.preisanteilmodell!;
  return [textOf(finde(m, 'preisanteil1bez')) ?? 'Lohn', textOf(finde(m, 'preisanteil2bez')) ?? 'Sonstiges'];
}

/** Preisanteilmodell setzen (zwei Anteile mit Bezeichnung) oder auf „keine Preisanteile“ zurücksetzen */
export function preisanteilBezeichnungenSetzen(lv: Leistungsverzeichnis, bez: [string, string] | undefined): void {
  lv.kenndaten.preisanteilmodell = bez
    ? el('preisanteilmodell', {}, [el('preisanteile', {}, [el('preisanteilbez', {}, [el('preisanteil1bez', {}, [bez[0] || 'Lohn']), el('preisanteil2bez', {}, [bez[1] || 'Sonstiges'])])])])
    : el('preisanteilmodell', {}, [el('keinepreisanteile')]);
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
  const umgelegt = k.umlagen?.length ? umlagenRechnen(lv).preise : undefined;
  let n = 0;
  for (const { pos } of allePositionen(lv)) {
    const pk = k.positionen[pos.id];
    if (!pk || pos.einheit === undefined) continue;
    if (opts.nurPositionen && !opts.nurPositionen.includes(pos.id)) continue;
    const u = umgelegt?.get(pos.id);
    const r = u ? { ...positionsPreis(k.grundlagen, pk, ml), lohn: u.lohn, sonstiges: u.sonstiges, ep: u.ep } : positionsPreis(k.grundlagen, pk, ml);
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

// ---------------------------------------------------------------------------
// Umlagen

export interface UmlagePreis { lohn: string; sonstiges: string; ep: string; /** Änderung des EP durch Umlagen */ delta: string }

export interface UmlageErgebnis {
  /** Positions-ID → Preis nach Umlagen (nur kalkulierte Positionen) */
  preise: Map<string, UmlagePreis>;
  protokoll: { id: string; bezeichnung: string; umgelegt: string; basis: string; zielPositionen: number; rundungsdifferenz: string }[];
}

/**
 * Wendet die Umlagen der Reihe nach auf die kalkulierten Preise an. Quellpositionen werden um den
 * umgelegten Anteil vermindert, Zielpositionen erhalten je Einheit einen Zuschlag im Verhältnis
 * ihres (Lohn-, Sonstiges- oder Gesamt-)Betrags. Preise werden je Einheit auf Cent gerundet; die
 * dadurch entstehende Differenz wird im Protokoll ausgewiesen.
 */
export function umlagenRechnen(lv: Leistungsverzeichnis): UmlageErgebnis {
  const k = lv.kalkulation;
  const preise = new Map<string, UmlagePreis>();
  const protokoll: UmlageErgebnis['protokoll'] = [];
  if (!k) return { preise, protokoll };
  const ml = mittellohn(k.grundlagen);
  type Z = { lohn: bigint; sonst: bigint; ep0: bigint; menge: bigint; lg: string; zaehlt: boolean };
  const z = new Map<string, Z>();
  for (const { pos, lg } of allePositionen(lv)) {
    const pk = k.positionen[pos.id];
    if (!pk || pos.einheit === undefined) continue;
    const r = positionsPreis(k.grundlagen, pk, ml);
    const lohn = toScaled(r.lohn, 2), sonst = toScaled(r.sonstiges, 2);
    z.set(pos.id, { lohn, sonst, ep0: lohn + sonst, menge: toScaled(pos.menge ?? '0', 3), lg: lg.nr, zaehlt: zaehltZurSumme(pos) });
  }
  const betragVon = (x: Z, teil: bigint) => divRound(teil * x.menge, 1000n); // Cent
  for (const u of k.umlagen ?? []) {
    const anteil = toScaled(u.anteilProzent || '100', 4);
    let summe = toScaled(u.betrag || '0', 2);
    const quellen = new Set(u.quellen);
    for (const id of quellen) {
      const x = z.get(id);
      if (!x || !x.zaehlt) continue; // Eventual- und Wahlpositionen sind nicht in der Angebotssumme
      const abzugL = divRound(x.lohn * anteil, 1000000n), abzugS = divRound(x.sonst * anteil, 1000000n);
      summe += betragVon(x, abzugL + abzugS);
      x.lohn -= abzugL; x.sonst -= abzugS;
    }
    const ziele = [...z.entries()].filter(([id, x]) => !quellen.has(id) && x.zaehlt && x.menge > 0n && (!u.zielLgs?.length || u.zielLgs.includes(x.lg)));
    const teil = (x: Z) => (u.basis === 'lohn' ? x.lohn : u.basis === 'sonstiges' ? x.sonst : x.lohn + x.sonst);
    const basis = ziele.reduce((s, [, x]) => s + betragVon(x, teil(x)), 0n);
    let verteilt = 0n;
    if (basis > 0n && summe !== 0n) {
      for (const [, x] of ziele) {
        const t = teil(x);
        if (t === 0n) continue;
        // Zuschlag je Einheit = Teil × Summe / Basis (auf Cent)
        const zuschlag = divRound(t * summe, basis);
        if (u.basis === 'lohn') x.lohn += zuschlag;
        else if (u.basis === 'sonstiges') x.sonst += zuschlag;
        else {
          const zl = x.lohn + x.sonst === 0n ? 0n : divRound(zuschlag * x.lohn, x.lohn + x.sonst);
          x.lohn += zl; x.sonst += zuschlag - zl;
        }
        verteilt += betragVon(x, zuschlag);
      }
    }
    protokoll.push({ id: u.id, bezeichnung: u.bezeichnung, umgelegt: fromScaled(summe, 2), basis: fromScaled(basis, 2), zielPositionen: ziele.length, rundungsdifferenz: fromScaled(verteilt - (basis > 0n ? summe : 0n), 2) });
  }
  for (const [id, x] of z) {
    const ep = x.lohn + x.sonst;
    preise.set(id, { lohn: fromScaled(x.lohn, 2), sonstiges: fromScaled(x.sonst, 2), ep: fromScaled(ep, 2), delta: fromScaled(ep - x.ep0, 2) });
  }
  return { preise, protokoll };
}

export const neueUmlage = (bezeichnung = 'Umlage Baustellengemeinkosten'): Umlage => ({ id: newId('um'), bezeichnung, quellen: [], anteilProzent: '100', basis: 'gesamt' });

// ---------------------------------------------------------------------------
// Betriebsmittel in der Kalkulation

/** Ersetzt eine Komponente (nach Betriebsmittel oder Art + Bezeichnung) in allen Positionen; Mengen bleiben erhalten */
export function komponentenTauschen(lv: Leistungsverzeichnis, alt: { art: KomponentenArt; bezeichnung: string; betriebsmittelId?: string }, neu: Pick<Komponente, 'art' | 'bezeichnung' | 'preis' | 'einheit' | 'betriebsmittelId'>): { komponenten: number; positionen: number } {
  let komponenten = 0, positionen = 0;
  const passt = (c: Komponente) => (alt.betriebsmittelId ? c.betriebsmittelId === alt.betriebsmittelId : c.art === alt.art && c.bezeichnung.trim().toLowerCase() === alt.bezeichnung.trim().toLowerCase());
  for (const pk of Object.values(lv.kalkulation?.positionen ?? {})) {
    let hier = 0;
    for (const c of pk.komponenten) {
      if (!passt(c)) continue;
      c.art = neu.art; c.bezeichnung = neu.bezeichnung; c.preis = neu.preis; c.einheit = neu.einheit;
      if (neu.betriebsmittelId) c.betriebsmittelId = neu.betriebsmittelId; else delete c.betriebsmittelId;
      hier++;
    }
    if (hier) { komponenten += hier; positionen++; }
  }
  return { komponenten, positionen };
}

export interface BetriebsmittelAbcZeile {
  art: KomponentenArt | 'lohn';
  bezeichnung: string;
  einheit?: string;
  /** Gesamtmenge über alle Positionen (LV-Menge × Menge je Einheit bzw. Stunden) */
  menge: string;
  /** Kosten ohne Zuschlag */
  kosten: string;
  anteil: string;
  kumuliert: string;
  klasse: 'A' | 'B' | 'C';
}

/** ABC-Analyse der Betriebsmittel (Kosten ohne Zuschläge über das ganze LV), Lohn als eine Zeile */
export function betriebsmittelAbc(lv: Leistungsverzeichnis, grenzen: { a: number; b: number } = { a: 80, b: 95 }): BetriebsmittelAbcZeile[] {
  const k = lv.kalkulation;
  if (!k) return [];
  const ml = mittellohn(k.grundlagen);
  const m = new Map<string, { art: BetriebsmittelAbcZeile['art']; bezeichnung: string; einheit?: string; menge: bigint; kosten: bigint }>();
  const add = (key: string, d: { art: BetriebsmittelAbcZeile['art']; bezeichnung: string; einheit?: string }, menge: bigint, kosten: bigint) => {
    const e = m.get(key) ?? { ...d, menge: 0n, kosten: 0n };
    e.menge += menge; e.kosten += kosten;
    m.set(key, e);
  };
  for (const { pos } of allePositionen(lv)) {
    const pk = k.positionen[pos.id];
    if (!pk || pos.einheit === undefined || !pos.menge) continue;
    const pm = z(pos.menge);
    const std = mal(pm, z(pk.aufwandswert));
    if (std) add('lohn', { art: 'lohn', bezeichnung: 'Lohn (Mittellohnkosten)', einheit: 'h' }, std, mal(std, z(ml.mittellohnkosten)));
    for (const c of pk.komponenten) {
      const menge = mal(pm, z(c.menge));
      add(`${c.art}|${c.betriebsmittelId ?? c.bezeichnung.trim().toLowerCase()}`, { art: c.art, bezeichnung: c.bezeichnung, einheit: c.einheit }, menge, mal(menge, z(c.preis)));
    }
  }
  const liste = [...m.values()].filter((x) => x.kosten > 0n).sort((a, b) => (b.kosten > a.kosten ? 1 : b.kosten < a.kosten ? -1 : 0));
  const gesamt = liste.reduce((s, x) => s + x.kosten, 0n);
  let kum = 0n;
  return liste.map((x) => {
    const vorher = gesamt ? Number((kum * 10000n) / gesamt) / 100 : 0;
    kum += x.kosten;
    const anteil = gesamt ? divRound(x.kosten * 100n * E, gesamt) : 0n;
    return {
      art: x.art, bezeichnung: x.bezeichnung, einheit: x.einheit, menge: aus(x.menge, 3), kosten: aus(x.kosten, 2),
      anteil: aus(anteil, 2), kumuliert: aus(gesamt ? divRound(kum * 100n * E, gesamt) : 0n, 2),
      klasse: vorher < grenzen.a ? 'A' : vorher < grenzen.b ? 'B' : 'C',
    };
  });
}

/** Vordefinierte Kalkulationsvariablen: Mittellohnkosten (MLK) und Mittellohnpreis (MLP) je Stunde */
export function kalkulationsVariablen(k: Kalkulation, pk?: PositionsKalkulation, ml: Mittellohn = mittellohn(k.grundlagen)): AusmassVariable[] {
  // spätere Definitionen (Position vor Kalkulation vor vordefiniert) ersetzen gleichnamige
  const m = new Map<string, AusmassVariable>();
  for (const v of [
    { id: 'v-mlk', name: 'MLK', formel: ml.mittellohnkosten, text: 'Mittellohnkosten €/h' },
    { id: 'v-mlp', name: 'MLP', formel: ml.mittellohnpreis, text: 'Mittellohnpreis €/h' },
    ...(k.grundlagen.variablen ?? []),
  ]) m.set(v.name.trim().toLowerCase(), v);
  // innerhalb einer Ebene bleiben doppelte Namen sichtbar (Fehlermeldung „mehrfach definiert“)
  const pos = pk?.variablen ?? [];
  for (const v of pos) m.delete(v.name.trim().toLowerCase());
  return [...m.values(), ...pos];
}

export interface FormelFehlerEintrag { posId: string; feld: string; meldung: string }

/** Wert eines Rechenansatzes ohne überflüssige Nullen („1.050000“ → „1.05“) */
const kurz = (v: string) => (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v);

/**
 * Rechnet alle Rechenansätze der Kalkulation (Aufwandswert, Menge und Kosten je Einheit) mit den
 * Kalkulations- und Positionsvariablen neu und schreibt die Werte in die Zahlenfelder. Fehlerhafte
 * Ansätze behalten den letzten Wert und werden gemeldet.
 */
export function kalkulationFormelnRechnen(k: Kalkulation): FormelFehlerEintrag[] {
  const fehler: FormelFehlerEintrag[] = [];
  const ml = mittellohn(k.grundlagen);
  for (const [posId, pk] of Object.entries(k.positionen)) {
    if (!pk.aufwandswertFormel && !pk.komponenten.some((c) => c.mengeFormel || c.preisFormel)) continue;
    const vars = kalkulationsVariablen(k, pk, ml);
    const rechne = (formel: string | undefined, feld: string, setze: (v: string) => void) => {
      if (!formel?.trim()) return;
      const r = formelWert(formel, vars, 6);
      if (r.wert !== undefined) setze(kurz(r.wert));
      else fehler.push({ posId, feld, meldung: r.fehler ?? 'Ungültiger Ansatz' });
    };
    rechne(pk.aufwandswertFormel, 'Std/EH', (v) => { pk.aufwandswert = v; });
    for (const c of pk.komponenten) {
      rechne(c.mengeFormel, `${c.bezeichnung || 'Komponente'}: Menge`, (v) => { c.menge = v; });
      rechne(c.preisFormel, `${c.bezeichnung || 'Komponente'}: Kosten je EH`, (v) => { c.preis = v; });
    }
  }
  return fehler;
}
