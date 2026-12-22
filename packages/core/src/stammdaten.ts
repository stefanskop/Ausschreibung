/**
 * Stammdaten für die Unternehmerseite (projektübergreifend):
 *  - Preislisten (Lieferantenartikel, z.B. aus DATANORM oder Excel/CSV)
 *  - Betriebsmittel (Material, Geräte, Lohn, Fremdleistungen mit Kostenansatz) für die Kalkulation
 *  - Lieferanten und Nachunternehmer mit Beurteilung
 *  - Bauelemente (Baudatenbank): zusammengesetzte Leistungen aus mehreren Positionen mit Mengenfaktor
 */
import type { Komponente, KomponentenArt, PositionsKalkulation } from './kalkulation.js';
import { allePositionen } from './lv-ops.js';
import { newId, prognosenLoeschen, type Grundtextnummer, type Leistungsverzeichnis, type Position, type Unterleistungsgruppe } from './model.js';
import { divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';

export type StammdatenArt = 'preisliste' | 'betriebsmittel' | 'lieferant' | 'bauelement' | 'lohntafel' | 'k3satz' | 'preisindex' | 'lvversion';

/** Baupreis- oder Baukostenindex zum Umrechnen alter Preise auf den heutigen Preisstand */
export interface Preisindex {
  id: string;
  /** z.B. „Baupreisindex Wohnhaus- und Siedlungsbau (2020 = 100)“ */
  name: string;
  /** Monat (JJJJ-MM) → Indexwert; bei Quartalswerten der erste Monat des Quartals */
  werte: Record<string, string>;
  anmerkung?: string;
  mandantId?: string;
}

export interface Artikel {
  nr: string;
  text: string;
  text2?: string;
  einheit?: string;
  /** Preis je Preiseinheit (Listenpreis bzw. Nettopreis) */
  preis: string;
  /** Preis gilt für so viele Einheiten (1, 10, 100, 1000) */
  preiseinheit?: number;
  /** Listenpreis (brutto, vor Rabatt) oder Nettopreis */
  preisart?: 'liste' | 'netto';
  rabattgruppe?: string;
  warengruppe?: string;
  ean?: string;
}

export interface Preisliste {
  id: string;
  name: string;
  lieferantId?: string;
  lieferant?: string;
  waehrung?: string;
  gueltigAb?: string;
  /** Rabatt in % je Rabattgruppe (Schlüssel „*“ = alle) */
  rabatte?: Record<string, string>;
  artikel: Artikel[];
  quelle?: string;
  mandantId?: string;
}

export interface Betriebsmittel {
  id: string;
  art: KomponentenArt | 'lohn';
  nr?: string;
  bezeichnung: string;
  einheit?: string;
  /** Kosten je Einheit (ohne Zuschlag) */
  preis: string;
  /** Herkunft: Preisliste und Artikelnummer (für die Aktualisierung) */
  preislisteId?: string;
  artikelNr?: string;
  gruppe?: string;
  anmerkung?: string;
  mandantId?: string;
  /** Gerätekostenansatz nach dem Schema der Baugeräteliste (nur Art Gerät) */
  geraet?: Geraetedaten;
}

/**
 * Gerätekosten nach dem Schema der Österreichischen Baugeräteliste: Vorhaltekosten aus mittlerem Neuwert
 * mit monatlichen Sätzen für Abschreibung und Verzinsung sowie Reparatur, dazu Betriebskosten.
 * Die Tabellenwerte (Neuwert, Sätze) trägt der Anwender aus seiner Geräteliste ein.
 */
export interface Geraetedaten {
  /** Nummer in der Geräteliste */
  listenNr?: string;
  /** Mittlerer Neuwert in € */
  neuwert: string;
  /** Abschreibung und Verzinsung in % des Neuwerts je Monat */
  avProzent: string;
  /** Reparaturkosten in % des Neuwerts je Monat */
  reparaturProzent: string;
  /** Einsatzstunden je Monat (Standard 170) */
  stundenJeMonat?: string;
  /** Ansatz der Sätze in % (z.B. 70 bei älterem Gerät oder Abminderung bei Stillliegen; Standard 100) */
  ansatzProzent?: string;
  /** Motorleistung in kW */
  leistungKw?: string;
  /** Verbrauch in Liter je kWh und Stunde (z.B. 0,15 für Diesel im Mittel) */
  verbrauchLiterJeKwh?: string;
  /** Treibstoff- bzw. Strompreis je Liter/kWh */
  energiepreis?: string;
  /** Schmierstoffe und Filter in % der Treibstoffkosten */
  schmierstoffProzent?: string;
}

export interface Geraetekosten {
  abschreibungVerzinsungMonat: string;
  reparaturMonat: string;
  vorhaltungMonat: string;
  vorhaltungStunde: string;
  betriebStunde: string;
  /** Kosten je Einsatzstunde (Vorhaltung + Betrieb) */
  gesamtStunde: string;
}

/** Monats- und Stundensätze eines Geräts */
export function geraetekosten(g: Geraetedaten): Geraetekosten {
  const z = (v: string | undefined, d: number, std = '0') => toScaled(v?.trim() ? v : std, d);
  const ansatz = z(g.ansatzProzent, 4, '100');
  const nw = z(g.neuwert, 2);
  const monat = (prozent: string) => divRound(nw * z(prozent, 4) * ansatz, 10n ** 12n); // Skala 2
  const av = monat(g.avProzent), rep = monat(g.reparaturProzent);
  const std = z(g.stundenJeMonat, 2, '170');
  const vorhaltungStunde = std ? divRound((av + rep) * 100n, std) : 0n; // Skala 2
  // Treibstoff: kW × l/kWh × Preis; Skalen 3 × 4 × 4 = 11 → 2
  const treibstoff = divRound(z(g.leistungKw, 3) * z(g.verbrauchLiterJeKwh, 4) * z(g.energiepreis, 4), 10n ** 9n);
  const betrieb = treibstoff + divRound(treibstoff * z(g.schmierstoffProzent, 4), 10n ** 6n);
  return {
    abschreibungVerzinsungMonat: fromScaled(av, 2), reparaturMonat: fromScaled(rep, 2), vorhaltungMonat: fromScaled(av + rep, 2),
    vorhaltungStunde: fromScaled(vorhaltungStunde, 2), betriebStunde: fromScaled(betrieb, 2), gesamtStunde: fromScaled(vorhaltungStunde + betrieb, 2),
  };
}

export interface Beurteilung {
  id: string;
  datum: string;
  projekt?: string;
  /** Noten 1 (sehr gut) bis 5 (ungenügend) */
  qualitaet?: number;
  termintreue?: number;
  preis?: number;
  kommunikation?: number;
  anmerkung?: string;
  von?: string;
}

export interface Lieferant {
  id: string;
  name: string;
  art: 'lieferant' | 'nachunternehmer' | 'beides';
  gewerke?: string[];
  strasse?: string;
  plz?: string;
  ort?: string;
  telefon?: string;
  email?: string;
  uid?: string;
  ansprechpartner?: string;
  anmerkung?: string;
  gesperrt?: boolean;
  beurteilungen?: Beurteilung[];
  mandantId?: string;
}

export interface BauelementTeil {
  /** Positionsvorlage (wie im LV) */
  position: Position;
  /** Menge der Position je Einheit des Elements */
  faktor: string;
  /** Optional: Kalkulation der Position */
  kalkulation?: PositionsKalkulation;
  /** Gliederung der Position im Quell-LV, damit sie im neuen LV wieder in ihrer Leistungsgruppe steht */
  herkunft?: {
    lg: string; lgUeberschrift?: string;
    ulg: string; ulgUeberschrift?: string;
    gt: string; grundtext?: Grundtextnummer['grundtext'];
  };
}

export interface Bauelement {
  id: string;
  name: string;
  einheit: string;
  gruppe?: string;
  beschreibung?: string;
  teile: BauelementTeil[];
  mandantId?: string;
}

export type Stammdatum = Preisliste | Betriebsmittel | Lieferant | Bauelement;

// ---------------------------------------------------------------------------
// Preise

/** Nettopreis je 1 Einheit (Preiseinheit und Rabatt berücksichtigt) */
export function artikelNettopreis(a: Artikel, liste?: Pick<Preisliste, 'rabatte'>): string {
  const pe = BigInt(a.preiseinheit && a.preiseinheit > 0 ? a.preiseinheit : 1);
  let p = divRound(toScaled(a.preis, 4), pe);
  if (a.preisart !== 'netto') {
    const r = liste?.rabatte?.[a.rabattgruppe ?? ''] ?? liste?.rabatte?.['*'];
    if (r) p = divRound(p * (10000n - toScaled(r, 2)), 10000n);
  }
  return fromScaled(p, 4);
}

/** Artikelsuche (Nummer, Text, EAN), höchstens `max` Treffer */
export function artikelSuchen(liste: Preisliste, suche: string, max = 50): Artikel[] {
  const w = suche.toLowerCase().split(/\s+/).filter(Boolean);
  if (!w.length) return liste.artikel.slice(0, max);
  const out: Artikel[] = [];
  for (const a of liste.artikel) {
    const t = `${a.nr} ${a.text} ${a.text2 ?? ''} ${a.ean ?? ''}`.toLowerCase();
    if (w.every((x) => t.includes(x))) { out.push(a); if (out.length >= max) break; }
  }
  return out;
}

// ---------------------------------------------------------------------------
// DATANORM

const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';

/** Text einer DATANORM-Datei: UTF-8, sonst Codepage 850 */
export function datanormText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    let s = '';
    for (const b of bytes) s += b < 0x80 ? String.fromCharCode(b) : CP850[b - 0x80];
    return s;
  }
}

const preisAusFeld = (f: string): string | undefined => {
  const t = f.trim();
  if (!t) return undefined;
  if (/^-?\d+$/.test(t)) return fromScaled(BigInt(t), 2); // in Cent
  const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  return /^-?\d+(\.\d+)?$/.test(n) ? normalizeDecimal(n) : undefined;
};

/**
 * Liest DATANORM-Artikelsätze (Version 4, durch Strichpunkt getrennt).
 * A-Satz: A; Kennzeichen; Artikelnummer; Textkennzeichen; Kurztext 1; Kurztext 2; Preiskennzeichen (1 = Listenpreis, 2 = Netto);
 * Preiseinheit (0 = 1, 1 = 10, 2 = 100, 3 = 1000); Mengeneinheit; Preis (in Cent); Rabattgruppe; Warengruppe; …
 * B-Satz: ergänzt u.a. die EAN; Löschsätze (Kennzeichen L) entfernen Artikel.
 */
export function datanormLesen(text: string, name = 'DATANORM'): { liste: Preisliste; hinweise: string[] } {
  const artikel = new Map<string, Artikel>();
  const hinweise: string[] = [];
  let lieferant: string | undefined;
  let unbekannt = 0;
  for (const roh of text.split(/\r?\n/)) {
    const zeile = roh.replace(/\s+$/, '');
    if (!zeile) continue;
    const art = zeile[0];
    if (art === 'V') {
      // Kopfsatz (fester Aufbau): Lieferantenname steht als Text hinter Datum und Kennungen
      const m = /^V\s*\d*\s*([^;]*?)\s{2,}/.exec(zeile) ?? /^V[ ;]\d{6}([^;]{3,40})/.exec(zeile);
      if (m?.[1]?.trim()) lieferant = m[1].trim();
      continue;
    }
    const f = zeile.split(';');
    if (art === 'A' && f.length >= 10) {
      const nr = f[2]?.trim();
      if (!nr) continue;
      if (f[1] === 'L') { artikel.delete(nr); continue; }
      const preis = preisAusFeld(f[9] ?? '');
      if (preis === undefined) { unbekannt++; continue; }
      const pe = { '0': 1, '1': 10, '2': 100, '3': 1000 }[f[7]?.trim() ?? '0'] ?? 1;
      artikel.set(nr, {
        nr, text: f[4]?.trim() ?? '', ...(f[5]?.trim() ? { text2: f[5].trim() } : {}),
        einheit: f[8]?.trim() || undefined, preis, preiseinheit: pe, preisart: f[6]?.trim() === '2' ? 'netto' : 'liste',
        rabattgruppe: f[10]?.trim() || undefined, warengruppe: f[11]?.trim() || undefined,
      });
    } else if (art === 'B' && f.length >= 9) {
      const a = artikel.get(f[2]?.trim() ?? '');
      const ean = f.slice(3).find((x) => /^\d{8}$|^\d{13}$/.test(x.trim()));
      if (a && ean) a.ean = ean.trim();
    }
  }
  if (unbekannt) hinweise.push(`${unbekannt} Artikelsätze ohne lesbaren Preis übersprungen`);
  if (!artikel.size) throw new Error('Keine DATANORM-Artikelsätze (A-Sätze) gefunden.');
  return { liste: { id: newId('pl'), name: lieferant ? `${lieferant} (${name})` : name, lieferant, waehrung: 'EUR', artikel: [...artikel.values()], quelle: name }, hinweise };
}

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[\s.\-_:]/g, '');

/** Preisliste aus Tabellenzeilen (Excel/CSV): Artikelnummer, Bezeichnung, Einheit, Preis, optional Rabattgruppe, Warengruppe, EAN, Preiseinheit */
export function preislisteAusZeilen(zeilen: unknown[][], name: string): Preisliste {
  let sp: Record<string, number> | undefined;
  const artikel: Artikel[] = [];
  for (const w of zeilen) {
    if (!sp) {
      const idx = (...n: string[]) => w.findIndex((x) => n.includes(norm(x)));
      const nr = idx('artikelnr', 'artikelnummer', 'artnr', 'nr', 'nummer');
      const text = idx('bezeichnung', 'text', 'kurztext', 'artikel', 'beschreibung');
      const preis = idx('preis', 'ep', 'einzelpreis', 'nettopreis', 'listenpreis', 'einheitspreis');
      if (nr >= 0 && text >= 0 && preis >= 0) sp = { nr, text, preis, einheit: idx('einheit', 'eh', 'me'), rg: idx('rabattgruppe', 'rg'), wg: idx('warengruppe', 'wg'), ean: idx('ean', 'gtin'), pe: idx('preiseinheit', 'pe') };
      continue;
    }
    const nr = String(w[sp.nr!] ?? '').trim();
    const roh = w[sp.preis!];
    const preis = typeof roh === 'number' ? normalizeDecimal(roh) : preisAusFeld(String(roh ?? '').replace(/[€\s]/g, '').replace(/^(\d+)$/, '$1.00'));
    if (!nr || preis === undefined) continue;
    const opt = (k: string) => (sp![k]! >= 0 ? String(w[sp![k]!] ?? '').trim() || undefined : undefined);
    artikel.push({ nr, text: String(w[sp.text!] ?? '').trim(), einheit: opt('einheit'), preis, preisart: 'netto', rabattgruppe: opt('rg'), warengruppe: opt('wg'), ean: opt('ean'), preiseinheit: Number(opt('pe')) || 1 });
  }
  if (!sp) throw new Error('Keine Kopfzeile mit Artikelnummer, Bezeichnung und Preis gefunden.');
  if (!artikel.length) throw new Error('Die Tabelle enthält keine Artikel.');
  return { id: newId('pl'), name, waehrung: 'EUR', artikel, quelle: name };
}

// ---------------------------------------------------------------------------
// Betriebsmittel und Kalkulation

/** Komponente der Positionskalkulation aus einem Betriebsmittel */
export function komponenteAusBetriebsmittel(b: Betriebsmittel, menge = '1'): Komponente {
  return { id: newId('ko'), art: b.art === 'lohn' ? 'sonstiges' : b.art, bezeichnung: b.bezeichnung, menge, einheit: b.einheit, preis: b.preis, betriebsmittelId: b.id };
}

/** Aktualisiert die Preise aller Kalkulationskomponenten, die auf Betriebsmittel verweisen */
export function kalkulationspreiseAktualisieren(lv: Leistungsverzeichnis, betriebsmittel: Betriebsmittel[]): { geaendert: number; positionen: number } {
  const karte = new Map(betriebsmittel.map((b) => [b.id, b]));
  let geaendert = 0;
  const pos = new Set<string>();
  for (const [posId, k] of Object.entries(lv.kalkulation?.positionen ?? {})) {
    for (const c of k.komponenten) {
      const b = c.betriebsmittelId ? karte.get(c.betriebsmittelId) : undefined;
      if (!b || toScaled(b.preis, 4) === toScaled(c.preis, 4)) continue;
      c.preis = b.preis;
      geaendert++;
      pos.add(posId);
    }
  }
  return { geaendert, positionen: pos.size };
}

/** Betriebsmittel aus einem Preislistenartikel (Nettopreis je Einheit) */
export function betriebsmittelAusArtikel(liste: Preisliste, a: Artikel, art: Betriebsmittel['art'] = 'material'): Betriebsmittel {
  return { id: newId('bm'), art, nr: a.nr, bezeichnung: [a.text, a.text2].filter(Boolean).join(' '), einheit: a.einheit, preis: artikelNettopreis(a, liste), preislisteId: liste.id, artikelNr: a.nr, gruppe: a.warengruppe };
}

/** Betriebsmittel aus ihren Preislisten neu bewerten; liefert die Anzahl geänderter Einträge */
export function betriebsmittelAusPreislisten(betriebsmittel: Betriebsmittel[], listen: Preisliste[]): Betriebsmittel[] {
  const geaendert: Betriebsmittel[] = [];
  for (const b of betriebsmittel) {
    const l = listen.find((x) => x.id === b.preislisteId);
    const a = l?.artikel.find((x) => x.nr === b.artikelNr);
    if (!l || !a) continue;
    const p = artikelNettopreis(a, l);
    if (toScaled(p, 4) !== toScaled(b.preis, 4)) geaendert.push({ ...b, preis: p });
  }
  return geaendert;
}

// ---------------------------------------------------------------------------
// Lieferantenbeurteilung

export interface BeurteilungsErgebnis {
  anzahl: number;
  qualitaet?: string;
  termintreue?: string;
  preis?: string;
  kommunikation?: string;
  gesamt?: string;
}

export function lieferantBewerten(l: Lieferant): BeurteilungsErgebnis {
  const b = l.beurteilungen ?? [];
  const schnitt = (f: (x: Beurteilung) => number | undefined) => {
    const w = b.map(f).filter((x): x is number => typeof x === 'number' && x >= 1 && x <= 5);
    return w.length ? (w.reduce((s, x) => s + x, 0) / w.length).toFixed(2) : undefined;
  };
  const e: BeurteilungsErgebnis = { anzahl: b.length, qualitaet: schnitt((x) => x.qualitaet), termintreue: schnitt((x) => x.termintreue), preis: schnitt((x) => x.preis), kommunikation: schnitt((x) => x.kommunikation) };
  const teile = [e.qualitaet, e.termintreue, e.preis, e.kommunikation].filter((x): x is string => x !== undefined).map(Number);
  if (teile.length) e.gesamt = (teile.reduce((s, x) => s + x, 0) / teile.length).toFixed(2);
  return e;
}

// ---------------------------------------------------------------------------
// Bauelemente

/** Bauelement aus Positionen eines LV (Faktor = Positionsmenge / Elementmenge) */
export function bauelementAusLv(lv: Leistungsverzeichnis, positionIds: string[], d: { name: string; einheit: string; menge?: string }): Bauelement {
  const menge = toScaled(d.menge ?? '1', 4);
  if (menge <= 0n) throw new Error('Die Elementmenge muss größer als 0 sein.');
  const teile: BauelementTeil[] = [];
  for (const k of allePositionen(lv)) {
    if (!positionIds.includes(k.pos.id) || k.pos.einheit === undefined) continue;
    const p = structuredClone(k.pos);
    delete p.mengenermittlung; delete p.topMengen; delete p.nachtrag; prognosenLoeschen(p);
    const kalk = lv.kalkulation?.positionen[k.pos.id];
    const herkunft: BauelementTeil['herkunft'] = {
      lg: k.lg.nr, lgUeberschrift: k.lg.ueberschrift, ulg: k.ulg.nr, ulgUeberschrift: k.ulg.ueberschrift,
      gt: k.gt.nr, grundtext: structuredClone(k.gt.grundtext),
    };
    teile.push({ herkunft, position: { ...p, menge: undefined }, faktor: fromScaled(divRound(toScaled(k.pos.menge ?? '1', 4) * 10000n, menge), 4), ...(kalk ? { kalkulation: structuredClone(kalk) } : {}) });
  }
  if (!teile.length) throw new Error('Bitte Positionen mit Einheit auswählen.');
  return { id: newId('be'), name: d.name, einheit: d.einheit, teile };
}

/** Fügt ein Bauelement mit einer Menge in eine ULG ein (je Teil eine neue Position, Menge = Faktor × Elementmenge) */
export function bauelementEinfuegen(lv: Leistungsverzeichnis, ulg: Unterleistungsgruppe, e: Bauelement, menge: string): Position[] {
  const m = toScaled(menge, 4);
  const neu: Position[] = [];
  let gtNr = Math.max(0, ...ulg.grundtexte.map((g) => Number(g.nr) || 0));
  for (const t of e.teile) {
    gtNr++;
    if (gtNr > 99) throw new Error('In dieser Unterleistungsgruppe ist kein Platz mehr für weitere Grundtexte.');
    const p: Position = { ...structuredClone(t.position), id: newId('pos'), ftnr: 'A', mfv: '', menge: fromScaled(divRound(m * toScaled(t.faktor, 4), 10000n * 10n), 3) };
    const gt: Grundtextnummer = { id: newId('gt'), nr: String(gtNr).padStart(2, '0'), grundtext: { langtext: [], herkunftskennzeichen: p.herkunftskennzeichen ?? 'Z' }, positionen: [p] };
    ulg.grundtexte.push(gt);
    if (t.kalkulation && lv.kalkulation) lv.kalkulation.positionen[p.id] = { ...structuredClone(t.kalkulation), komponenten: t.kalkulation.komponenten.map((c) => ({ ...c, id: newId('ko') })) };
    neu.push(p);
  }
  return neu;
}
