/**
 * Ausschreibung und Vergabe: Bieter, Angebote, Rechenprüfung, Preisspiegel,
 * Spekulationsprüfung und Auftrags-LV.
 *
 * Angebote werden am Ausschreibungs-LV gespeichert (`lv.vergabe`). Die Preise
 * sind je Position über den Positionsschlüssel (Positionsnummer + MFV)
 * zugeordnet, damit sie unabhängig von internen IDs aus Bieterdateien
 * übernommen werden können.
 */
import { positionsbetrag, zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { newId, prognoseVon, type Leistungsverzeichnis, type Position, type PrognoseNr } from './model.js';
import { betrag, divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { beteiligterSchreiben } from './beteiligte.js';
import type { VertieftePruefung } from './vertiefte-pruefung.js';
import type { ZuschlagNachlass } from './rechnungswesen.js';
import { child, childElements, childText, type XmlElement } from './xml/tree.js';

export interface Bieter {
  id: string;
  name: string;
  /** zweite Namenszeile (Kurzname, Abteilung) */
  name2?: string;
  strasse?: string;
  postfach?: string;
  telefax?: string;
  kontaktperson2?: string;
  /** Angebotsdatum, -ort und Form der Abgabe (Post, persönlich, elektronisch) */
  angebotsdatum?: string;
  angebotsort?: string;
  abgabeform?: string;
  /** Skonto in Prozent und Zahlungsziel in Tagen laut Angebot */
  skontoProzent?: string;
  zahlungszielTage?: string;
  plz?: string;
  ort?: string;
  telefon?: string;
  email?: string;
  kontaktperson?: string;
  /** Datum, an dem die Ausschreibungsunterlagen versendet wurden */
  versendetAm?: string;
  notiz?: string;
  /** Ergebnisse der Angebotsprüfung (Bieterdaten: Sachlich, Technisch, Wirtschaftlich) */
  pruefungSachlich?: string;
  pruefungTechnisch?: string;
  pruefungWirtschaftlich?: string;
  /** Umsatzsteuersatz des Bieters in Prozent (Umsatzsteuertabelle; Standard 20) */
  ustProzent?: string;
}

/** Erforderliche Eingaben beim Erfassen der Bieterpreise (Grundeinstellungen Preisvergleich) */
export interface ErforderlicheEingaben {
  /** Einheitspreisanteile Lohn/Sonstiges */
  preisanteile?: boolean;
  /** Einheitspreis */
  ep?: boolean;
  /** Positionspreis laut Bieter (für die Rechenprüfung) */
  pp?: boolean;
  /** LG-, OG-, HG-Summen laut Bieter */
  summen?: boolean;
}

export interface AngebotsPreis {
  /** Anmerkung des Prüfers zu diesem Preis (z.B. Rückfrage, Aufklärung) */
  anmerkung?: string;
  /** Einheitspreis laut Angebot */
  ep?: string;
  preisanteilLohn?: string;
  preisanteilSonstiges?: string;
  /** Positionspreis wie vom Bieter angegeben (für die Rechenprüfung) */
  gbBieter?: string;
  nichtAngeboten?: boolean;
  /** Menge in der Bieterdatei, falls abweichend */
  mengeBieter?: string;
}

/**
 * Bieterpreis erfassen (Preise erfassen je Bieter): Einheitspreis direkt oder als Summe der
 * Preisanteile Lohn + Sonstiges. Ein eingetragener Wert hebt „nicht angeboten“ (N) auf.
 */
export function bieterpreisSetzen(p: AngebotsPreis, feld: 'ep' | 'lohn' | 'sonst', wert: string | undefined): void {
  const n = wert === undefined || wert.trim() === '' ? undefined : normalizeDecimal(wert);
  if (feld === 'ep') { p.ep = n; p.preisanteilLohn = undefined; p.preisanteilSonstiges = undefined; }
  else {
    if (feld === 'lohn') p.preisanteilLohn = n; else p.preisanteilSonstiges = n;
    p.ep = p.preisanteilLohn === undefined && p.preisanteilSonstiges === undefined ? undefined
      : fromScaled(toScaled(p.preisanteilLohn ?? '0', 2) + toScaled(p.preisanteilSonstiges ?? '0', 2), 2);
  }
  if (n !== undefined) p.nichtAngeboten = undefined;
}

/** Nachlass in Prozent (positiv = Nachlass): auf die Summe oder getrennt auf Lohn/Sonstiges */
export interface NachlassAngabe {
  prozent?: string;
  /** Preisanteil 1 (Lohn) */
  pa1?: string;
  /** Preisanteil 2 (Sonstiges) */
  pa2?: string;
}

export interface Angebot {
  id: string;
  bieterId: string;
  eingelangtAm?: string;
  /** Dateiname der eingelesenen Angebotsdatei */
  quelle?: string;
  /** Nachlass in Prozent (positiv = Nachlass, negativ = Aufschlag) */
  nachlassProzent?: string;
  /** Nachlass auf die LV-Summe getrennt nach Preisanteilen (statt nachlassProzent) */
  nachlassPa?: { pa1?: string; pa2?: string };
  /** Nachlässe je Leistungsgruppe (LG-Nummer → Nachlass) */
  lgNachlaesse?: Record<string, NachlassAngabe>;
  /** Angebotssumme netto laut Bieterdatei (Gesamtpreis nach Nachlässen) */
  summeBieter?: string;
  /** Angebot ausgeschieden (z.B. formale Mängel) */
  ausgeschieden?: boolean;
  /** Teilangebot: nur diese Leistungsgruppen angeboten (sonst vollständiges Angebot) */
  teilangebotLgs?: string[];
  anmerkung?: string;
  preise: Record<string, AngebotsPreis>;
}

export interface Vergabe {
  bieter: Bieter[];
  angebote: Angebot[];
  /** Abweichung vom Median, ab der ein Einheitspreis als auffällig gilt (Prozent, Standard 30) */
  spekulationsgrenzeProzent?: string;
  /** Gewählter Bieter für den Vergabevorschlag */
  vorschlagBieterId?: string;
  /** Bestbieterermittlung: Zuschlagskriterien mit Gewichtung */
  zuschlagskriterien?: Zuschlagskriterium[];
  /** Punkte je Bieter und Kriterium (bieterId → kriteriumId → Punkte) */
  bewertungen?: Record<string, Record<string, string>>;
  /** Mengenbasis für Preisspiegel und Wertung */
  mengenbasis?: Mengenbasis;
  vermerk?: Vergabevermerk;
  /** Teilvergabe: Leistungsgruppe → gewählter Bieter ('' = nicht vergeben) */
  teilvergabe?: Record<string, string>;
  /** Vertiefte Angebotsprüfung je Bieter: Aufklärung, Antworten, Beurteilung */
  vertiefte?: Record<string, VertieftePruefung>;
  /** Erforderliche Eingaben beim Erfassen der Bieterpreise */
  eingaben?: ErforderlicheEingaben;
}

/** Angaben für den Vergabevermerk (Dokumentation nach BVergG 2018) */
export interface Vergabevermerk {
  /** z.B. „Offenes Verfahren“, „Nicht offenes Verfahren ohne vorherige Bekanntmachung“, „Direktvergabe“ */
  verfahren?: string;
  /** Begründung der Verfahrenswahl */
  verfahrensbegruendung?: string;
  /** Geschätzter Auftragswert netto */
  geschaetzterWert?: string;
  bekanntmachungAm?: string;
  angebotsfristBis?: string;
  oeffnungAm?: string;
  /** Teilnehmer der Angebotsöffnung */
  oeffnungTeilnehmer?: string;
  zuschlagsprinzip?: 'billigst' | 'bestbieter';
  /** Zuschlagskriterien und Gewichtung (Bestbieterprinzip) */
  kriterien?: string;
  /** Begründung der Zuschlagsentscheidung */
  begruendung?: string;
  zuschlagsentscheidungAm?: string;
  zuschlagAm?: string;
  /** Verfasser, Ort */
  verfasser?: string;
  ort?: string;
}

export const VERFAHRENSARTEN = [
  'Offenes Verfahren',
  'Nicht offenes Verfahren mit vorheriger Bekanntmachung',
  'Nicht offenes Verfahren ohne vorherige Bekanntmachung',
  'Verhandlungsverfahren mit vorheriger Bekanntmachung',
  'Verhandlungsverfahren ohne vorherige Bekanntmachung',
  'Direktvergabe mit vorheriger Bekanntmachung',
  'Direktvergabe',
] as const;

/** LV-Menge (ausgeschrieben) oder Prognosemenge 1–4 (erwartete Ausführung); 'prognose' = Prognose 1 */
export type Mengenbasis = 'lv' | 'prognose' | 'prognose2' | 'prognose3' | 'prognose4';
export const MENGENBASEN: { wert: Mengenbasis; text: string }[] = [
  { wert: 'lv', text: 'LV-Menge' }, { wert: 'prognose', text: 'Prognose 1' }, { wert: 'prognose2', text: 'Prognose 2' },
  { wert: 'prognose3', text: 'Prognose 3' }, { wert: 'prognose4', text: 'Prognose 4' },
];
/** Prognosespalte einer Mengenbasis (undefined bei LV-Menge) */
export const prognoseNrVon = (basis: Mengenbasis | undefined): PrognoseNr | undefined =>
  basis === 'prognose' ? 1 : basis === 'prognose2' ? 2 : basis === 'prognose3' ? 3 : basis === 'prognose4' ? 4 : undefined;
/** Mengenbasis aus einem Abfrageparameter (unbekannte Werte = undefined) */
export const mengenbasisAus = (q: string | undefined): Mengenbasis | undefined =>
  MENGENBASEN.some((m) => m.wert === q) ? q as Mengenbasis : undefined;

export interface Zuschlagskriterium {
  id: string;
  bezeichnung: string;
  /** Gewicht in Prozent (alle Kriterien zusammen 100) */
  gewicht: string;
  /** preis = aus dem Gesamtpreis berechnet, punkte = Bewertung je Bieter */
  art: 'preis' | 'punkte';
  /** Höchstpunkte bei Bewertung (Standard 100) */
  maxPunkte?: string;
  /** Preisformel: linear = Billigstpreis / Angebotspreis; abstand = 1 − (Preis − Billigst) / Billigst (nicht unter 0) */
  formel?: 'linear' | 'abstand';
  beschreibung?: string;
}

/** Menge einer Position je nach Mengenbasis */
export const wertungsMenge = (pos: Position, basis: Mengenbasis | undefined): string | undefined => {
  const nr = prognoseNrVon(basis);
  return (nr ? prognoseVon(pos, nr) : undefined) ?? pos.menge;
};

export const leereVergabe = (): Vergabe => ({ bieter: [], angebote: [] });

/** Schlüssel einer Position: Positionsnummer + Mehrfachverwendungskennzeichen */
export const positionsSchluessel = (nr: string, mfv?: string) => `${nr}${mfv ?? ''}`;

/** Positionen mit Menge (nur diese werden bepreist) */
function bepreisbar(lv: Leistungsverzeichnis) {
  return [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);
}

// ---------------------------------------------------------------------------
// Angebot einlesen und prüfen

export interface Pruefbericht {
  /** Positionen des LV ohne Preis im Angebot */
  ohnePreis: string[];
  /** Als „nicht angeboten“ gekennzeichnet */
  nichtAngeboten: string[];
  /** Positionen in der Bieterdatei, die es im LV nicht gibt */
  unbekannt: string[];
  /** Menge in der Bieterdatei weicht ab */
  mengenAbweichungen: { pos: string; lv: string; bieter: string }[];
  /** Positionspreis des Bieters ≠ Menge × EP */
  rechenfehler: { pos: string; bieter: string; richtig: string }[];
  /** Angebotssumme laut Bieter (falls in der Datei angegeben) */
  summeBieter?: string;
  /** Nachgerechnete Summe (gleiche Rechenregeln wie der Preisspiegel) */
  summeGeprueft?: string;
  /** In der Datei angegebene Nachlässe, lesbar */
  nachlaesse: string[];
  anzahlPreise: number;
}

/** Preise aus einer Angebotsdatei (z.B. Angebots-ONLV), die als LV eingelesen wurde. */
export function angebotAusLv(ausschreibung: Leistungsverzeichnis, datei: Leistungsverzeichnis, bieterId: string, quelle?: string): { angebot: Angebot; bericht: Pruefbericht } {
  const preise: Record<string, AngebotsPreis> = {};
  const bieterPos = new Map<string, Position>();
  // Formate ohne Mehrfachverwendungskennzeichen (GAEB): Position über die Nummer zuordnen, wenn eindeutig
  const nachNr = new Map<string, string[]>();
  for (const k of allePositionen(ausschreibung)) nachNr.set(k.nr, [...(nachNr.get(k.nr) ?? []), positionsSchluessel(k.nr, k.pos.mfv)]);
  for (const k of allePositionen(datei)) {
    let key = positionsSchluessel(k.nr, k.pos.mfv);
    const kandidaten = nachNr.get(k.nr);
    if (!k.pos.mfv && kandidaten?.length === 1 && !kandidaten.includes(key)) key = kandidaten[0]!;
    bieterPos.set(key, k.pos);
  }
  for (const [key, p] of bieterPos) {
    if (p.einheit === undefined) continue;
    const ep = normalizeDecimal(p.einheitspreis);
    preise[key] = {
      ep,
      preisanteilLohn: normalizeDecimal(p.preisanteilLohn),
      preisanteilSonstiges: normalizeDecimal(p.preisanteilSonstiges),
      gbBieter: normalizeDecimal(p.pospreis),
      nichtAngeboten: ep === undefined && p.nichtAngeboten !== undefined && p.nichtAngeboten !== false ? true : undefined,
      mengeBieter: normalizeDecimal(p.menge),
    };
  }
  const angebot: Angebot = { id: newId('ang'), bieterId, quelle, eingelangtAm: new Date().toISOString().slice(0, 10), preise };
  nachlaesseAusDatei(datei, angebot);
  return { angebot, bericht: pruefen(ausschreibung, angebot) };
}

/** Prozentangabe der Datei (negativ = Nachlass) → interne Angabe (positiv = Nachlass) */
function nachlassAus(el: XmlElement | undefined): NachlassAngabe | undefined {
  if (!el) return undefined;
  const neg = (v: string | undefined) => {
    const n = normalizeDecimal(v);
    if (n === undefined || toScaled(n, 3) === 0n) return undefined;
    return fromScaled(-toScaled(n, 3), 3).replace(/\.?0+$/, '');
  };
  const r: NachlassAngabe = { prozent: neg(childText(el, 'summe-prozent')), pa1: neg(childText(el, 'pa1-prozent')), pa2: neg(childText(el, 'pa2-prozent')) };
  return r.prozent || r.pa1 || r.pa2 ? r : undefined;
}

/** Liest Nachlässe (LV- und LG-Ebene) und die Angebotssumme aus einem Angebots-LV. */
function nachlaesseAusDatei(datei: Leistungsverzeichnis, a: Angebot) {
  const nach = datei.kopfbereiche.find((k) => k.name === '__lvnach__');
  const lvSumme = nach && childElements(nach).find((e) => e.name === 'lv-summe');
  const n = nachlassAus(lvSumme && child(lvSumme, 'nachlass'));
  if (n?.prozent) a.nachlassProzent = n.prozent;
  else if (n) a.nachlassPa = { pa1: n.pa1, pa2: n.pa2 };
  const sna = nach && childElements(nach).find((e) => e.name === 'summenormalausfuehrung');
  const gp = sna && normalizeDecimal(childText(sna, 'gesamtpreis'));
  if (gp) a.summeBieter = gp;
  for (const lg of datei.leistungsgruppen) {
    const ls = lg.extraOuter?.find((e) => e.name === 'lg-summe');
    const ln = nachlassAus(ls && child(ls, 'nachlass'));
    if (ln) (a.lgNachlaesse ??= {})[lg.nr] = ln;
  }
}

const nachlassText = (n: NachlassAngabe) =>
  n.prozent ? `${n.prozent.replace('.', ',')} %` : [n.pa1 && `Lohn ${n.pa1.replace('.', ',')} %`, n.pa2 && `Sonstiges ${n.pa2.replace('.', ',')} %`].filter(Boolean).join(', ');

/** Preise aus einer Tabelle (z.B. ausgefüllte Excel-Datei): Positionsnummer → EP */
export function angebotAusTabelle(ausschreibung: Leistungsverzeichnis, zeilen: { nr: string; ep?: string; gb?: string; menge?: string }[], bieterId: string, quelle?: string): { angebot: Angebot; bericht: Pruefbericht } {
  const preise: Record<string, AngebotsPreis> = {};
  for (const z of zeilen) {
    const key = z.nr.replace(/\s+/g, '');
    if (!key) continue;
    preise[key] = { ep: normalizeDecimal(z.ep), gbBieter: normalizeDecimal(z.gb), mengeBieter: normalizeDecimal(z.menge) };
  }
  const angebot: Angebot = { id: newId('ang'), bieterId, quelle, eingelangtAm: new Date().toISOString().slice(0, 10), preise };
  return { angebot, bericht: pruefen(ausschreibung, angebot) };
}

/** Rechenprüfung und Vollständigkeitsprüfung eines Angebots */
export function pruefen(lv: Leistungsverzeichnis, angebot: Angebot): Pruefbericht {
  const r: Pruefbericht = { ohnePreis: [], nichtAngeboten: [], unbekannt: [], mengenAbweichungen: [], rechenfehler: [], anzahlPreise: 0, nachlaesse: [] };
  if (angebot.nachlassProzent) r.nachlaesse.push(`Nachlass auf das LV: ${nachlassText({ prozent: angebot.nachlassProzent })}`);
  if (angebot.nachlassPa) r.nachlaesse.push(`Nachlass auf das LV: ${nachlassText(angebot.nachlassPa)}`);
  for (const [lg, n] of Object.entries(angebot.lgNachlaesse ?? {})) r.nachlaesse.push(`Nachlass LG ${lg}: ${nachlassText(n)}`);
  if (angebot.summeBieter) r.summeBieter = angebot.summeBieter;
  const bekannt = new Set<string>();
  for (const k of bepreisbar(lv)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    bekannt.add(key);
    const p = angebot.preise[key];
    if (p?.nichtAngeboten) { r.nichtAngeboten.push(key); continue; }
    if (!p || p.ep === undefined) { r.ohnePreis.push(key); continue; }
    r.anzahlPreise++;
    if (p.mengeBieter !== undefined && k.pos.menge !== undefined && toScaled(p.mengeBieter, 3) !== toScaled(k.pos.menge, 3)) {
      r.mengenAbweichungen.push({ pos: key, lv: normalizeDecimal(k.pos.menge)!, bieter: p.mengeBieter });
    }
    if (p.gbBieter !== undefined) {
      const richtig = betrag(k.pos.menge, p.ep);
      if (toScaled(richtig, 2) !== toScaled(p.gbBieter, 2)) r.rechenfehler.push({ pos: key, bieter: p.gbBieter, richtig });
    }
  }
  for (const key of Object.keys(angebot.preise)) if (!bekannt.has(key)) r.unbekannt.push(key);
  r.summeGeprueft = angebotsWertung(lv, angebot).netto;
  return r;
}

// ---------------------------------------------------------------------------
// Preisspiegel

export interface PreisspiegelBieter {
  bieterId: string;
  angebotId: string;
  name: string;
  /** Summe der Normalpositionen (Menge × EP, geprüft) */
  summe: string;
  /** Nachlässe als Text, z.B. „3,5 %“ oder „LG 21: Lohn 12 %“ */
  nachlassProzent: string;
  nachlass: string;
  /** Gesamtpreis netto nach Nachlass */
  netto: string;
  /** Rang nach Netto (1 = Billigstbieter); ausgeschiedene/unvollständige ohne Rang */
  rang?: number;
  differenzZumBesten?: string;
  differenzProzent?: string;
  vollstaendig: boolean;
  ausgeschieden: boolean;
  /** Anzahl auffälliger Einheitspreise */
  auffaellig: number;
  /** Teilangebot: angebotene Leistungsgruppen */
  teilangebot?: string[];
}

/** Wertung einer Variante (Wahlpositionen statt der zugehörigen Normalpositionen) je Bieter */
export interface PreisspiegelVariante {
  zz: string;
  variantennummer: string;
  positionen: string[];
  /** Mehr-/Minderkosten gegenüber der Normalausführung je Bieter (vor Nachlass); undefined = nicht vollständig angeboten */
  differenz: (string | undefined)[];
  /** Gesamtpreis netto mit dieser Variante (Nachlass anteilig) */
  netto: (string | undefined)[];
  rang: (number | undefined)[];
}

export interface PreisspiegelZelle {
  ep?: string;
  gb?: string;
  nichtAngeboten?: boolean;
  /** Abweichung vom Median in Prozent */
  abweichung?: string;
  auffaellig?: 'hoch' | 'niedrig' | 'null';
  billigst?: boolean;
}

export interface PreisspiegelZeile {
  schluessel: string;
  lg: string;
  stichwort: string;
  menge?: string;
  einheit?: string;
  positionsart?: string;
  zaehlt: boolean;
  zellen: PreisspiegelZelle[];
  min?: string;
  mittel?: string;
  median?: string;
}

export interface Preisspiegel {
  bieter: PreisspiegelBieter[];
  zeilen: PreisspiegelZeile[];
  /** Summen je LG und Bieter */
  /** Summen je LG und Bieter (vor Nachlass), LG-Nachlässe sowie Lohn/Sonstiges-Anteile */
  lgSummen: { nr: string; ueberschrift: string; summen: string[]; nachlaesse: string[]; lohn: string[]; sonstiges: string[]; vollstaendig: boolean[]; rang: (number | undefined)[] }[];
  varianten: PreisspiegelVariante[];
  grenzeProzent: string;
  mengenbasis: Mengenbasis;
  /** Vergleichsangebot für Differenzen (Vergabevorschlag, sonst Billigstbieter); Index in `bieter` */
  referenz?: number;
}

const median = (xs: bigint[]): bigint | undefined => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2n;
};

/** Prozent-Abweichung a gegenüber b, 1 Nachkommastelle */
const prozent = (a: bigint, b: bigint): string => (b === 0n ? '0.0' : fromScaled(((a - b) * 1000n * 2n + b) / (b * 2n), 1));

export function preisspiegel(lv: Leistungsverzeichnis, optionen: { mengenbasis?: Mengenbasis } = {}): Preisspiegel {
  const v = lv.vergabe ?? leereVergabe();
  const basis = optionen.mengenbasis ?? v.mengenbasis;
  const mg = (pos: Position) => wertungsMenge(pos, basis);
  const grenze = toScaled(v.spekulationsgrenzeProzent ?? '30', 2);
  const angebote = v.angebote.filter((a) => v.bieter.some((b) => b.id === a.bieterId));
  const name = (a: Angebot) => v.bieter.find((b) => b.id === a.bieterId)?.name ?? '?';
  const positionen = bepreisbar(lv);

  const summen = angebote.map(() => 0n);
  const wertungen = angebote.map((a) => angebotsWertung(lv, a, basis));
  const vollstaendig = angebote.map(() => true);
  const auffaellig = angebote.map(() => 0);
  const lgSummenMap = new Map<string, { nr: string; ueberschrift: string; summen: bigint[]; voll: boolean[] }>();
  const imAngebot = (a: Angebot, lg: string) => !a.teilangebotLgs?.length || a.teilangebotLgs.includes(lg);
  // Variantengruppen: Normalpositionen je ZZ, Wahlpositionen je ZZ|Variante (Beträge je Bieter)
  const normalGruppe = new Map<string, { gb: (bigint | undefined)[] }>();
  const wahlGruppe = new Map<string, { positionen: string[]; gb: (bigint | undefined)[] }>();

  const zeilen: PreisspiegelZeile[] = positionen.map((k) => {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const zaehlt = zaehltZurSumme(k.pos);
    const lgS = lgSummenMap.get(k.lg.id) ?? { nr: k.lg.nr, ueberschrift: k.lg.ueberschrift ?? '', summen: angebote.map(() => 0n), voll: angebote.map((a) => imAngebot(a, k.lg.nr)) };
    lgSummenMap.set(k.lg.id, lgS);
    const eps: (bigint | undefined)[] = angebote.map((a) => {
      const p = a.preise[key];
      return p?.ep !== undefined && !p.nichtAngeboten ? toScaled(p.ep, 2) : undefined;
    });
    const gueltig = eps.filter((x, i): x is bigint => x !== undefined && !angebote[i]!.ausgeschieden);
    const med = median(gueltig);
    const min = gueltig.length ? gueltig.reduce((a, b) => (b < a ? b : a)) : undefined;
    const zellen: PreisspiegelZelle[] = angebote.map((a, i) => {
      const p = a.preise[key];
      const ep = eps[i];
      if (ep === undefined) {
        // Fehlender Preis = unvollständig; „nicht angeboten“ ist eine Erklärung des Bieters und wird nur angezeigt
        if (zaehlt && !p?.nichtAngeboten && imAngebot(a, k.lg.nr)) vollstaendig[i] = false;
        if (zaehlt && !p?.nichtAngeboten) lgS.voll[i] = false;
        return { nichtAngeboten: p?.nichtAngeboten };
      }
      const gb = betrag(mg(k.pos), fromScaled(ep, 2));
      if (zaehlt) {
        summen[i]! += toScaled(gb, 2);
        lgS.summen[i]! += toScaled(gb, 2);
      }
      const z: PreisspiegelZelle = { ep: fromScaled(ep, 2), gb, billigst: !a.ausgeschieden && ep === min && gueltig.length > 1 };
      if (med !== undefined && med > 0n && gueltig.length >= 2) {
        const abw = toScaled(prozent(ep, med), 2);
        z.abweichung = prozent(ep, med);
        if (abw > grenze) z.auffaellig = 'hoch';
        else if (abw < -grenze) z.auffaellig = 'niedrig';
      }
      if (ep === 0n) z.auffaellig = 'null';
      if (z.auffaellig && !a.ausgeschieden) auffaellig[i]!++;
      return z;
    });
    const gbJe = angebote.map((_, i) => (eps[i] !== undefined ? toScaled(betrag(mg(k.pos), fromScaled(eps[i]!, 2)), 2) : undefined));
    const addiere = (ziel: (bigint | undefined)[]) => gbJe.forEach((g, i) => { ziel[i] = g === undefined || ziel[i] === undefined ? undefined : ziel[i]! + g; });
    if (k.pos.zz && zaehlt) {
      const g = normalGruppe.get(k.pos.zz) ?? { gb: angebote.map(() => 0n) };
      addiere(g.gb); normalGruppe.set(k.pos.zz, g);
    } else if (k.pos.zz && k.pos.positionsart === 'wahlposition') {
      const id = `${k.pos.zz}|${k.pos.variantennummer ?? ''}`;
      const g = wahlGruppe.get(id) ?? { positionen: [], gb: angebote.map(() => 0n) };
      g.positionen.push(key); addiere(g.gb); wahlGruppe.set(id, g);
    }
    const mittel = gueltig.length ? gueltig.reduce((a, b) => a + b, 0n) / BigInt(gueltig.length) : undefined;
    return {
      schluessel: key, lg: k.lg.nr,
      stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '),
      menge: mg(k.pos), einheit: k.pos.einheit, positionsart: k.pos.positionsart, zaehlt, zellen,
      min: min !== undefined ? fromScaled(min, 2) : undefined,
      mittel: mittel !== undefined ? fromScaled(mittel, 2) : undefined,
      median: med !== undefined ? fromScaled(med, 2) : undefined,
    };
  });

  const bieter: PreisspiegelBieter[] = angebote.map((a, i) => {
    const w = wertungen[i]!;
    return {
      bieterId: a.bieterId, angebotId: a.id, name: name(a),
      summe: w.summe, nachlassProzent: w.nachlassText, nachlass: w.nachlass, netto: w.netto,
      vollstaendig: vollstaendig[i]!, ausgeschieden: !!a.ausgeschieden, auffaellig: auffaellig[i]!,
      ...(a.teilangebotLgs?.length ? { teilangebot: [...a.teilangebotLgs] } : {}),
    };
  });
  const rangFolge = (werte: (bigint | undefined)[]) => {
    const idx = werte.map((w, i) => ({ w, i })).filter((x): x is { w: bigint; i: number } => x.w !== undefined).sort((a, b) => (a.w < b.w ? -1 : a.w > b.w ? 1 : 0));
    const r: (number | undefined)[] = werte.map(() => undefined);
    idx.forEach((x, n) => { r[x.i] = n + 1; });
    return r;
  };
  const wertbar = bieter.filter((b) => !b.ausgeschieden && b.vollstaendig && !b.teilangebot).sort((a, b) => Number(toScaled(a.netto, 2) - toScaled(b.netto, 2)));
  const bester = wertbar[0];
  wertbar.forEach((b, i) => {
    b.rang = i + 1;
    if (bester) {
      const d = toScaled(b.netto, 2) - toScaled(bester.netto, 2);
      b.differenzZumBesten = fromScaled(d, 2);
      b.differenzProzent = prozent(toScaled(b.netto, 2), toScaled(bester.netto, 2));
    }
  });

  return {
    bieter,
    zeilen,
    lgSummen: [...lgSummenMap.values()].map((l) => ({
      nr: l.nr, ueberschrift: l.ueberschrift,
      summen: l.summen.map((x) => fromScaled(x, 2)),
      nachlaesse: angebote.map((_, i) => wertungen[i]!.lg[l.nr]?.nachlass ?? '0.00'),
      lohn: angebote.map((_, i) => wertungen[i]!.lg[l.nr]?.lohn ?? '0.00'),
      sonstiges: angebote.map((_, i) => wertungen[i]!.lg[l.nr]?.sonstiges ?? '0.00'),
      vollstaendig: l.voll,
      rang: rangFolge(angebote.map((a, i) => (l.voll[i] && !a.ausgeschieden && imAngebot(a, l.nr) ? l.summen[i]! + toScaled(wertungen[i]!.lg[l.nr]?.nachlass ?? '0', 2) : undefined))),
    })),
    varianten: [...wahlGruppe.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, w]) => {
      const [zz, variantennummer] = id.split('|') as [string, string];
      const n = normalGruppe.get(zz)?.gb ?? angebote.map(() => 0n);
      const diff = angebote.map((a, i) => (w.gb[i] === undefined || n[i] === undefined || a.ausgeschieden || !vollstaendig[i] || bieter[i]!.teilangebot ? undefined : w.gb[i]! - n[i]!));
      const netto = diff.map((d, i) => {
        if (d === undefined) return undefined;
        const s = toScaled(wertungen[i]!.summe, 2), nt = toScaled(wertungen[i]!.netto, 2);
        const anteil = s === 0n ? d : divRound(d * nt, s);
        return nt + anteil;
      });
      return {
        zz, variantennummer, positionen: w.positionen,
        differenz: diff.map((d) => (d === undefined ? undefined : fromScaled(d, 2))),
        netto: netto.map((x) => (x === undefined ? undefined : fromScaled(x, 2))),
        rang: rangFolge(netto),
      };
    }),
    grenzeProzent: fromScaled(grenze, 2),
    mengenbasis: basis ?? 'lv',
    referenz: (() => {
      const id = v.vorschlagBieterId ?? bester?.bieterId;
      const i = bieter.findIndex((b) => b.bieterId === id);
      return i >= 0 ? i : undefined;
    })(),
  };
}

// ---------------------------------------------------------------------------
// Auftrags-LV

/** Leistungsgruppen mit bepreisbaren Positionen (reine Text-LGs, z.B. „00 Allgemeine Bestimmungen“, zählen nicht) */
export const vergebbareLgs = (lv: Leistungsverzeichnis): string[] => [...new Set(bepreisbar(lv).map((k) => k.lg.nr))];

/**
 * Beschränkt ein LV auf Leistungsgruppen: Gliederung, Obergruppen und BIM-Regeln. Leistungsgruppen ohne
 * bepreisbare Positionen (Vorbemerkungen, Allgemeine Bestimmungen) bleiben für alle Teile erhalten.
 */
export function aufLgsBeschraenken(lv: Leistungsverzeichnis, lgs: string[]): void {
  const bepreist = new Set(vergebbareLgs(lv));
  const unbekannt = lgs.filter((nr) => !bepreist.has(nr));
  if (!lgs.length) throw new Error('Bitte mindestens eine Leistungsgruppe wählen.');
  if (unbekannt.length) throw new Error(`Leistungsgruppe ${unbekannt.join(', ')} gibt es in diesem LV nicht.`);
  lv.leistungsgruppen = lv.leistungsgruppen.filter((l) => !bepreist.has(l.nr) || lgs.includes(l.nr));
  if (lv.gruppierung) {
    const og = lv.gruppierung.obergruppen.map((o) => ({ ...o, lgs: o.lgs.filter((nr) => lgs.includes(nr)) })).filter((o) => o.lgs.length);
    lv.gruppierung = { obergruppen: og, hauptgruppen: lv.gruppierung.hauptgruppen.filter((h) => og.some((o) => o.hg === h.nr)) };
  }
  if (lv.bim) {
    const keys = new Set([...allePositionen(lv)].map((k) => positionsSchluessel(k.nr, k.pos.mfv)));
    lv.bim.regeln = lv.bim.regeln.filter((r) => keys.has(r.position));
  }
}

/** Nachlass bzw. Aufschlag des Angebots als Prozentsatz für die Abrechnung (6 Nachkommastellen) */
function alsZuschlag(bezeichnung: string, summe: string, nachlass: bigint, n: NachlassAngabe, lgs?: string[]): ZuschlagNachlass | undefined {
  const s = toScaled(summe, 2);
  if (nachlass === 0n || s === 0n) return undefined;
  const b = nachlass < 0n ? -nachlass : nachlass;
  const direkt = n.prozent?.replace(/^-/, '');
  const prozent = direkt ?? fromScaled(divRound(b * 100_000_000n, s), 6).replace(/\.?0+$/, '');
  return {
    id: newId('zn'), bezeichnung: direkt ? bezeichnung : `${bezeichnung} (${nachlassText(n)})`,
    art: nachlass < 0n ? 'nachlass' : 'aufschlag', prozent, ...(lgs ? { lgs } : {}), imAuftrag: true,
  };
}

/**
 * Auftrags-LV aus dem Ausschreibungs-LV: Kopie mit den Preisen und Nachlässen des gewählten Bieters
 * (Angebots-LV des Auftragnehmers) als Grundlage für Auftrag und Abrechnung.
 * Ohne Bieter (z.B. Direktvergabe) bleiben die Einheitspreise des Ausschreibungs-LV erhalten.
 *
 * Mit `lgs` umfasst der Auftrag nur diese Leistungsgruppen (Teilvergabe). Nachlässe je Leistungsgruppe und
 * nach Preisanteilen werden als Nachlass in die Abrechnung übernommen und zählen zur Auftragssumme.
 */
export function auftragsLv(lv: Leistungsverzeichnis, bieterId?: string, o: { lgs?: string[] } = {}): Leistungsverzeichnis {
  const v = lv.vergabe;
  const b = bieterId ? v?.bieter.find((x) => x.id === bieterId) : undefined;
  const a = bieterId ? v?.angebote.find((x) => x.bieterId === bieterId) : undefined;
  if (bieterId && (!b || !a)) throw new Error('Für diesen Bieter liegt kein Angebot vor.');
  const neu = structuredClone(lv);
  neu.id = newId('lv');
  neu.art = 'angebots-lv';
  neu.ausschreibungId = lv.id;
  delete neu.vergabe;
  neu.quelle = { ...(neu.quelle ?? { format: 'NEU' }), dateiname: undefined };
  delete neu.vergabeeinheiten;
  delete neu.vergabeeinheit;
  delete neu.preisspeicher;
  delete neu.auftragLgs;
  if (b) neu.auftragBieterId = b.id; else delete neu.auftragBieterId;
  const alle = vergebbareLgs(lv);
  const lgs = o.lgs ?? a?.teilangebotLgs?.filter((nr) => alle.includes(nr));
  if (lgs && a?.teilangebotLgs?.length) {
    const fehlt = lgs.filter((nr) => !a.teilangebotLgs!.includes(nr));
    if (fehlt.length) throw new Error(`${b!.name} hat Leistungsgruppe ${fehlt.join(', ')} nicht angeboten.`);
  }
  if (lgs && (lgs.length === 0 || alle.some((nr) => !lgs.includes(nr)))) {
    aufLgsBeschraenken(neu, lgs);
    neu.auftragLgs = alle.filter((nr) => lgs.includes(nr));
  }
  const zusatz = ` – Auftrag${b ? ` ${b.name}` : ''}${neu.auftragLgs ? ` LG ${neu.auftragLgs.join(', ')}` : ''}`;
  neu.kenndaten.lvBezeichnung = `${(lv.kenndaten.lvBezeichnung ?? '').slice(0, Math.max(0, 60 - zusatz.length))}${zusatz}`.trim().slice(0, 60);
  if (!b || !a) return neu;
  neu.preisstand = b.angebotsdatum ?? a.eingelangtAm;
  neu.kenndaten.bieter = beteiligterSchreiben(undefined, 'bieter_auftragnehmer', {
    art: 'firma', name: b.name, strasse: b.strasse, plz: b.plz, ort: b.ort, land: b.ort ? 'AUT' : undefined,
    telefon: b.telefon, email: b.email, nachname: b.kontaktperson,
  });
  for (const k of allePositionen(neu)) {
    if (k.pos.einheit === undefined) continue;
    const p = a.preise[positionsSchluessel(k.nr, k.pos.mfv)];
    k.pos.einheitspreis = p?.nichtAngeboten ? undefined : p?.ep;
    k.pos.preisanteilLohn = p?.preisanteilLohn;
    k.pos.preisanteilSonstiges = p?.preisanteilSonstiges;
    k.pos.nichtAngeboten = p?.nichtAngeboten || undefined;
    k.pos.pospreis = undefined;
  }
  if (a.nachlassProzent && a.nachlassProzent !== '0') neu.nachlassProzent = a.nachlassProzent;
  // Nachlässe je LG und nach Preisanteilen: als Prozentsätze in die Abrechnung
  const w = angebotsWertung({ ...neu, vergabe: lv.vergabe }, a);
  const zuschlaege: ZuschlagNachlass[] = [];
  let nachlassLg = 0n;
  for (const [nr, x] of Object.entries(w.lg)) {
    const n = a.lgNachlaesse?.[nr];
    const nl = toScaled(x.nachlass, 2);
    nachlassLg += nl;
    const z = n && alsZuschlag(`${nl > 0n ? 'Aufschlag' : 'Nachlass'} LG ${nr} laut Angebot`, x.summe, nl, n, [nr]);
    if (z) zuschlaege.push(z);
  }
  if (!neu.nachlassProzent && a.nachlassPa) {
    const z = alsZuschlag('Nachlass laut Angebot', w.summe, toScaled(w.nachlass, 2) - nachlassLg, a.nachlassPa);
    if (z) zuschlaege.push(z);
  }
  if (zuschlaege.length) neu.abrechnung = { ...(neu.abrechnung ?? { rechnungen: [], regie: [], nachtraege: [] }), zuschlaege: [...(neu.abrechnung?.zuschlaege ?? []), ...zuschlaege] };
  return neu;
}

/** Summe eines Angebots ohne Preisspiegel (z.B. für Listen) */
export function angebotssumme(lv: Leistungsverzeichnis, a: Angebot): string {
  let s = 0n;
  for (const k of bepreisbar(lv)) {
    if (!zaehltZurSumme(k.pos)) continue;
    const p = a.preise[positionsSchluessel(k.nr, k.pos.mfv)];
    if (p?.ep !== undefined && !p.nichtAngeboten) s += toScaled(positionsbetrag({ ...k.pos, einheitspreis: p.ep }) ?? '0', 2);
  }
  return fromScaled(s, 2);
}

// ---------------------------------------------------------------------------
// Wertung eines Angebots (Summen, Nachlässe nach LG und Preisanteilen)

export interface AngebotsWertung {
  summe: string;
  nachlass: string;
  netto: string;
  nachlassText: string;
  lg: Record<string, { summe: string; lohn: string; sonstiges: string; nachlass: string }>;
}

/** Nachlass in Cent auf Lohn/Sonstiges/Summe; Prozent positiv = Nachlass */
function nachlassBetrag(summe: bigint, lohn: bigint, sonst: bigint, n: NachlassAngabe | undefined): bigint {
  if (!n) return 0n;
  const p = (b: bigint, pr?: string) => {
    if (!pr) return 0n;
    const x = b * toScaled(pr, 3);
    const r = (x < 0n ? -x : x) * 2n + 100_000n;
    const q = r / 200_000n;
    return x < 0n ? -q : q;
  };
  if (n.prozent) return -p(summe, n.prozent);
  // Ohne Preisanteile wird der gesamte Preis als „Sonstiges“ behandelt
  return -(p(lohn, n.pa1) + p(sonst, n.pa2));
}

export function angebotsWertung(lv: Leistungsverzeichnis, a: Angebot, basis?: Mengenbasis): AngebotsWertung {
  const lg: Record<string, { s: bigint; l: bigint; so: bigint }> = {};
  for (const k of bepreisbar(lv)) {
    if (!zaehltZurSumme(k.pos)) continue;
    const p = a.preise[positionsSchluessel(k.nr, k.pos.mfv)];
    if (!p || p.ep === undefined || p.nichtAngeboten) continue;
    const e = (lg[k.lg.nr] ??= { s: 0n, l: 0n, so: 0n });
    const m = wertungsMenge(k.pos, basis);
    const gb = toScaled(betrag(m, p.ep), 2);
    e.s += gb;
    if (p.preisanteilLohn !== undefined && p.preisanteilSonstiges !== undefined) {
      const l = toScaled(betrag(m, p.preisanteilLohn), 2);
      e.l += l;
      e.so += gb - l;
    } else e.so += gb;
  }
  let summe = 0n, lohn = 0n, sonst = 0n, nlLg = 0n;
  const texte: string[] = [];
  const lgOut: AngebotsWertung['lg'] = {};
  for (const [nr, e] of Object.entries(lg)) {
    const n = a.lgNachlaesse?.[nr];
    const nl = nachlassBetrag(e.s, e.l, e.so, n);
    if (n) texte.push(`LG ${nr}: ${nachlassText(n)}`);
    // Nachlass anteilig auf Lohn/Sonstiges verteilen (für einen folgenden LV-Nachlass nach Preisanteilen)
    const nlL = n && !n.prozent ? -((e.l * toScaled(n.pa1 ?? '0', 3) * 2n + 100_000n) / 200_000n) : e.s ? (nl * e.l) / e.s : 0n;
    summe += e.s; lohn += e.l + nlL; sonst += e.so + (nl - nlL); nlLg += nl;
    lgOut[nr] = { summe: fromScaled(e.s, 2), lohn: fromScaled(e.l, 2), sonstiges: fromScaled(e.so, 2), nachlass: fromScaled(nl, 2) };
  }
  const nachLg = summe + nlLg;
  const lvN: NachlassAngabe | undefined = a.nachlassProzent && toScaled(a.nachlassProzent, 3) !== 0n ? { prozent: a.nachlassProzent } : a.nachlassPa;
  const nlLv = nachlassBetrag(nachLg, lohn, sonst, lvN);
  if (lvN) texte.unshift(nachlassText(lvN));
  const nl = nlLg + nlLv;
  return { summe: fromScaled(summe, 2), nachlass: fromScaled(nl, 2), netto: fromScaled(summe + nl, 2), nachlassText: texte.join('; ') || '0', lg: lgOut };
}

/** LG-Nachlässe aus Text, z.B. „01: 3; 03: -1,5“ (negativ = Aufschlag); leer = keine */
export function lgNachlaesseLesen(text: string): Record<string, NachlassAngabe> | undefined {
  const out: Record<string, NachlassAngabe> = {};
  for (const teil of text.split(/[;\n]+/)) {
    const m = /^\s*(\d+)\s*[:=]\s*(-?[\d.,]+)\s*%?\s*$/.exec(teil);
    if (!m) continue;
    const p = normalizeDecimal(m[2]!.replace(',', '.'));
    if (p && toScaled(p, 4) !== 0n) out[m[1]!.padStart(2, '0')] = { prozent: p };
  }
  return Object.keys(out).length ? out : undefined;
}

export function lgNachlaesseText(n: Record<string, NachlassAngabe> | undefined): string {
  return Object.entries(n ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([lg, x]) => `${lg}: ${(x.prozent ?? [x.pa1 && `L ${x.pa1}`, x.pa2 && `S ${x.pa2}`].filter(Boolean).join(' ')).replace('.', ',')}`).join('; ');
}

export interface AnmerkungsZeile {
  bieter: string;
  /** leer = Anmerkung zum ganzen Angebot */
  schluessel?: string;
  stichwort?: string;
  ep?: string;
  anmerkung: string;
}

/** Alle Anmerkungen zu den Angeboten und zu einzelnen Preisen (für Aufklärungsgespräche) */
export function vergabeAnmerkungen(lv: Leistungsverzeichnis): AnmerkungsZeile[] {
  const v = lv.vergabe;
  if (!v) return [];
  const pos = new Map([...allePositionen(lv)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos]));
  const out: AnmerkungsZeile[] = [];
  for (const b of v.bieter) {
    const a = v.angebote.find((x) => x.bieterId === b.id);
    if (!a) continue;
    if (a.anmerkung) out.push({ bieter: b.name, anmerkung: a.anmerkung });
    for (const [key, p] of Object.entries(a.preise).sort(([x], [y]) => x.localeCompare(y))) {
      if (!p.anmerkung) continue;
      const q = pos.get(key);
      out.push({ bieter: b.name, schluessel: key, stichwort: q?.stichwort ?? q?.stichwortKurz, ep: p.ep, anmerkung: p.anmerkung });
    }
  }
  return out;
}
