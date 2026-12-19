/**
 * Rechnungsverwaltung (Bearbeiten → Abrechnung → Rechnungsverwaltung) wie im Original:
 * - bis zu 100 Zusatzzeilen vor der Umsatzsteuer (K = B: Betrag, K = %: Prozent der laufenden Summe
 *   einschließlich aller vorhergehenden Zeilen),
 * - Skonto- und Zahlungsangaben, Rundung des Zahlungsbetrags, zusätzlicher Text,
 * - die Listen „Gestellte Rechnungen“ (automatisch beim Druck mit Rechnungsnummer, der letzte Ausdruck gilt)
 *   und „Erhaltene Zahlungen“ als mögliche Quelle für „abzüglich“ im Druckdialog.
 */
import { newId, type Leistungsverzeichnis } from './model.js';
import { abrechnungsstand } from './abrechnung.js';
import { fromScaled, toScaled } from './util/decimal.js';

export const MAX_ZUSATZZEILEN = 100;

export interface Zusatzzeile {
  /** Bezeichnung, z.B. „Nachlass lt. Vereinbarung“ */
  text?: string;
  /** Wert; negativ = Abzug */
  wert: string;
  /** B = Betrag, % = Prozentsatz */
  k: 'B' | '%';
}

export interface GestellteRechnung {
  id: string;
  /** Rechnungsnummer (Suchmerkmal beim Ausdruck) */
  nr: string;
  art?: string;
  datum?: string;
  netto?: string;
  brutto: string;
  /** Zugehörige Rechnung im Abrechnungs-LV (laufende Nummer) */
  rechnungNr?: number;
  /** automatisch durch einen Ausdruck mit Nummer angelegt bzw. aktualisiert */
  automatisch?: boolean;
}

export interface ErhalteneZahlung {
  id: string;
  datum?: string;
  /** Betrag brutto */
  betrag: string;
  text?: string;
}

export type ZahlungsRundung = 'keine' | '0.05' | '0.10' | '1.00';

export interface Rechnungsverwaltung {
  zusatzzeilen?: Zusatzzeile[];
  skontoTage?: number;
  skontoBetrag?: string;
  skontoProzent?: string;
  zahlungsdatum?: string;
  rundung?: ZahlungsRundung;
  zusatzText?: string;
  gestellt: GestellteRechnung[];
  zahlungen: ErhalteneZahlung[];
}

export const leereRechnungsverwaltung = (): Rechnungsverwaltung => ({ gestellt: [], zahlungen: [] });

const sc = (v?: string, d = 2) => toScaled(v?.trim() ? v.trim().replace(',', '.') : '0', d);
/** a × p / 100 kaufmännisch auf Cent (p mit 3 Nachkommastellen) */
const prozentVon = (a: bigint, p: bigint) => {
  const z = a * p;
  const n = z < 0n ? -z : z;
  const r = n / 100000n + ((n % 100000n) * 2n >= 100000n ? 1n : 0n);
  return z < 0n ? -r : r;
};

export interface ZusatzzeilenErgebnis {
  zeilen: { text: string; k: 'B' | '%'; wert: string; betrag: string; summe: string }[];
  summe: string;
}

/** Zusatzzeilen der Reihe nach auf einen Nettobetrag anwenden */
export function zusatzzeilenAnwenden(netto: string, zeilen: Zusatzzeile[] = []): ZusatzzeilenErgebnis {
  let s = sc(netto);
  const aus: ZusatzzeilenErgebnis['zeilen'] = [];
  for (const z of zeilen.slice(0, MAX_ZUSATZZEILEN)) {
    if (!z.wert?.trim()) continue;
    const b = z.k === '%' ? prozentVon(s, sc(z.wert, 3)) : sc(z.wert);
    s += b;
    aus.push({ text: z.text?.trim() || (z.k === '%' ? `${z.wert.replace('.', ',')} %` : 'Zu-/Abschlag'), k: z.k, wert: z.wert, betrag: fromScaled(b, 2), summe: fromScaled(s, 2) });
  }
  return { zeilen: aus, summe: fromScaled(s, 2) };
}

/** Zahlungsbetrag auf die eingestellte Stufe kaufmännisch runden */
export function zahlungRunden(betrag: string, rundung?: ZahlungsRundung): string {
  if (!rundung || rundung === 'keine') return fromScaled(sc(betrag), 2);
  const st = sc(rundung);
  const b = sc(betrag);
  const n = b < 0n ? -b : b;
  const r = ((n + st / 2n) / st) * st;
  return fromScaled(b < 0n ? -r : r, 2);
}

/** Eintrag in „Gestellte Rechnungen“: gleiche Nummer wird überschrieben (der letzte Ausdruck gilt) */
export function gestellteRechnungEintragen(rv: Rechnungsverwaltung | undefined, e: Omit<GestellteRechnung, 'id'>): Rechnungsverwaltung {
  const v: Rechnungsverwaltung = rv ? { ...rv, gestellt: [...rv.gestellt], zahlungen: [...rv.zahlungen] } : leereRechnungsverwaltung();
  const i = v.gestellt.findIndex((x) => x.nr.trim().toLowerCase() === e.nr.trim().toLowerCase());
  if (i >= 0) v.gestellt[i] = { ...v.gestellt[i]!, ...e, id: v.gestellt[i]!.id };
  else v.gestellt.push({ id: newId('gr'), ...e });
  return v;
}

/** Summe für „abzüglich“: erhaltene Zahlungen oder frühere gestellte Rechnungen (ohne die aktuelle Nummer) */
export function abzueglichSumme(rv: Rechnungsverwaltung | undefined, art: 'zahlungen' | 'rechnungen', ausserNr?: string): string {
  if (!rv) return '0.00';
  const liste = art === 'zahlungen' ? rv.zahlungen.map((z) => z.betrag)
    : rv.gestellt.filter((g) => !ausserNr || g.nr.trim().toLowerCase() !== ausserNr.trim().toLowerCase()).map((g) => g.brutto);
  return fromScaled(liste.reduce((s, b) => s + sc(b), 0n), 2);
}

export interface Summenblock {
  /** Ausgangsbetrag netto vor Zusatzzeilen */
  basis: string;
  zusatz: ZusatzzeilenErgebnis;
  netto: string;
  ustProzent: string;
  ust: string;
  brutto: string;
  ruecklassNachUst: string;
  abzueglich: string;
  korrekturen: string;
  skonto: string;
  zahlungsbetrag: string;
  fehler: string[];
}

/**
 * Summenblock der Rechnung: Basis netto → Zusatzzeilen → USt → brutto → Deckungsrücklass nach USt
 * → abzüglich (Zahlungen/Rechnungen) → Korrekturen → Skonto → gerundeter Zahlungsbetrag.
 * Deckungsrücklass nach USt ist neben Haftrücklass bzw. Deckungsrücklass vor USt ausgeschlossen.
 */
export function summenblock(p: {
  basis: string; ustProzent: string; zusatzzeilen?: Zusatzzeile[]; ruecklassNachUstProzent?: string; ruecklassVorUst?: boolean;
  abzueglich?: string; korrekturen?: { brutto: string }[]; skonto?: string; rundung?: ZahlungsRundung;
}): Summenblock {
  const fehler: string[] = [];
  const zusatz = zusatzzeilenAnwenden(p.basis, p.zusatzzeilen);
  const n = sc(zusatz.summe);
  const ust = prozentVon(n, sc(p.ustProzent, 3));
  const brutto = n + ust;
  let rnuP = sc(p.ruecklassNachUstProzent, 3);
  if (rnuP !== 0n && p.ruecklassVorUst) { fehler.push('Deckungsrücklass nach USt ist neben Deckungs- bzw. Haftrücklass nicht zulässig.'); rnuP = 0n; }
  const rnu = prozentVon(brutto, rnuP);
  const abz = sc(p.abzueglich);
  const korr = (p.korrekturen ?? []).reduce((s, k) => s + sc(k.brutto), 0n);
  const sk = sc(p.skonto);
  const zb = brutto - rnu - abz + korr - sk;
  return {
    basis: fromScaled(sc(p.basis), 2), zusatz, netto: zusatz.summe, ustProzent: p.ustProzent, ust: fromScaled(ust, 2), brutto: fromScaled(brutto, 2),
    ruecklassNachUst: fromScaled(rnu, 2), abzueglich: fromScaled(abz, 2), korrekturen: fromScaled(korr, 2), skonto: fromScaled(sk, 2),
    zahlungsbetrag: zahlungRunden(fromScaled(zb, 2), p.rundung), fehler,
  };
}

/** Angaben des Druckdialogs, die den Summenblock beeinflussen */
export interface RechnungSummenOptionen {
  rechnungsnummer?: string;
  ruecklassNachUstProzent?: string;
  korrekturen?: { brutto: string; ust?: string }[];
  skonto?: string;
  abzueglich?: 'bisherige' | 'zahlungen' | 'rechnungen' | 'keine';
  datenbasis?: 'original' | 'korrektur' | 'ueberarbeitung';
}

/** Summenblock einer Rechnung mit Zusatzzeilen und Angaben der Rechnungsverwaltung */
export function rechnungSummen(lv: Leistungsverzeichnis, nr: number, optionen: RechnungSummenOptionen = {}): Summenblock & { mitBisherigen: boolean } {
  lv = mitDatenbasis(lv, optionen.datenbasis);
  const e = abrechnungsstand(lv).rechnungen.find((x) => x.nr === nr);
  if (!e) throw new Error(`Rechnung ${nr} nicht gefunden`);
  const rv = lv.abrechnung?.rechnungsverwaltung;
  const art = optionen.abzueglich ?? 'bisherige';
  const mitBisherigen = art === 'bisherige';
  const basis = mitBisherigen ? e.netto : fromScaled(toScaled(e.gesamtleistung, 2) + toScaled(e.ruecklass, 2), 2);
  return {
    ...summenblock({
      basis, ustProzent: e.ustProzent, zusatzzeilen: rv?.zusatzzeilen,
      ruecklassNachUstProzent: optionen.ruecklassNachUstProzent, ruecklassVorUst: toScaled(e.ruecklassProzent || '0', 3) !== 0n && toScaled(e.ruecklass, 2) !== 0n,
      abzueglich: art === 'zahlungen' || art === 'rechnungen' ? abzueglichSumme(rv, art, optionen.rechnungsnummer) : undefined,
      korrekturen: optionen.korrekturen, skonto: optionen.skonto, rundung: rv?.rundung,
    }),
    mitBisherigen,
  };
}


/**
 * Datenbasis des Rechnungsdrucks: Original rechnet mit den eingereichten Mengen (AR), Korrektur und
 * Überarbeitung mit den geprüften Mengen (Korrekturmengen, sonst AR). Ohne Angabe gilt der Prüfstatus der Rechnung.
 */
export function mitDatenbasis(lv: Leistungsverzeichnis, basis?: RechnungSummenOptionen['datenbasis']): Leistungsverzeichnis {
  if (!basis || !lv.abrechnung) return lv;
  const status = basis === 'original' ? 'eingereicht' as const : 'geprueft' as const;
  return { ...lv, abrechnung: { ...lv.abrechnung, rechnungen: lv.abrechnung.rechnungen.map((r) => ({ ...r, status })) } };
}
