/**
 * Aufmaßblätter der Bauabrechnung.
 *
 * Ein Aufmaßblatt hält die tatsächlich ausgeführten Mengen eines Bauteils bzw. Zeitraums fest
 * (Kopf: Blattnummer, Bauteil, Leistungszeitraum, Abrechnungszeitraum). Jede Zeile gehört zu einer
 * Position und enthält einen Rechenansatz. Bei der Prüfung bleibt der Ansatz des Auftragnehmers
 * erhalten; der Prüfer trägt eine Korrektur ein oder streicht die Zeile. So lässt sich jede Menge
 * einer Rechnung bis zur einzelnen Zeile zurückverfolgen.
 *
 * Abrechnungszeitraum = Nummer der Rechnung, mit der das Blatt erstmals abgerechnet wird. Rechnungen
 * sind kumulativ: Rechnung n enthält alle Blätter mit Abrechnungszeitraum ≤ n. Abgrenzungsblätter
 * (erbrachte, aber noch nicht abrechenbare Leistung) zählen nur in Auswertungen, nicht in Rechnungen.
 */
import type { Bautagebuch, BautagebuchMenge } from './bautagebuch.js';
import { abrechnungsstand, leereAbrechnung, type Rechnung } from './abrechnung.js';
import { lvUmgebung } from './ausmass-lv.js';
import { allePositionen } from './lv-ops.js';
import { ausmassAuswerten, type AusmassZeile, type ZeilenWert } from './mengenermittlung.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import { divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export interface AufmassblattZeile extends AusmassZeile {
  /** Positionsschlüssel (Positionsnummer + MFV) */
  position: string;
  /** Korrigierter Ansatz des Prüfers (ersetzt den Ansatz des Auftragnehmers) */
  korrektur?: string;
  /** Zeile vom Prüfer gestrichen (zählt nicht) */
  gestrichen?: boolean;
  /** Zeile geprüft (mit oder ohne Korrektur) */
  geprueft?: boolean;
  /** Prüfvermerk */
  vermerk?: string;
  /** Multiplikator „*=“ (ohne Eingabe 1), gilt für Ansatz und Korrektur */
  faktor?: string;
  /** Bauteil-Code der Zeile (leer: aus dem Blattkopf) */
  bauteil?: string;
  /** Leistungszeitraum der Zeile (leer: aus dem Blattkopf) */
  lz?: string;
  /** ÖNORM A 2063:2021 – Abrechnungs-ID (UUID) der Zeile, bleibt über alle Phasen gleich */
  abrechnungsId?: string;
  /** Aus dem 3D-Modell übernommen: GlobalId des Bauteils */
  bimBauteil?: string;
  /** Aus dem 3D-Modell übernommen: abgerechneter Anteil des Bauteils in Prozent (ohne Angabe 100) */
  bimAnteil?: string;
  /** Vom Prüfer ergänzte Zeile (A 2063: Korrekturart „Ergänzt“) */
  ergaenzt?: boolean;
}

/** Ansatz mit Multiplikator: „(Ansatz)*Faktor“ */
export function mitFaktor(formel: string, faktor?: string): string {
  const f = faktor?.trim().replace(/^\*=?\s*/, '');
  return f && f !== '1' && formel.trim() ? `(${formel})*${f}` : formel;
}

/** Ansatz für die Anzeige: „Ansatz *= Faktor“ */
export function ansatzText(formel: string, faktor?: string): string {
  const f = faktor?.trim().replace(/^\*=?\s*/, '');
  return f && f !== '1' ? `${formel} *= ${f}` : formel;
}

export interface Skizze {
  id: string;
  titel?: string;
  /** Bild als Data-URL (JPEG/PNG); bei gezeichneten Skizzen die gerenderte Zeichnung */
  bild: string;
  /** Gezeichnete Skizze (bleibt bearbeitbar) */
  zeichnung?: Zeichnung;
}

export type ZeichenTyp = 'linie' | 'polylinie' | 'rechteck' | 'kreis' | 'text' | 'masz';

export interface ZeichenObjekt {
  id: string;
  typ: ZeichenTyp;
  /** Punkte in Zeichnungseinheiten (Pixel); Rechteck/Kreis: zwei Eckpunkte des umschließenden Rechtecks */
  punkte: [number, number][];
  farbe?: string;
  fuellung?: string;
  staerke?: number;
  /** Text bzw. Beschriftung der Bemaßung (sonst die Länge im Maßstab) */
  text?: string;
}

export interface Zeichnung {
  breite: number;
  hoehe: number;
  /** Meter je 100 Zeichnungseinheiten (für die Bemaßung), Standard 1 */
  massstab?: number;
  objekte: ZeichenObjekt[];
}

export type BlattStatus = 'offen' | 'eingereicht' | 'geprueft';

export interface Aufmassblatt {
  id: string;
  /** Blattnummer, z.B. „0001“ */
  nr: string;
  bezeichnung?: string;
  /** Bauteil, Geschoß, Top, Achse … (zum Gliedern; „BTCode“) */
  bauteil?: string;
  /** Leistungszeitraum-Nummer („LZ“, z.B. 001) */
  lz?: string;
  /** Ausführende Firma, Partie, Vorgang und Takt (Gliederung für Controlling und Prüfung) */
  firma?: string;
  partie?: string;
  vorgang?: string;
  takt?: string;
  /** Leistungszeitraum */
  leistungVon?: string;
  leistungBis?: string;
  /** Abrechnungszeitraum = Nummer der Rechnung, mit der das Blatt erstmals abgerechnet wird */
  rechnungNr?: number;
  /** Abgrenzungsblatt: Leistung erbracht, aber (noch) nicht abrechenbar */
  abgrenzung?: boolean;
  status: BlattStatus;
  datum?: string;
  aufgestelltVon?: string;
  geprueftVon?: string;
  geprueftAm?: string;
  anmerkung?: string;
  zeilen: AufmassblattZeile[];
  skizzen?: Skizze[];
}

export interface ZeilenErgebnis {
  /** Ergebnis des Ansatzes des Auftragnehmers */
  original: ZeilenWert;
  /** Ergebnis nach Prüfung (Korrektur, gestrichen = 0) */
  geprueft: ZeilenWert;
}

export interface BlattAuswertung {
  zeilen: Record<string, ZeilenErgebnis>;
  /** Summen je Position */
  positionen: Record<string, { original: string; geprueft: string; zeilen: number; ungeprueft: number }>;
  fehlerhaft: boolean;
}

const istHilfe = (z: AufmassblattZeile) => !!z.hilfe;

/** Rechnet ein Blatt: Ansätze des Auftragnehmers und nach Prüfung. Variablen gelten blattweit und aus dem LV. */
export function blattAuswerten(lv: Leistungsverzeichnis, blatt: Aufmassblatt): BlattAuswertung {
  const umg = lvUmgebung(lv);
  const orig = ausmassAuswerten(blatt.zeilen.map((z) => (z.faktor ? { ...z, formel: mitFaktor(z.formel, z.faktor) } : z)), umg);
  // Gestrichene Zeilen behalten ihren Wert für Variablen, zählen aber nicht
  const gepr = ausmassAuswerten(blatt.zeilen.map((z) => ({ ...z, formel: mitFaktor(z.korrektur?.trim() ? z.korrektur : z.formel, z.faktor) })), umg);
  const zeilen: Record<string, ZeilenErgebnis> = {};
  const pos: Record<string, { o: bigint; g: bigint; n: number; u: number }> = {};
  for (const z of blatt.zeilen) {
    const o = orig.zeilen[z.id] ?? { fehler: 'nicht gerechnet' };
    const g0 = gepr.zeilen[z.id] ?? { fehler: 'nicht gerechnet' };
    const g: ZeilenWert = z.gestrichen ? { wert: '0.000' } : g0;
    zeilen[z.id] = { original: o, geprueft: g };
    const p = (pos[z.position] ??= { o: 0n, g: 0n, n: 0, u: 0 });
    p.n++;
    if (!z.geprueft && blatt.status !== 'geprueft') p.u++;
    if (istHilfe(z)) continue;
    if (o.wert !== undefined) p.o += toScaled(o.wert, 3);
    if (g.wert !== undefined) p.g += toScaled(g.wert, 3);
  }
  const positionen: BlattAuswertung['positionen'] = {};
  for (const [k, p] of Object.entries(pos)) positionen[k] = { original: fromScaled(p.o, 3), geprueft: fromScaled(p.g, 3), zeilen: p.n, ungeprueft: p.u };
  return { zeilen, positionen, fehlerhaft: orig.fehlerhaft || gepr.fehlerhaft };
}

export const aufmassblaetter = (lv: Leistungsverzeichnis): Aufmassblatt[] => lv.abrechnung?.aufmassblaetter ?? [];

/** Neues Blatt mit der nächsten freien Nummer (vierstellig) */
export function neuesAufmassblatt(lv: Leistungsverzeichnis, daten: Partial<Omit<Aufmassblatt, 'id' | 'zeilen'>> = {}): Aufmassblatt {
  lv.abrechnung ??= leereAbrechnung();
  const liste = (lv.abrechnung.aufmassblaetter ??= []);
  const max = Math.max(0, ...liste.map((b) => Number(b.nr.replace(/\D/g, '')) || 0));
  const b: Aufmassblatt = { id: newId('ab'), nr: String(max + 1).padStart(4, '0'), status: 'offen', datum: new Date().toISOString().slice(0, 10), ...daten, zeilen: [] };
  liste.push(b);
  return b;
}

/** Aufmaßblatt umnummerieren; die Nummer muss eindeutig sein, das Verzeichnis bleibt nach Nummern sortiert */
export function blattUmnummerieren(lv: Leistungsverzeichnis, id: string, nr: string): void {
  const liste = lv.abrechnung?.aufmassblaetter ?? [];
  const b = liste.find((x) => x.id === id);
  if (!b) throw new Error('Aufmaßblatt nicht gefunden.');
  const neu = nr.trim();
  if (!neu) throw new Error('Die Aufmaßblattnummer darf nicht leer sein.');
  if (liste.some((x) => x.id !== id && x.nr === neu)) throw new Error(`Die Aufmaßblattnummer ${neu} ist bereits vergeben.`);
  b.nr = neu;
  liste.sort((x, y) => x.nr.localeCompare(y.nr, 'de', { numeric: true }));
}

/**
 * F4 im Verzeichnis: Blatt auf eine freie Nummer kopieren. Übernommen werden Kopf und Originalansätze;
 * Korrekturen, Streichungen und Prüfvermerke bleiben beim Original, die Kopie ist ungeprüft.
 */
export function blattKopieren(lv: Leistungsverzeichnis, id: string, nr: string): Aufmassblatt {
  const liste = lv.abrechnung?.aufmassblaetter ?? [];
  const b = liste.find((x) => x.id === id);
  if (!b) throw new Error('Aufmaßblatt nicht gefunden.');
  const neu = nr.trim();
  if (!neu) throw new Error('Die Aufmaßblattnummer darf nicht leer sein.');
  if (liste.some((x) => x.nr === neu)) throw new Error(`Die Aufmaßblattnummer ${neu} ist bereits vergeben.`);
  const k: Aufmassblatt = structuredClone(b);
  k.id = newId('ab'); k.nr = neu; k.status = 'offen'; k.datum = new Date().toISOString().slice(0, 10);
  delete k.geprueftAm; delete k.geprueftVon;
  k.zeilen = k.zeilen.map((z) => {
    const { korrektur: _k, gestrichen: _g, geprueft: _p, vermerk: _v, ...rest } = z;
    return { ...rest, id: newId('az') };
  });
  liste.push(k);
  liste.sort((x, y) => x.nr.localeCompare(y.nr, 'de', { numeric: true }));
  return k;
}

/** „Aufmaßblatt je Position anlegen“: je Position des LV ein leeres Blatt mit Positionsnummer und Kurztext als Titel */
export function blaetterJePosition(lv: Leistungsverzeichnis, daten: Partial<Omit<Aufmassblatt, 'id' | 'zeilen' | 'nr'>> = {}): number {
  let n = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const titel = `${key} ${k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' ')}`.trim();
    neuesAufmassblatt(lv, { ...daten, bezeichnung: titel });
    n++;
  }
  return n;
}

export function neueBlattZeile(position: string, formel = '', text?: string): AufmassblattZeile {
  return { id: newId('az'), position, formel, ...(text ? { text } : {}) };
}

export interface BlattAuswahl {
  /** Nur Blätter bis zu diesem Abrechnungszeitraum (Rechnungsnummer) */
  bisRechnung?: number;
  /** Abgrenzungsblätter einbeziehen (Standard: nein) */
  mitAbgrenzung?: boolean;
  /** Nur Blätter ohne Abrechnungszeitraum einbeziehen? (Standard: ja, wenn keine Grenze gesetzt) */
  bauteil?: string;
  blattIds?: string[];
  /** Grenzen („von … bis …“) für Leistungszeitraum, Abrechnungszeitraum, Bauteilcode, Blattnummer, Firma, Partie, Vorgang, Takt */
  bereiche?: Partial<Record<BlattKriterium, { von?: string; bis?: string }>>;
  /** Nur Positionen in diesem Bereich (Positionsschlüssel bzw. Anfang davon) */
  posVon?: string;
  posBis?: string;
  /** Umfang: alle Blätter, ohne bzw. nur Abgrenzungsblätter (überschreibt mitAbgrenzung) */
  umfang?: 'alle' | 'ohne-abgrenzung' | 'nur-abgrenzung';
}

export type BlattKriterium = 'lz' | 'az' | 'bauteil' | 'blatt' | 'firma' | 'partie' | 'vorgang' | 'takt';
const vergleich = (a: string, b: string) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });
function kriteriumWert(b: Aufmassblatt, k: BlattKriterium): string {
  if (k === 'az') return b.rechnungNr !== undefined ? String(b.rechnungNr) : '';
  if (k === 'blatt') return b.nr;
  return b[k] ?? '';
}
function imBereich(b: Aufmassblatt, bereiche: BlattAuswahl['bereiche']): boolean {
  for (const [k, g] of Object.entries(bereiche ?? {}) as [BlattKriterium, { von?: string; bis?: string }][]) {
    const von = g.von?.trim(), bis = g.bis?.trim();
    if (!von && !bis) continue;
    const w = kriteriumWert(b, k);
    if (!w) return false;
    if (von && vergleich(w, von) < 0) return false;
    if (bis && vergleich(w, bis) > 0) return false;
  }
  return true;
}

/** Blätter nach Auswahl; ohne `bisRechnung` alle (auch noch keinem Zeitraum zugeordnete) */
export function blaetterAuswaehlen(lv: Leistungsverzeichnis, a: BlattAuswahl = {}): Aufmassblatt[] {
  // Blätter ohne Abrechnungszeitraum gehören zur laufenden (jüngsten) Rechnung
  const juengste = Math.max(0, ...(lv.abrechnung?.rechnungen ?? []).map((r) => r.nr));
  return aufmassblaetter(lv).filter((b) =>
    (a.umfang === 'nur-abgrenzung' ? !!b.abgrenzung : a.umfang === 'alle' || a.mitAbgrenzung || !b.abgrenzung)
    && imBereich(b, a.bereiche)
    && (a.bisRechnung === undefined || (b.rechnungNr !== undefined ? b.rechnungNr <= a.bisRechnung : a.bisRechnung >= juengste))
    && (a.bauteil === undefined || (b.bauteil ?? '') === a.bauteil)
    && (!a.blattIds || a.blattIds.includes(b.id)));
}

export interface SummenblattZeile {
  key: string;
  stichwort: string;
  einheit?: string;
  ep?: string;
  auftragsmenge?: string;
  original: string;
  geprueft: string;
  ungeprueft: number;
  blaetter: { blattId: string; nr: string; bauteil?: string; original: string; geprueft: string }[];
}

/** Summenblatt: jede Position einmal mit der Summe aus den gewählten Blättern und deren Herkunft */
export function summenblatt(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = {}): { zeilen: SummenblattZeile[]; blaetter: Aufmassblatt[]; unbekannt: string[] } {
  const blaetter = blaetterAuswaehlen(lv, auswahl);
  const auswertungen = blaetter.map((b) => ({ b, a: blattAuswerten(lv, b) }));
  const zeilen: SummenblattZeile[] = [];
  const bekannt = new Set<string>();
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    bekannt.add(key);
    if ((auswahl.posVon && key < auswahl.posVon.trim()) || (auswahl.posBis && key.slice(0, auswahl.posBis.trim().length) > auswahl.posBis.trim())) continue;
    const teile = auswertungen.filter((x) => x.a.positionen[key]).map(({ b, a }) => ({ blattId: b.id, nr: b.nr, bauteil: b.bauteil, original: a.positionen[key]!.original, geprueft: a.positionen[key]!.geprueft, u: a.positionen[key]!.ungeprueft }));
    if (!teile.length) continue;
    zeilen.push({
      key, stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '),
      einheit: k.pos.einheit, ep: k.pos.einheitspreis, auftragsmenge: normalizeDecimal(k.pos.menge),
      original: fromScaled(teile.reduce((s, t) => s + toScaled(t.original, 3), 0n), 3),
      geprueft: fromScaled(teile.reduce((s, t) => s + toScaled(t.geprueft, 3), 0n), 3),
      ungeprueft: teile.reduce((s, t) => s + t.u, 0),
      blaetter: teile.map(({ u: _u, ...t }) => t),
    });
  }
  const unbekannt = [...new Set(blaetter.flatMap((b) => b.zeilen.map((z) => z.position)).filter((p) => !bekannt.has(p)))];
  return { zeilen, blaetter, unbekannt };
}

/**
 * „Rechnen › Abrechnung“ (Massen rechnen): übernimmt die Mengen aus den Aufmaßblättern in eine Rechnung
 * (ohne Auswahl kumuliert bis zu ihrem Abrechnungszeitraum): eingereicht = Ansätze des Auftragnehmers,
 * geprüft = nach Prüfung. Positionen ohne Blattzeilen behalten ihre bisherigen Mengen.
 * Mit `auswahl` werden nur die eingegrenzten Blätter gerechnet; `aufsummieren` addiert das Ergebnis auf die
 * bereits errechneten Massen (z.B. erst Bauteil 0001, dann 0003 aufsummiert = 0001 + 0003 ohne 0002).
 */
export function mengenAusBlaettern(lv: Leistungsverzeichnis, r: Rechnung, o: { auswahl?: BlattAuswahl; aufsummieren?: boolean } = {}): number {
  const s = summenblatt(lv, o.auswahl ?? { bisRechnung: r.nr });
  const plus = (alt: string | undefined, neu: string) => (alt === undefined ? neu : fromScaled(toScaled(alt, 3) + toScaled(neu, 3), 3));
  for (const z of s.zeilen) {
    const alt = r.mengen[z.key];
    r.mengen[z.key] = o.aufsummieren
      ? { ...alt, eingereicht: plus(alt?.eingereicht, z.original), geprueft: plus(alt?.geprueft ?? alt?.eingereicht, z.geprueft), ausmass: undefined }
      : { ...alt, eingereicht: z.original, geprueft: z.geprueft, ausmass: undefined };
  }
  r.ausBlaettern = true;
  return s.zeilen.length;
}

export interface MengenvergleichZeile {
  key: string;
  stichwort: string;
  einheit?: string;
  ep?: string;
  auftrag?: string;
  prognose?: string;
  /** Aufmaß aller Blätter inkl. Abgrenzung (geprüft) */
  aufmass?: string;
  /** Zuletzt abgerechnete Menge */
  abgerechnet?: string;
  /** Aufmaß − Auftrag */
  differenz?: string;
  differenzProzent?: string;
  /** Mehr- oder Minderkosten (Differenz × EP) */
  differenzBetrag?: string;
  /** Mengenänderung über dem Schwellenwert */
  ueberSchwelle: boolean;
}

/**
 * Mengenvergleich Auftrag – Prognose – Aufmaß – abgerechnet, mit Schwellenwert
 * (z.B. 20 % Mengenänderung als Hinweis auf eine mögliche Preisanpassung).
 */
export function mengenvergleich(lv: Leistungsverzeichnis, optionen: { schwelleProzent?: string } = {}): { zeilen: MengenvergleichZeile[]; schwelleProzent: string; mehrkosten: string; minderkosten: string } {
  const schwelle = toScaled(optionen.schwelleProzent ?? '20', 2);
  const s = summenblatt(lv, { mitAbgrenzung: true });
  const aufmass = new Map(s.zeilen.map((z) => [z.key, z.geprueft]));
  const stand = abrechnungsstand(lv);
  let mehr = 0n, minder = 0n;
  const zeilen = stand.positionen.map((p): MengenvergleichZeile => {
    const k = [...allePositionen(lv)].find((x) => positionsSchluessel(x.nr, x.pos.mfv) === p.key);
    const abgerechnet = [...p.mengen].reverse().find((m) => m !== undefined);
    const ist = aufmass.get(p.key) ?? abgerechnet;
    const z: MengenvergleichZeile = { key: p.key, stichwort: p.stichwort, einheit: p.einheit, ep: p.ep, auftrag: normalizeDecimal(p.auftragsmenge), prognose: normalizeDecimal(k?.pos.prognoseMenge), aufmass: aufmass.get(p.key), abgerechnet, ueberSchwelle: false };
    if (ist !== undefined) {
      const a = toScaled(p.auftragsmenge ?? '0', 3);
      const d = toScaled(ist, 3) - a;
      z.differenz = fromScaled(d, 3);
      if (a !== 0n) {
        const proz = divRound(d * 10000n, a);
        z.differenzProzent = fromScaled(proz, 2);
        z.ueberSchwelle = (proz < 0n ? -proz : proz) > schwelle;
      } else z.ueberSchwelle = d !== 0n;
      const b = divRound(d * toScaled(p.ep ?? '0', 2), 1000n);
      z.differenzBetrag = fromScaled(b, 2);
      if (b > 0n) mehr += b; else minder += b;
    }
    return z;
  });
  return { zeilen, schwelleProzent: fromScaled(schwelle, 2), mehrkosten: fromScaled(mehr, 2), minderkosten: fromScaled(minder, 2) };
}

export interface KorrekturEintrag {
  blattId: string;
  blattNr: string;
  zeileId: string;
  position: string;
  text?: string;
  ansatz: string;
  korrektur?: string;
  gestrichen: boolean;
  original?: string;
  geprueft?: string;
  differenz?: string;
  vermerk?: string;
}

/** Alle korrigierten oder gestrichenen Zeilen mit Mengenänderung */
export function korrekturprotokoll(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = { mitAbgrenzung: true }): KorrekturEintrag[] {
  const out: KorrekturEintrag[] = [];
  for (const b of blaetterAuswaehlen(lv, auswahl)) {
    const a = blattAuswerten(lv, b);
    for (const z of b.zeilen) {
      if (!z.gestrichen && !z.korrektur?.trim()) continue;
      const e = a.zeilen[z.id]!;
      out.push({
        blattId: b.id, blattNr: b.nr, zeileId: z.id, position: z.position, text: z.text, ansatz: ansatzText(z.formel, z.faktor), korrektur: z.korrektur?.trim() ? ansatzText(z.korrektur.trim(), z.faktor) : undefined,
        gestrichen: !!z.gestrichen, original: e.original.wert, geprueft: e.geprueft.wert,
        differenz: e.original.wert !== undefined && e.geprueft.wert !== undefined ? fromScaled(toScaled(e.geprueft.wert, 3) - toScaled(e.original.wert, 3), 3) : undefined,
        vermerk: z.vermerk,
      });
    }
  }
  return out;
}

/** Noch nicht geprüfte Zeilen (Blätter, die nicht als Ganzes geprüft sind) */
export function ungepruefteZeilen(lv: Leistungsverzeichnis): { blattId: string; blattNr: string; zeile: AufmassblattZeile }[] {
  return aufmassblaetter(lv).filter((b) => b.status !== 'geprueft').flatMap((b) => b.zeilen.filter((z) => !z.geprueft).map((zeile) => ({ blattId: b.id, blattNr: b.nr, zeile })));
}

// ---------------------------------------------------------------------------
// Formelkatalog: häufige Ansätze mit benannten Maßen

export interface KatalogFormel {
  id: string;
  name: string;
  gruppe: 'Fläche' | 'Körper' | 'Länge' | 'Erdbau';
  parameter: { name: string; text: string }[];
  /** Ansatz mit Parameternamen in geschweiften Klammern */
  ansatz: string;
}

export const FORMELKATALOG: KatalogFormel[] = [
  { id: 'rechteck', name: 'Rechteck', gruppe: 'Fläche', parameter: [{ name: 'l', text: 'Länge' }, { name: 'b', text: 'Breite' }], ansatz: '{l}*{b}' },
  { id: 'dreieck', name: 'Dreieck', gruppe: 'Fläche', parameter: [{ name: 'g', text: 'Grundlinie' }, { name: 'h', text: 'Höhe' }], ansatz: '{g}*{h}/2' },
  { id: 'trapez', name: 'Trapez', gruppe: 'Fläche', parameter: [{ name: 'a', text: 'Seite a' }, { name: 'c', text: 'Seite c' }, { name: 'h', text: 'Höhe' }], ansatz: '({a}+{c})/2*{h}' },
  { id: 'kreis', name: 'Kreisfläche', gruppe: 'Fläche', parameter: [{ name: 'd', text: 'Durchmesser' }], ansatz: 'pi*({d}/2)^2' },
  { id: 'kreisring', name: 'Kreisring', gruppe: 'Fläche', parameter: [{ name: 'D', text: 'Außendurchmesser' }, { name: 'd', text: 'Innendurchmesser' }], ansatz: 'pi/4*({D}^2-{d}^2)' },
  { id: 'kreisausschnitt', name: 'Kreisausschnitt', gruppe: 'Fläche', parameter: [{ name: 'r', text: 'Radius' }, { name: 'w', text: 'Winkel in Grad' }], ansatz: 'pi*{r}^2*{w}/360' },
  { id: 'wandflaeche', name: 'Wandfläche (Umfang × Höhe)', gruppe: 'Fläche', parameter: [{ name: 'l', text: 'Raumlänge' }, { name: 'b', text: 'Raumbreite' }, { name: 'h', text: 'Höhe' }], ansatz: '2*({l}+{b})*{h}' },
  { id: 'umfang', name: 'Umfang Rechteck', gruppe: 'Länge', parameter: [{ name: 'l', text: 'Länge' }, { name: 'b', text: 'Breite' }], ansatz: '2*({l}+{b})' },
  { id: 'kreisumfang', name: 'Kreisumfang', gruppe: 'Länge', parameter: [{ name: 'd', text: 'Durchmesser' }], ansatz: 'pi*{d}' },
  { id: 'bogen', name: 'Kreisbogen', gruppe: 'Länge', parameter: [{ name: 'r', text: 'Radius' }, { name: 'w', text: 'Winkel in Grad' }], ansatz: 'pi*{r}*{w}/180' },
  { id: 'diagonale', name: 'Diagonale / Schräge', gruppe: 'Länge', parameter: [{ name: 'a', text: 'Waagrecht' }, { name: 'b', text: 'Lotrecht' }], ansatz: 'wurzel({a}^2+{b}^2)' },
  { id: 'quader', name: 'Quader', gruppe: 'Körper', parameter: [{ name: 'l', text: 'Länge' }, { name: 'b', text: 'Breite' }, { name: 'h', text: 'Höhe' }], ansatz: '{l}*{b}*{h}' },
  { id: 'zylinder', name: 'Zylinder', gruppe: 'Körper', parameter: [{ name: 'd', text: 'Durchmesser' }, { name: 'h', text: 'Höhe' }], ansatz: 'pi*({d}/2)^2*{h}' },
  { id: 'kegelstumpf', name: 'Kegelstumpf', gruppe: 'Körper', parameter: [{ name: 'D', text: 'Durchmesser unten' }, { name: 'd', text: 'Durchmesser oben' }, { name: 'h', text: 'Höhe' }], ansatz: 'pi*{h}/12*({D}^2+{D}*{d}+{d}^2)' },
  { id: 'prisma', name: 'Prisma (Grundfläche × Länge)', gruppe: 'Körper', parameter: [{ name: 'A', text: 'Querschnittsfläche' }, { name: 'l', text: 'Länge' }], ansatz: '{A}*{l}' },
  { id: 'pyramidenstumpf', name: 'Pyramidenstumpf', gruppe: 'Körper', parameter: [{ name: 'A1', text: 'Grundfläche unten' }, { name: 'A2', text: 'Grundfläche oben' }, { name: 'h', text: 'Höhe' }], ansatz: '{h}/3*({A1}+{A2}+wurzel({A1}*{A2}))' },
  { id: 'kuenette', name: 'Künette mit Böschung', gruppe: 'Erdbau', parameter: [{ name: 'b', text: 'Sohlbreite' }, { name: 't', text: 'Tiefe' }, { name: 'n', text: 'Böschungsneigung 1:n' }, { name: 'l', text: 'Länge' }], ansatz: '({b}+{n}*{t})*{t}*{l}' },
  { id: 'baugrube', name: 'Baugrube mit Böschung (allseitig)', gruppe: 'Erdbau', parameter: [{ name: 'l', text: 'Sohllänge' }, { name: 'b', text: 'Sohlbreite' }, { name: 't', text: 'Tiefe' }, { name: 'n', text: 'Böschungsneigung 1:n' }], ansatz: '{t}/6*({l}*{b}+({l}+2*{n}*{t})*({b}+2*{n}*{t})+4*({l}+{n}*{t})*({b}+{n}*{t}))' },
  { id: 'mittelflaechen', name: 'Mittel aus zwei Querprofilen', gruppe: 'Erdbau', parameter: [{ name: 'A1', text: 'Querprofil 1' }, { name: 'A2', text: 'Querprofil 2' }, { name: 'l', text: 'Abstand' }], ansatz: '({A1}+{A2})/2*{l}' },
  { id: 'vieleck', name: 'Vieleck aus Koordinaten (@120)', gruppe: 'Fläche', parameter: [{ name: 'punkte', text: 'Eckpunkte x/y; x/y; …' }], ansatz: '{punkte}' },
];

/**
 * Fläche eines Vielecks aus Eckpunkten („0/0; 4/0; 4/3; 0/3“) als nachvollziehbarer Ansatz nach der Gaußschen
 * Trapezformel, z.B. „(0*0-4*0+4*3-4*0+4*3-0*3+0*0-0*3)/2“; die Umlaufrichtung wird so gewählt, dass die Fläche positiv ist.
 */
export function vieleckAnsatz(punkte: string): string {
  const p = punkte.split(/[;\n]+/).map((t) => t.trim()).filter(Boolean).map((t) => {
    const [x, y] = t.split(/\s*[/|]\s*|\s+/).map((v) => v.trim().replace(',', '.'));
    if (x === undefined || y === undefined || !/^-?\d+(\.\d+)?$/.test(x) || !/^-?\d+(\.\d+)?$/.test(y)) throw new Error(`Eckpunkt „${t}“ ist ungültig (Format x/y)`);
    return [x, y] as [string, string];
  });
  if (p.length < 3) throw new Error('Mindestens drei Eckpunkte angeben');
  if (p.length > 99) throw new Error('Höchstens 99 Eckpunkte');
  const flaeche2 = p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]!; return s + Number(x) * Number(y2) - Number(x2) * Number(y); }, 0);
  if (flaeche2 < 0) p.reverse();
  const k = (v: string) => (v.startsWith('-') ? `(${v.replace('.', ',')})` : v.replace('.', ','));
  const glieder = p.map(([x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]!; return `${k(x)}*${k(y2)}-${k(x2)}*${k(y)}`; });
  return `(${glieder.join('+')})/2`;
}

/** Setzt Maße in eine Katalogformel ein, z.B. Rechteck l=4,5 b=3 → „4,5*3“ */
export function katalogAnsatz(f: KatalogFormel, werte: Record<string, string>): string {
  if (f.id === 'vieleck') { if (!werte.punkte?.trim()) throw new Error('Eckpunkte fehlen'); return vieleckAnsatz(werte.punkte); }
  return f.ansatz.replace(/\{(\w+)\}/g, (_, n: string) => {
    const w = (werte[n] ?? '').trim();
    if (!w) throw new Error(`${f.parameter.find((p) => p.name === n)?.text ?? n} fehlt`);
    return /^[\d,.]+$/.test(w) ? w : `(${w})`;
  });
}

// ---------------------------------------------------------------------------
// Mengen aus dem Bautagebuch

export interface OffeneBautagebuchMenge extends BautagebuchMenge {
  datum: string;
}

/** Im Bautagebuch erfasste Mengen dieses LV, die noch in keinem Aufmaßblatt stehen */
export function bautagebuchMengenOffen(tb: Bautagebuch | undefined, lv: Leistungsverzeichnis): OffeneBautagebuchMenge[] {
  const uebernommen = new Set(aufmassblaetter(lv).flatMap((b) => b.zeilen.map((z) => z.bautagebuch).filter(Boolean)));
  return (tb?.eintraege ?? []).flatMap((e) => (e.mengen ?? []).filter((m) => m.lvId === lv.id && !uebernommen.has(m.id)).map((m) => ({ ...m, datum: e.datum })))
    .sort((a, b) => a.datum.localeCompare(b.datum) || a.position.localeCompare(b.position));
}

/** Übernimmt Bautagebuchmengen als Zeilen ins Aufmaßblatt (Text mit Datum); liefert die Anzahl */
export function bautagebuchMengenUebernehmen(blatt: Aufmassblatt, mengen: OffeneBautagebuchMenge[]): number {
  for (const m of mengen) {
    const tag = m.datum.split('-').reverse().join('.');
    blatt.zeilen.push({ ...neueBlattZeile(m.position, m.menge, `Bautagebuch ${tag}${m.text ? `: ${m.text}` : ''}`), bautagebuch: m.id });
  }
  return mengen.length;
}

export interface AufmassAnmerkung {
  blattNr: string;
  bauteil?: string;
  position?: string;
  text: string;
  art: 'blatt' | 'pruefvermerk';
}

/** Anmerkungen der Blätter und Prüfvermerke der Zeilen als fortlaufende Liste */
export function aufmassAnmerkungen(lv: Leistungsverzeichnis): AufmassAnmerkung[] {
  return aufmassblaetter(lv).flatMap((b) => [
    ...(b.anmerkung ? [{ blattNr: b.nr, bauteil: b.bauteil, text: b.anmerkung, art: 'blatt' as const }] : []),
    ...b.zeilen.filter((z) => z.vermerk).map((z) => ({ blattNr: b.nr, bauteil: b.bauteil, position: z.position, text: z.vermerk!, art: 'pruefvermerk' as const })),
  ]);
}

/**
 * Änderungen der mobilen Aufmaßerfassung als Datensätze: Sie werden offline gesammelt und beim Senden
 * auf den aktuellen Serverstand angewendet. Jede Operation ist idempotent (gleiche ID → keine Doppelung).
 */
export type AufmassOperation =
  | { typ: 'blatt'; blatt: { id: string; bezeichnung?: string; bauteil?: string; rechnungNr?: number; datum?: string } }
  | { typ: 'zeile'; blattId: string; zeile: AufmassblattZeile }
  | { typ: 'zeile-loeschen'; blattId: string; zeileId: string }
  | { typ: 'skizze'; blattId: string; skizze: Skizze };

export function aufmassOperationenAnwenden(lv: Leistungsverzeichnis, ops: AufmassOperation[]): { angewendet: number; uebersprungen: string[] } {
  let angewendet = 0;
  const uebersprungen: string[] = [];
  const blatt = (id: string) => aufmassblaetter(lv).find((b) => b.id === id);
  for (const op of ops) {
    if (op.typ === 'blatt') {
      if (!blatt(op.blatt.id)) {
        const b = neuesAufmassblatt(lv, { ...op.blatt });
        b.id = op.blatt.id;
      }
      angewendet++;
      continue;
    }
    const b = blatt(op.blattId);
    if (!b) { uebersprungen.push(`Blatt ${op.blattId} gibt es nicht mehr`); continue; }
    if (b.status === 'geprueft') { uebersprungen.push(`Blatt ${b.nr} ist bereits geprüft`); continue; }
    if (op.typ === 'zeile') { if (!b.zeilen.some((z) => z.id === op.zeile.id)) b.zeilen.push(op.zeile); }
    else if (op.typ === 'zeile-loeschen') b.zeilen = b.zeilen.filter((z) => z.id !== op.zeileId);
    else if (!(b.skizzen ?? []).some((s) => s.id === op.skizze.id)) (b.skizzen ??= []).push(op.skizze);
    angewendet++;
  }
  return { angewendet, uebersprungen };
}

/**
 * „Abrechnungsmengen übernehmen“: setzt die LV-Mengen auf die geprüften Mengen aus den Aufmaßblättern
 * (z.B. für ein Bestandsprojekt oder die Nachkalkulation). Mit `mengenberechnung` werden die Ansätze der Blätter
 * (Korrekturen des Prüfers berücksichtigt, gestrichene Zeilen weggelassen) als LV-Mengenberechnung übernommen.
 * Positionen ohne Aufmaß bleiben unverändert.
 */
export function abrechnungsmengenUebernehmen(lv: Leistungsverzeichnis, o: { mengenberechnung?: boolean; auswahl?: BlattAuswahl } = {}): { geaendert: number; ohneAufmass: number } {
  const s = summenblatt(lv, o.auswahl);
  const je = new Map(s.zeilen.map((z) => [z.key, z]));
  let geaendert = 0, ohneAufmass = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const z = je.get(key);
    if (!z) { ohneAufmass++; continue; }
    if (o.mengenberechnung) {
      k.pos.mengenermittlung = s.blaetter.flatMap((b) => b.zeilen.filter((x) => x.position === key && !x.gestrichen).map((x) => ({
        id: newId('mz'), formel: mitFaktor(x.korrektur?.trim() || x.formel, x.faktor),
        text: [`Blatt ${b.nr}`, x.text].filter(Boolean).join(': '),
        ...(x.variable ? { variable: x.variable } : {}), ...(x.hilfe ? { hilfe: true } : {}),
      })));
    } else delete k.pos.mengenermittlung;
    k.pos.menge = z.geprueft;
    geaendert++;
  }
  return { geaendert, ohneAufmass };
}
