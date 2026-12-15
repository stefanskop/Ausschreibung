/**
 * Bautagebuch: tägliche Aufzeichnungen der Baustelle (Wetter, Personal je Firma,
 * Geräte, ausgeführte Leistungen, Behinderungen und Anordnungen, Besuche,
 * Lieferungen). Abgeschlossene Tage sind schreibgeschützt.
 */
import { newId } from './model.js';

export const WETTER = ['sonnig', 'heiter', 'bewölkt', 'Regen', 'Schnee', 'Frost', 'Sturm', 'Nebel'] as const;

export interface PersonalEintrag {
  id: string;
  /** Firma bzw. Gewerk */
  firma: string;
  anzahl: number;
  /** z.B. „davon 1 Polier“ */
  anmerkung?: string;
}

export interface BautagebuchMenge {
  id: string;
  lvId: string;
  /** Positionsschlüssel (Positionsnummer + MFV) */
  position: string;
  /** Menge oder Rechenansatz */
  menge: string;
  text?: string;
}

/** Stundenbericht je Bauarbeitsschlüssel (zur Übernahme in die Stundenkontrolle des LV) */
export interface BautagebuchStunden {
  id: string;
  lvId: string;
  bas: string;
  stunden: string;
  bauteil?: string;
  text?: string;
}

export interface BautagebuchEintrag {
  id: string;
  /** ISO-Datum */
  datum: string;
  wetter?: string;
  temperaturMin?: string;
  temperaturMax?: string;
  arbeitszeitVon?: string;
  arbeitszeitBis?: string;
  personal: PersonalEintrag[];
  geraete?: string;
  /** Ausgeführte Leistungen */
  leistungen?: string;
  /** Ausgeführte Mengen je LV-Position (zur Übernahme ins Aufmaßblatt) */
  mengen?: BautagebuchMenge[];
  /** Arbeitsstunden je Bauarbeitsschlüssel */
  stunden?: BautagebuchStunden[];
  /** Behinderungen, Unterbrechungen, Anordnungen, Mängel */
  vorkommnisse?: string;
  /** Kennzeichen: Behinderung (für die Auswertung und Behinderungsanzeigen) */
  behinderung?: boolean;
  besuche?: string;
  lieferungen?: string;
  verfasser?: string;
  /** Abgeschlossen am (ISO-Zeitpunkt); danach nur noch lesbar */
  abgeschlossenAm?: string;
  abgeschlossenVon?: string;
}

export interface Bautagebuch {
  eintraege: BautagebuchEintrag[];
}

export const leeresBautagebuch = (): Bautagebuch => ({ eintraege: [] });

/**
 * Legt einen Tag an. Personal, Geräte und Arbeitszeit werden vom letzten
 * Eintrag vor diesem Datum übernommen (meist ändert sich wenig).
 */
export function tagAnlegen(tb: Bautagebuch, datum: string, verfasser?: string): BautagebuchEintrag {
  if (tb.eintraege.some((e) => e.datum === datum)) throw new Error(`Für den ${datum.split('-').reverse().join('.')} gibt es bereits einen Eintrag.`);
  const vorher = [...tb.eintraege].filter((e) => e.datum < datum).sort((a, b) => a.datum.localeCompare(b.datum)).at(-1);
  const e: BautagebuchEintrag = {
    id: newId('bt'),
    datum,
    personal: (vorher?.personal ?? []).map((p) => ({ ...p, id: newId('bp') })),
    geraete: vorher?.geraete,
    arbeitszeitVon: vorher?.arbeitszeitVon,
    arbeitszeitBis: vorher?.arbeitszeitBis,
    verfasser,
  };
  tb.eintraege.push(e);
  tb.eintraege.sort((a, b) => a.datum.localeCompare(b.datum));
  return e;
}

export interface BautagebuchAuswertung {
  tage: number;
  /** Summe der Arbeitskräfte über alle Tage (Personentage) */
  personentage: number;
  /** Personentage je Firma */
  jeFirma: { firma: string; personentage: number; tage: number }[];
  behinderungstage: string[];
  /** Tage mit Regen, Schnee, Frost oder Sturm */
  schlechtwettertage: string[];
  offen: string[];
}

const SCHLECHT = new Set(['Regen', 'Schnee', 'Frost', 'Sturm']);

export function bautagebuchAuswerten(tb: Bautagebuch, von?: string, bis?: string): BautagebuchAuswertung {
  const e = tb.eintraege.filter((x) => (!von || x.datum >= von) && (!bis || x.datum <= bis));
  const firmen = new Map<string, { personentage: number; tage: number }>();
  let pt = 0;
  for (const t of e) {
    for (const p of t.personal) {
      const n = Number(p.anzahl) || 0;
      pt += n;
      const k = p.firma.trim() || 'ohne Angabe';
      const f = firmen.get(k) ?? { personentage: 0, tage: 0 };
      f.personentage += n;
      if (n) f.tage++;
      firmen.set(k, f);
    }
  }
  return {
    tage: e.length,
    personentage: pt,
    jeFirma: [...firmen].map(([firma, f]) => ({ firma, ...f })).sort((a, b) => b.personentage - a.personentage),
    behinderungstage: e.filter((t) => t.behinderung).map((t) => t.datum),
    schlechtwettertage: e.filter((t) => t.wetter && SCHLECHT.has(t.wetter)).map((t) => t.datum),
    offen: e.filter((t) => !t.abgeschlossenAm).map((t) => t.datum),
  };
}
