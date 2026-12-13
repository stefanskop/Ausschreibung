/**
 * Terminplan (Bauzeitplan) als Balkenplan mit Abhängigkeiten.
 *
 * Gerechnet wird in Arbeitstagen (Mo–Fr ohne Feiertage, österreichische
 * gesetzliche Feiertage voreingestellt). Vorwärtsrechnung ergibt die frühesten,
 * Rückwärtsrechnung die spätesten Lagen; Vorgänge ohne Puffer liegen auf dem
 * kritischen Weg.
 *
 * Abhängigkeiten (Anordnungsbeziehungen):
 *  - EA Ende–Anfang: Nachfolger beginnt nach dem Ende des Vorgängers (+ Abstand)
 *  - AA Anfang–Anfang: Nachfolger beginnt frühestens mit dem Vorgänger (+ Abstand)
 *  - EE Ende–Ende: Nachfolger endet frühestens mit dem Vorgänger (+ Abstand)
 */
import { newId } from './model.js';

export type Beziehung = 'EA' | 'AA' | 'EE';

export interface Abhaengigkeit {
  vorgaengerId: string;
  art: Beziehung;
  /** Abstand in Arbeitstagen (auch negativ = Überlappung) */
  abstand?: number;
}

export interface Vorgang {
  id: string;
  name: string;
  /** Dauer in Arbeitstagen; 0 = Meilenstein */
  dauer: number;
  /** Fester frühester Beginn (ISO-Datum), z.B. vertraglicher Baubeginn */
  startFest?: string;
  abhaengigkeiten: Abhaengigkeit[];
  /** Fertigstellungsgrad 0–100 */
  fortschritt?: number;
  /** Überschrift einer Gruppe (Sammelvorgang): umfasst die folgenden Vorgänge bis zur nächsten Gruppe */
  gruppe?: boolean;
  /** Verknüpftes LV (Gewerk) */
  lvId?: string;
  verantwortlich?: string;
  anmerkung?: string;
}

export interface Terminplan {
  /** Projektbeginn (ISO-Datum) */
  beginn: string;
  vorgaenge: Vorgang[];
  /** Zusätzliche arbeitsfreie Tage (ISO), z.B. Betriebsurlaub */
  freieTage?: string[];
  /** Österreichische Feiertage berücksichtigen (Standard: ja) */
  ohneFeiertage?: boolean;
  /** Samstag als Arbeitstag */
  samstagArbeitstag?: boolean;
}

export const leererTerminplan = (beginn = new Date().toISOString().slice(0, 10)): Terminplan => ({ beginn, vorgaenge: [] });

export const neuerVorgang = (d: Partial<Vorgang> = {}): Vorgang => ({ id: newId('vg'), name: '', dauer: 5, abhaengigkeiten: [], ...d });

// --- Kalender ----------------------------------------------------------------

const tagMs = 86_400_000;
const isoAus = (d: Date) => d.toISOString().slice(0, 10);
const datumAus = (iso: string) => new Date(`${iso}T00:00:00Z`);
const plusTage = (iso: string, n: number) => isoAus(new Date(datumAus(iso).getTime() + n * tagMs));

/** Ostersonntag (gregorianisch, Algorithmus nach Meeus/Jones/Butcher) */
export function ostersonntag(jahr: number): string {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

/** Gesetzliche Feiertage in Österreich */
export function feiertageAT(jahr: number): { datum: string; name: string }[] {
  const o = ostersonntag(jahr);
  const f = (md: string, name: string) => ({ datum: `${jahr}-${md}`, name });
  return [
    f('01-01', 'Neujahr'), f('01-06', 'Heilige Drei Könige'),
    { datum: plusTage(o, 1), name: 'Ostermontag' },
    f('05-01', 'Staatsfeiertag'),
    { datum: plusTage(o, 39), name: 'Christi Himmelfahrt' },
    { datum: plusTage(o, 50), name: 'Pfingstmontag' },
    { datum: plusTage(o, 60), name: 'Fronleichnam' },
    f('08-15', 'Mariä Himmelfahrt'), f('10-26', 'Nationalfeiertag'), f('11-01', 'Allerheiligen'),
    f('12-08', 'Mariä Empfängnis'), f('12-25', 'Christtag'), f('12-26', 'Stefanitag'),
  ].sort((a, b) => a.datum.localeCompare(b.datum));
}

/** Arbeitstag-Kalender ab einem Beginn: Index ↔ Datum */
export class Arbeitskalender {
  private tage: string[] = [];
  private index = new Map<string, number>();
  private frei: Set<string>;

  constructor(private beginn: string, private opts: { freieTage?: string[]; ohneFeiertage?: boolean; samstagArbeitstag?: boolean } = {}) {
    this.frei = new Set(opts.freieTage ?? []);
    this.feiertageJahre = new Set();
  }

  private feiertageJahre: Set<number>;

  istArbeitstag(iso: string): boolean {
    const wt = datumAus(iso).getUTCDay();
    if (wt === 0 || (wt === 6 && !this.opts.samstagArbeitstag)) return false;
    if (this.frei.has(iso)) return false;
    if (!this.opts.ohneFeiertage) {
      const j = Number(iso.slice(0, 4));
      if (!this.feiertageJahre.has(j)) { for (const f of feiertageAT(j)) this.frei.add(f.datum); this.feiertageJahre.add(j); }
      if (this.frei.has(iso)) return false;
    }
    return true;
  }

  private bis(n: number) {
    let d = this.tage.length ? plusTage(this.tage.at(-1)!, 1) : this.beginn;
    while (this.tage.length <= n) {
      if (this.istArbeitstag(d)) { this.index.set(d, this.tage.length); this.tage.push(d); }
      d = plusTage(d, 1);
      if (this.tage.length === 0 && d > plusTage(this.beginn, 60)) throw new Error('Kein Arbeitstag gefunden');
    }
  }

  /** Datum des n-ten Arbeitstags (0 = erster Arbeitstag ab Beginn) */
  datum(n: number): string {
    if (n < 0) return plusTage(this.beginn, n);
    this.bis(n);
    return this.tage[n]!;
  }

  /** Index des ersten Arbeitstags am oder nach dem Datum */
  indexAb(iso: string): number {
    if (iso <= this.beginn) return 0;
    let n = 0;
    while (true) {
      this.bis(n);
      if (this.tage[n]! >= iso) return n;
      n++;
    }
  }
}

// --- Berechnung --------------------------------------------------------------

export interface VorgangsLage {
  id: string;
  /** Arbeitstag-Index des Beginns bzw. Endes (Ende = letzter Arbeitstag; Meilenstein: Ende = Beginn − 1) */
  fruehStart: number;
  fruehEnde: number;
  spaetStart: number;
  spaetEnde: number;
  /** Gesamtpuffer in Arbeitstagen */
  puffer: number;
  kritisch: boolean;
  start: string;
  ende: string;
}

export interface TerminplanErgebnis {
  lagen: Map<string, VorgangsLage>;
  /** Projektende (letzter Arbeitstag) */
  ende: string;
  dauer: number;
  /** Vorgänge in einem Zyklus (Abhängigkeiten im Kreis) */
  zyklus: string[];
  /** Gruppen: Beginn/Ende aus den enthaltenen Vorgängen */
  gruppen: Map<string, { start: string; ende: string; mitglieder: string[] }>;
}

export function terminplanBerechnen(tp: Terminplan): TerminplanErgebnis {
  const kal = new Arbeitskalender(tp.beginn, tp);
  const arbeit = tp.vorgaenge.filter((v) => !v.gruppe);
  const nach = new Map(arbeit.map((v) => [v.id, v]));
  // Topologische Ordnung (Kahn)
  const eingang = new Map(arbeit.map((v) => [v.id, 0]));
  const nachfolger = new Map<string, { id: string; a: Abhaengigkeit }[]>(arbeit.map((v) => [v.id, []]));
  for (const v of arbeit) for (const a of v.abhaengigkeiten) {
    if (!nach.has(a.vorgaengerId) || a.vorgaengerId === v.id) continue;
    eingang.set(v.id, eingang.get(v.id)! + 1);
    nachfolger.get(a.vorgaengerId)!.push({ id: v.id, a });
  }
  const queue = arbeit.filter((v) => eingang.get(v.id) === 0).map((v) => v.id);
  const ordnung: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    ordnung.push(id);
    for (const n of nachfolger.get(id)!) {
      eingang.set(n.id, eingang.get(n.id)! - 1);
      if (eingang.get(n.id) === 0) queue.push(n.id);
    }
  }
  const zyklus = arbeit.filter((v) => !ordnung.includes(v.id)).map((v) => v.id);
  // Zyklische Vorgänge ohne Abhängigkeiten anhängen, damit sie trotzdem dargestellt werden
  const reihe = [...ordnung, ...zyklus];
  const imZyklus = new Set(zyklus);

  const fs = new Map<string, number>(), fe = new Map<string, number>();
  for (const id of reihe) {
    const v = nach.get(id)!;
    const d = Math.max(0, Math.round(v.dauer));
    let start = v.startFest ? kal.indexAb(v.startFest) : 0;
    if (!imZyklus.has(id)) {
      for (const a of v.abhaengigkeiten) {
        if (!fs.has(a.vorgaengerId)) continue;
        const ab = Math.round(a.abstand ?? 0);
        if (a.art === 'EA') start = Math.max(start, fe.get(a.vorgaengerId)! + 1 + ab);
        else if (a.art === 'AA') start = Math.max(start, fs.get(a.vorgaengerId)! + ab);
        else start = Math.max(start, fe.get(a.vorgaengerId)! + ab - d + 1);
      }
    }
    fs.set(id, Math.max(0, start));
    fe.set(id, Math.max(0, start) + d - 1);
  }
  const projektEnde = reihe.length ? Math.max(...reihe.map((id) => fe.get(id)!)) : -1;

  // Rückwärtsrechnung
  const ss = new Map<string, number>(), se = new Map<string, number>();
  for (const id of [...reihe].reverse()) {
    const v = nach.get(id)!;
    const d = Math.max(0, Math.round(v.dauer));
    let ende = projektEnde;
    if (!imZyklus.has(id)) {
      for (const n of nachfolger.get(id)!) {
        if (!ss.has(n.id)) continue;
        const ab = Math.round(n.a.abstand ?? 0);
        if (n.a.art === 'EA') ende = Math.min(ende, ss.get(n.id)! - 1 - ab);
        else if (n.a.art === 'AA') ende = Math.min(ende, ss.get(n.id)! - ab + d - 1);
        else ende = Math.min(ende, se.get(n.id)! - ab);
      }
    }
    se.set(id, ende);
    ss.set(id, ende - d + 1);
  }

  const lagen = new Map<string, VorgangsLage>();
  for (const id of reihe) {
    const v = nach.get(id)!;
    const puffer = ss.get(id)! - fs.get(id)!;
    const meilenstein = Math.round(v.dauer) <= 0;
    lagen.set(id, {
      id, fruehStart: fs.get(id)!, fruehEnde: fe.get(id)!, spaetStart: ss.get(id)!, spaetEnde: se.get(id)!,
      puffer, kritisch: puffer <= 0 && !imZyklus.has(id),
      start: kal.datum(fs.get(id)!),
      ende: meilenstein ? kal.datum(fs.get(id)!) : kal.datum(fe.get(id)!),
    });
  }

  // Gruppen: bis zur nächsten Gruppe
  const gruppen = new Map<string, { start: string; ende: string; mitglieder: string[] }>();
  let aktuelle: { id: string; mitglieder: string[] } | undefined;
  const abschliessen = () => {
    if (!aktuelle) return;
    const l = aktuelle.mitglieder.map((m) => lagen.get(m)!).filter(Boolean);
    if (l.length) gruppen.set(aktuelle.id, { start: l.map((x) => x.start).sort()[0]!, ende: l.map((x) => x.ende).sort().at(-1)!, mitglieder: aktuelle.mitglieder });
  };
  for (const v of tp.vorgaenge) {
    if (v.gruppe) { abschliessen(); aktuelle = { id: v.id, mitglieder: [] }; } else aktuelle?.mitglieder.push(v.id);
  }
  abschliessen();

  return { lagen, ende: projektEnde >= 0 ? kal.datum(projektEnde) : tp.beginn, dauer: projektEnde + 1, zyklus, gruppen };
}

/** Kalendertage zwischen zwei ISO-Daten (b − a) */
export const kalendertage = (a: string, b: string) => Math.round((datumAus(b).getTime() - datumAus(a).getTime()) / tagMs);
export const datumPlus = plusTage;

// --- Vorgänger als Text („3EA+2; 5AA“) -------------------------------------------

/** Laufende Nummern der Vorgänge (Gruppen zählen nicht) */
export function vorgangsNummern(tp: Terminplan): Map<string, number> {
  const m = new Map<string, number>();
  let n = 0;
  for (const v of tp.vorgaenge) if (!v.gruppe) m.set(v.id, ++n);
  return m;
}

export function vorgaengerText(tp: Terminplan, v: Vorgang, nummern = vorgangsNummern(tp)): string {
  return v.abhaengigkeiten
    .filter((a) => nummern.has(a.vorgaengerId))
    .map((a) => `${nummern.get(a.vorgaengerId)}${a.art === 'EA' ? '' : a.art}${a.abstand ? (a.abstand > 0 ? `+${a.abstand}` : String(a.abstand)) : ''}`)
    .join('; ');
}

/**
 * Liest Vorgänger aus einer Eingabe wie „3; 5AA+2; 7EE-1“ (Nummer, optional
 * Beziehung EA/AA/EE, optional Abstand in Arbeitstagen). Wirft bei unbekannten Nummern.
 */
export function vorgaengerParsen(tp: Terminplan, text: string, selbstId?: string): Abhaengigkeit[] {
  const nummern = vorgangsNummern(tp);
  const nachNr = new Map([...nummern].map(([id, n]) => [n, id]));
  const out: Abhaengigkeit[] = [];
  for (const teil of text.split(/[;,\s]+/).map((t) => t.trim()).filter(Boolean)) {
    const m = /^(\d+)\s*(EA|AA|EE)?\s*([+-]\s*\d+)?$/i.exec(teil);
    if (!m) throw new Error(`„${teil}“ verstehe ich nicht. Beispiel: 3; 5AA+2; 7EE-1`);
    const id = nachNr.get(Number(m[1]));
    if (!id) throw new Error(`Vorgang Nr. ${m[1]} gibt es nicht.`);
    if (id === selbstId) throw new Error('Ein Vorgang kann nicht sein eigener Vorgänger sein.');
    const abstand = m[3] ? Number(m[3].replace(/\s/g, '')) : undefined;
    out.push({ vorgaengerId: id, art: (m[2]?.toUpperCase() as Beziehung) ?? 'EA', ...(abstand ? { abstand } : {}) });
  }
  return out;
}
