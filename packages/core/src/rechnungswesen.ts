/**
 * Ergänzungen der Rechnungslegung: Aufschläge/Nachlässe mit Mehr- und Mindergrenzen, Preisgleitung
 * (veränderliche Preise nach Indexreihen), Haftbriefe (Bankgarantien) und Rechnungsangaben für
 * Deckblatt und E-Rechnung.
 *
 * Preisgleitung (Grundgedanke der ÖNORM B 2111): Die Leistung einer Abrechnungsperiode wird mit der
 * Indexänderung zwischen Basismonat (Angebotspreisbasis) und Leistungsmonat umgerechnet. Ein fester,
 * nicht veränderlicher Anteil bleibt unberücksichtigt; liegt die Änderung nicht über dem Schwellenwert,
 * entfällt die Umrechnung für diese Periode. Indexwerte (z.B. Baukostenindex) werden eingegeben.
 */
import type { Leistungsverzeichnis } from './model.js';
import type { Indexwerte, Preisperiode } from './preisperioden.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';

export interface ZuschlagNachlass {
  id: string;
  bezeichnung: string;
  art: 'nachlass' | 'aufschlag';
  prozent: string;
  /** Nur diese Leistungsgruppen (leer = alle Positionen) */
  lgs?: string[];
  /** Mehrgrenze: Bemessung höchstens bis Auftragssumme + x % (darüber kein Nachlass/Aufschlag) */
  grenzeMehrProzent?: string;
  /** Mindergrenze: unterschreitet die Schlussrechnung die Auftragssumme um mehr als x %, entfällt er */
  grenzeMinderProzent?: string;
  /** Bestandteil des Angebots (z.B. Nachlass je LG): zählt schon zur Auftragssumme */
  imAuftrag?: boolean;
}

export interface Indexreihe {
  id: string;
  bezeichnung: string;
  /** Monat (JJJJ-MM) → Indexwert */
  werte: Record<string, string>;
  /** Nicht veränderlicher Anteil in % (z.B. 10) */
  festerAnteilProzent?: string;
}

export interface Preisgleitung {
  aktiv: boolean;
  /** Basismonat der Angebotspreise (JJJJ-MM) */
  basisMonat?: string;
  /** Schwellenwert in % (Änderung muss darüber liegen) */
  schwelleProzent?: string;
  indizes: Indexreihe[];
  /** Zuordnung Leistungsgruppe → Indexreihe */
  zuordnung?: Record<string, string>;
  /** Indexreihe für Leistungsgruppen ohne eigene Zuordnung */
  standardIndex?: string;
  /** Preisperioden nach Beginn-LZ mit Indexwerten je Indexgruppe und Anteil (ersetzt die Umrechnung nach Indexreihen) */
  perioden?: Preisperiode[];
  /** Nummer der ersten Preisperiode: 0 = PP 0 ist die Urpreisbasis, 1 = Basiswerte getrennt (urwerte) */
  erstePreisperiode?: 0 | 1;
  /** Basiswerte je Indexgruppe bei erster Preisperiode 1 */
  urwerte?: Record<string, Indexwerte>;
  /** Indexgruppe für Positionen ohne eigene */
  standardIndexgruppe?: string;
}

export type HaftbriefArt = 'deckungsruecklass' | 'haftruecklass' | 'vorauszahlung' | 'erfuellung' | 'sonstig';

export interface Haftbrief {
  id: string;
  art: HaftbriefArt;
  /** Ausstellende Bank bzw. Versicherung */
  bank: string;
  nummer?: string;
  betrag: string;
  ausgestellt?: string;
  gueltigBis?: string;
  /** Zurückgegeben am */
  zurueckgegeben?: string;
  anmerkung?: string;
}

export const HAFTBRIEF_ARTEN: Record<HaftbriefArt, string> = {
  deckungsruecklass: 'Deckungsrücklass',
  haftruecklass: 'Haftrücklass',
  vorauszahlung: 'Vorauszahlung',
  erfuellung: 'Erfüllungsgarantie',
  sonstig: 'Sonstige',
};

export interface Rechnungsangaben {
  uidAuftragnehmer?: string;
  uidAuftraggeber?: string;
  /** Auftrags- bzw. Bestellnummer des Auftraggebers (bei öffentlichen Auftraggebern Pflicht für die E-Rechnung) */
  auftragsreferenz?: string;
  auftragsdatum?: string;
  iban?: string;
  bic?: string;
  kontoinhaber?: string;
  bank?: string;
  zahlungszielTage?: number;
  skontoProzent?: string;
  skontoTage?: number;
  /** Frei belegbare Infofelder für die FIBU-Sammeldatei (z.B. Buchungssymbol, Fibumandant, Kostenstelle) */
  infofelder?: { bezeichnung: string; wert: string }[];
}

export const monatVon = (datum?: string) => (datum && /^\d{4}-\d{2}/.test(datum) ? datum.slice(0, 7) : undefined);

/** Indexfaktor für einen Monat: Änderung gegenüber dem Basismonat, ohne festen Anteil, Schwellenwert berücksichtigt (in Hundertstel-Prozent) */
export function indexAenderung(pg: Preisgleitung, idx: Indexreihe, monat: string | undefined): { aenderungProzent?: string; wirksamProzent?: string; fehler?: string } {
  if (!pg.basisMonat) return { fehler: 'Basismonat fehlt' };
  if (!monat) return { fehler: 'Leistungsmonat fehlt' };
  const basis = idx.werte[pg.basisMonat];
  const wert = idx.werte[monat];
  if (!basis) return { fehler: `${idx.bezeichnung}: kein Wert für den Basismonat ${pg.basisMonat}` };
  if (!wert) return { fehler: `${idx.bezeichnung}: kein Wert für ${monat}` };
  const b = toScaled(basis, 4);
  if (b === 0n) return { fehler: `${idx.bezeichnung}: Basiswert 0` };
  // Änderung in % mit 4 Nachkommastellen
  const aend = divRound((toScaled(wert, 4) - b) * 1_000_000n, b);
  const schwelle = toScaled(pg.schwelleProzent ?? '0', 4);
  const betragAend = aend < 0n ? -aend : aend;
  const veraenderlich = 1_000_000n - toScaled(idx.festerAnteilProzent ?? '0', 4);
  const wirksam = betragAend > schwelle ? divRound(aend * veraenderlich, 1_000_000n) : 0n;
  return { aenderungProzent: fromScaled(aend, 4), wirksamProzent: fromScaled(wirksam, 4) };
}

export function indexFuerLg(pg: Preisgleitung, lg: string): Indexreihe | undefined {
  const id = pg.zuordnung?.[lg] ?? pg.standardIndex;
  return id ? pg.indizes.find((i) => i.id === id) : undefined;
}

/** Werte „2024-01;123,4“ bzw. „01.2024 123,4“ zeilenweise einlesen */
export function indexwerteEinlesen(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const zeile of text.split(/\r?\n/)) {
    const m = /^\s*(?:(\d{4})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{4}))\s*[;,\t ]\s*([\d.,]+)\s*$/.exec(zeile);
    if (!m) continue;
    const jahr = m[1] ?? m[4]!;
    const monat = (m[2] ?? m[3]!).padStart(2, '0');
    let w = m[5]!;
    if (w.includes(',')) w = w.replace(/\./g, '').replace(',', '.');
    out[`${jahr}-${monat}`] = w;
  }
  return out;
}

export type HaftbriefStatus = 'aktiv' | 'laeuftAb' | 'abgelaufen' | 'zurueckgegeben';

export function haftbriefStatus(h: Haftbrief, stichtag = new Date().toISOString().slice(0, 10), vorwarnTage = 30): { status: HaftbriefStatus; tage?: number } {
  if (h.zurueckgegeben) return { status: 'zurueckgegeben' };
  if (!h.gueltigBis) return { status: 'aktiv' };
  const tage = Math.round((Date.parse(h.gueltigBis) - Date.parse(stichtag)) / 86_400_000);
  if (tage < 0) return { status: 'abgelaufen', tage };
  return { status: tage <= vorwarnTage ? 'laeuftAb' : 'aktiv', tage };
}

/** Haftbriefe, die bald ablaufen oder abgelaufen, aber nicht zurückgegeben sind */
export function haftbriefWarnungen(lv: Leistungsverzeichnis, stichtag?: string): { haftbrief: Haftbrief; status: HaftbriefStatus; tage?: number }[] {
  return (lv.abrechnung?.haftbriefe ?? [])
    .map((h) => ({ haftbrief: h, ...haftbriefStatus(h, stichtag) }))
    .filter((x) => x.status === 'laeuftAb' || x.status === 'abgelaufen');
}

const plusTage = (datum: string, tage: number) => new Date(Date.parse(datum) + tage * 86_400_000).toISOString().slice(0, 10);

/** Fälligkeit und Skontofrist ab Rechnungseingang (sonst Rechnungsdatum) */
export function rechnungsFristen(angaben: Rechnungsangaben | undefined, r: { datum?: string; eingangAm?: string }): { faelligAm?: string; skontoBis?: string } {
  const ab = r.eingangAm ?? r.datum;
  if (!ab) return {};
  return {
    faelligAm: angaben?.zahlungszielTage !== undefined ? plusTage(ab, angaben.zahlungszielTage) : undefined,
    skontoBis: angaben?.skontoProzent && angaben.skontoTage !== undefined ? plusTage(ab, angaben.skontoTage) : undefined,
  };
}
