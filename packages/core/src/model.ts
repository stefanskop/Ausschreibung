/**
 * Fachliches Datenmodell eines Leistungsverzeichnisses (LV).
 *
 * Angelehnt an die Struktur der ÖNORM A 2063 (ONLV/ONLB), aber formatneutral,
 * damit später auch GAEB, Excel usw. darauf abgebildet werden können.
 *
 * Grundsätze:
 * - Mengen und Preise werden als Dezimal-Strings gespeichert ("12.50"), damit
 *   beim Import/Export keine Rundungsfehler entstehen. Gerechnet wird in
 *   `calc.ts` mit Ganzzahlen.
 * - Unbekannte Elemente aus Importdateien landen in `extra` und werden beim
 *   Export unverändert wieder ausgegeben (verlustfreier Round-Trip).
 */
import type { XmlElement } from './xml/tree.js';
import type { Vergabe } from './vergabe.js';
import type { Vergabeeinheit, Vergabeeinheitsbezug } from './vergabeeinheiten.js';
import type { PreisspeicherEinstellung } from './kosten.js';
import type { Abrechnung } from './abrechnung.js';
import type { AusmassVariable, AusmassZeile } from './mengenermittlung.js';
import type { LvBim } from './bim/zuordnung.js';
import type { Kalkulation } from './kalkulation.js';
import type { Angebotsdaten, Controlling, NuAnfrage } from './unternehmer.js';
import type { Planung } from './planung.js';
import type { Kontrahententarif } from './kontrahenten.js';
import type { ErweiterteProjektdaten } from './projektdaten.js';

/** Formatierter Text (Langtext, Vorbemerkung). Spiegelt das ÖNORM-Textmodell. */
export type RichText = RichNode[];
export type RichNode = string | RichElement;
export interface RichElement {
  /**
   * p = Absatz, br = Zeilenumbruch, b/i/u/sup/sub = Auszeichnung,
   * ul/li = Aufzählung, h3 = Überschrift,
   * al = Ausschreiberlücke, bl = Bieterlücke, blo = Bieterlücke (optional)
   */
  tag: string;
  attrs?: Record<string, string>;
  children: RichNode[];
}

/** Positionsart (ÖNORM: Positionszusatz / "pzzv"). */
export type Positionsart =
  | 'normalposition'
  | 'normalposition_einer_variante'
  | 'eventualposition'
  | 'wahlposition'
  | 'grundposition'
  | 'wesentlicheposition'
  | string;

export type PositionsTyp = 'folgeposition' | 'ungeteilteposition';

export interface Position {
  id: string;
  typ: PositionsTyp;
  /** Folgetextnummer (A, B, …) – nur bei Folgepositionen */
  ftnr?: string;
  /** Mehrfachverwendungs-Kennzeichen (ÖNORM "mfv") */
  mfv?: string;
  stichwort?: string;
  stichwortKurz?: string;
  stichwortLuecke?: string;
  langtext?: RichText;
  /** Z = frei formuliert (Zusatzposition), sonst Standard-LB */
  herkunftskennzeichen?: string;
  /** V = Vorbemerkung beachten */
  vorbemerkungskennzeichen?: string;
  einheit?: string;
  /** Indexgruppe für die Preisgleitung nach Preisperioden (bis 2 Zeichen) */
  indexgruppe?: string;
  positionsart?: Positionsart;
  /** Zuordnungskennzeichen (2 Zeichen, A–Z/0–9): Zusammengehörigkeits- bzw. Wahlgruppe */
  zz?: string;
  /** Variantennummer 0–9 (Wahlpositionen: 1–9) */
  variantennummer?: string;
  leistungsteil?: string;
  menge?: string;
  /** Zweitsprache: Stichwort und Langtext (Klartext) */
  stichwortZweit?: string;
  langtextZweit?: string;
  /** Stoffgruppe (Auswertung, Preisgleitung) */
  stoffgruppe?: string;
  /** Aufteilung der Menge auf Tops (Wohnungen, Bauteile) */
  topMengen?: Record<string, string>;
  /** Übertrag nach dieser Position beim LV-Druck (intern) */
  uebertrag?: boolean;
  /** Markierung A–Z/0–9 zum Filtern bei Druck und Auswertung (intern) */
  markierung?: string;
  /** Prognosemenge: erwartete tatsächliche Menge für Preisspiegel und Kostenprognose (intern, nicht im Datenträger) */
  prognoseMenge?: string;
  /** Prognosemengen 2 bis 4: weitere alternative Vergleichsmengen (intern) */
  prognoseMenge2?: string;
  prognoseMenge3?: string;
  prognoseMenge4?: string;
  /** Bieter: Einheitspreis gesamt */
  einheitspreis?: string;
  /** Mengenermittlung (Rechenansätze), deren Summe die LV-Menge ergibt */
  mengenermittlung?: AusmassZeile[];
  /** Nachtragsnummer (z.B. „N01“), wenn die Position aus einem Nachtrag/Zusatzangebot stammt */
  nachtrag?: string;
  /** Bieter: Positionspreis laut Angebotsdatei (wird nicht gerechnet, nur geprüft) */
  pospreis?: string;
  /** Bieter: Preisanteile */
  preisanteilLohn?: string;
  preisanteilSonstiges?: string;
  /** Element "nichtangeboten" vorhanden (Bieter kann Position als nicht angeboten kennzeichnen) */
  nichtAngeboten?: boolean | string;
  /** Unbekannte Unterelemente von pos-eigenschaften */
  extra?: XmlElement[];
  /** Reihenfolge der Unterelemente in der Quelldatei (für verlustfreien Export) */
  order?: string[];
  /** Unbekannte Unterelemente der Position selbst (außerhalb pos-eigenschaften) */
  extraOuter?: XmlElement[];
}

export interface Grundtextnummer {
  id: string;
  nr: string;
  grundtext?: {
    langtext?: RichText;
    herkunftskennzeichen?: string;
    extra?: XmlElement[];
    order?: string[];
  };
  positionen: Position[];
  extra?: XmlElement[];
}

export interface GruppenEigenschaften {
  ueberschrift?: string;
  /** Überschrift in der Zweitsprache */
  ueberschriftZweit?: string;
  vorbemerkung?: RichText;
  vorbemerkungskennzeichen?: string;
  herkunftskennzeichen?: string;
  extra?: XmlElement[];
  order?: string[];
}

export interface Unterleistungsgruppe extends GruppenEigenschaften {
  id: string;
  /** Nur interne Ebene (GAEB-LV mit weniger Gliederungsebenen als ÖNORM); wird beim GAEB-Export weggelassen */
  ohneEbene?: boolean;
  nr: string;
  grundtexte: Grundtextnummer[];
  extraOuter?: XmlElement[];
}

export interface Leistungsgruppe extends GruppenEigenschaften {
  id: string;
  /** Nur interne Ebene (GAEB-LV ohne Gliederung) */
  ohneEbene?: boolean;
  nr: string;
  ulgs: Unterleistungsgruppe[];
  extraOuter?: XmlElement[];
}

/** Hauptgruppe (HG): oberste Summenebene, fasst Obergruppen zusammen */
export interface Hauptgruppe {
  id: string;
  nr: string;
  ueberschrift?: string;
}

/** Obergruppe (OG): fasst Leistungsgruppen zusammen, optional einer Hauptgruppe zugeordnet */
export interface Obergruppe {
  id: string;
  nr: string;
  ueberschrift?: string;
  /** Nummer der Hauptgruppe */
  hg?: string;
  /** Nummern der zugeordneten Leistungsgruppen */
  lgs: string[];
}

export interface Gruppierung {
  hauptgruppen: Hauptgruppe[];
  obergruppen: Obergruppe[];
}

export interface Kenndaten {
  lvCode?: string;
  vorhaben?: string;
  lvBezeichnung?: string;
  /** Beteiligte bleiben vorerst als XML-Teilbaum erhalten (typisierter Editor folgt). */
  auftraggeber?: XmlElement;
  vergebendeStelle?: XmlElement;
  lvErsteller?: XmlElement;
  /** Angebots-LV: Bieter bzw. Auftragnehmer */
  bieter?: XmlElement;
  bearbeitungsstand?: string;
  preisanteilmodell?: XmlElement;
  waehrung?: string;
  preisbasis?: string;
  extra?: XmlElement[];
  order?: string[];
}

export interface Leistungsverzeichnis {
  id: string;
  /** Zuordnung zu einem Projekt (Verwaltung am Server) */
  projektId?: string;
  /** Mandant (Mehrbenutzer-Server mit getrennten Datenbereichen) */
  mandantId?: string;
  /** Kennung in einem verbundenen Fremdprogramm (z.B. Projektmanagement) */
  externeId?: string;
  /** Dateityp/Phase, aus dem das LV stammt */
  art: 'ausschreibungs-lv' | 'angebots-lv' | 'leistungsbuch';
  quelle?: {
    format: 'ONLV' | 'ONLB' | 'GAEB' | 'GAEB90' | 'XLSX' | 'NEU';
    dateiname?: string;
    /** ONLV: LV-Art des Datenträgers (z. B. vertrags-lv) und deren Nummer (Zusatzangebot, Alternativangebot …) */
    onlvArt?: string;
    onlvArtNr?: string;
    namespace?: string;
    rootDeclarations?: Record<string, string>;
    programmsystem?: string;
    programmversion?: string;
    erstelltAm?: string;
    /** GAEB: Datenaustauschphase (81, 83, 84, 86, …) und DA-XML-Version */
    gaebPhase?: string;
    gaebVersion?: string;
  };
  kenndaten: Kenndaten;
  preiserstellungsverfahren?: string;
  /** Verwendete Leistungsbeschreibungen (LB-HB, frei formuliert, …) als XML */
  leistungsbuecher: XmlElement[];
  leistungsgruppen: Leistungsgruppe[];
  /** Sonstige Kopfbereiche der Datei (grafiktabelle, leistungsteiltabelle, nachlässe, …) */
  kopfbereiche: XmlElement[];
  /** Unbekannte Elemente innerhalb der Gliederung (vor lg-liste) */
  gliederungExtra?: XmlElement[];
  /** Nachlass in Prozent (Angebots-/Auftrags-LV) */
  nachlassProzent?: string;
  /** Bieter, Angebote und Preisspiegel (nur Ausschreibungs-LV) */
  vergabe?: Vergabe;
  /** Rechnungen, Regie und Nachträge (Auftrags-LV) */
  abrechnung?: Abrechnung;
  /** Kalkulation nach ÖNORM B 2061 (K3/K6/K7) */
  kalkulation?: Kalkulation;
  /** Summenebenen über den Leistungsgruppen: Obergruppen (OG) und Hauptgruppen (HG) */
  gruppierung?: Gruppierung;
  /** LV-weite Variablen für Mengenermittlung und Ausmaß */
  ausmassVariablen?: AusmassVariable[];
  /** Umrechnungsprotokoll: alle Preisumrechnungen des LV (Prozent, Pauschale, Währung) */
  umrechnungen?: UmrechnungsEintrag[];
  /** Änderungsschutz (intern): Einheitspreise, Nummern/Texte/Einheiten, LV-Mengen, K7-Blätter */
  schutz?: { preise?: boolean; texte?: boolean; mengen?: boolean; k7?: boolean };
  /** Projekt-/LV-Nummer, Gewerk und Status (intern, Allgemeine Projektdaten) */
  nummer?: string;
  gewerk?: string;
  status?: string;
  /** BIM-Modelle (Kurzinfo) und Zuordnungsregeln */
  bim?: LvBim;
  /** Auftrags-LV: ID des Ausschreibungs-LV, aus dem es erstellt wurde */
  ausschreibungId?: string;
  /** Auftrags-LV aus einer Teilvergabe: beauftragte Leistungsgruppen (fehlt = gesamtes LV) */
  auftragLgs?: string[];
  /** Auftrags-LV: Bieter der Ausschreibung, dessen Preise übernommen wurden */
  auftragBieterId?: string;
  /** Preisstand der Einheitspreise (JJJJ-MM-TT bzw. JJJJ-MM), beim Auftrags-LV das Datum des Angebots */
  preisstand?: string;
  /** Einstellungen für die Preisvorschläge aus dem Preisspeicher */
  preisspeicher?: PreisspeicherEinstellung;
  /** Gesamt-LV: Aufteilung auf Vergabeeinheiten (Pakete) mit Budget */
  vergabeeinheiten?: Vergabeeinheit[];
  /** Ausschreibungs-LV einer Vergabeeinheit: Herkunft aus dem Gesamt-LV */
  vergabeeinheit?: Vergabeeinheitsbezug;
  /** Zweitsprache (z.B. „en“, „sl“) für Übersetzungen und Druck */
  zweitsprache?: string;
  /** Tops (Wohnungen, Bauteile) für die Mengenaufteilung */
  /** Stoffgruppen mit Umrechnungsfaktor je Einheit der Position (Schuttmassenberechnung), z.B. 0,25 m³ je m² */
  stoffgruppen?: Record<string, { faktor?: string; einheit?: string }>;
  tops?: string[];
  /** Kostengruppe nach ÖNORM B 1801-1 für die Kostenverfolgung (z.B. „2“ oder „2C“) */
  kostengruppe?: string;
  /** Unternehmerseite: Nachunternehmer-Preisanfragen */
  nuAnfragen?: NuAnfrage[];
  /** Unternehmerseite: Ist-Kosten und Leistungsstand für den Soll-Ist-Vergleich */
  controlling?: Controlling;
  /** Unternehmerseite: Eintrag im Angebotsbuch */
  angebot?: Angebotsdaten;
  /** Leistungs- und Mittelabflussplanung */
  planung?: Planung;
  /** Kontrahenten- bzw. Jahresbauvertrag: Tarifrechnungen nach diesem LV */
  kontrahenten?: Kontrahententarif;
  /** Allgemeine Projektdaten: Umsatzsteuertabelle, Varianten, Teil-/Zusatzangebote, Kennwerte, ständige Vorbemerkungen */
  projektdaten?: ErweiterteProjektdaten;
}

/** Positionsnummer nach ÖNORM: LG(2) + ULG(2) + Grundtext(2) + Folgetext(1) */
export function positionsnummer(lg: Leistungsgruppe, ulg: Unterleistungsgruppe, gt: Grundtextnummer, pos: Position): string {
  return `${lg.nr}${ulg.nr}${gt.nr}${pos.ftnr ?? ''}`;
}

/** Nummer der Prognosemengenspalte (Prognose 1 bis 4) */
export type PrognoseNr = 1 | 2 | 3 | 4;
export const PROGNOSE_FELDER = { 1: 'prognoseMenge', 2: 'prognoseMenge2', 3: 'prognoseMenge3', 4: 'prognoseMenge4' } as const;
/** Prognosemenge einer Spalte */
export const prognoseVon = (pos: Position, nr: PrognoseNr = 1): string | undefined => pos[PROGNOSE_FELDER[nr]];
/** Prognosemenge einer Spalte setzen oder (undefined) löschen */
export function prognoseSetzen(pos: Position, nr: PrognoseNr, wert: string | undefined): void {
  if (wert === undefined) delete pos[PROGNOSE_FELDER[nr]]; else pos[PROGNOSE_FELDER[nr]] = wert;
}
/** Alle Prognosemengen einer Position löschen */
export function prognosenLoeschen(pos: Position): void {
  for (const f of Object.values(PROGNOSE_FELDER)) delete pos[f];
}

let counter = 0;
export function newId(prefix = 'n'): string {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface UmrechnungsEintrag {
  id: string;
  /** ISO-Zeitpunkt */
  datum: string;
  art: 'prozent' | 'zielsumme' | 'faktor';
  /** Beschreibung, z.B. „−3 % Lohn, +2 % Sonstiges, LG 03“ */
  beschreibung: string;
  faktor: string;
  anzahl: number;
  summeAlt: string;
  summeNeu: string;
  waehrungAlt?: string;
  waehrungNeu?: string;
}
