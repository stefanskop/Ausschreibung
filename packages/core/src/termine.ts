/**
 * Termine als iCalendar-Datei (RFC 5545), z.B. für Outlook, Thunderbird oder den Google-Kalender:
 * Angebotsabgabe und Bindefristen aus dem Angebotsbuch, Ablauf von Haftbriefen.
 */
import { HAFTBRIEF_ARTEN, haftbriefStatus, type Haftbrief, type HaftbriefStatus } from './rechnungswesen.js';
import { formatDecimal } from './util/decimal.js';
import type { AngebotsbuchEintrag } from './unternehmer.js';

export interface Termin {
  /** Eindeutig und stabil, damit ein erneuter Import den Termin aktualisiert statt doppelt anzulegen */
  uid: string;
  /** JJJJ-MM-TT (ganztägig) */
  datum: string;
  titel: string;
  beschreibung?: string;
  /** Erinnerung so viele Tage vorher */
  erinnerungTage?: number;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Zeilen über 75 Byte falten (Fortsetzung beginnt mit Leerzeichen) */
function falten(zeile: string): string {
  const enc = new TextEncoder();
  if (enc.encode(zeile).length <= 75) return zeile;
  const teile: string[] = [];
  let akt = '', len = 0;
  for (const ch of zeile) {
    const l = enc.encode(ch).length;
    if (len + l > (teile.length ? 74 : 75)) { teile.push(akt); akt = ''; len = 0; }
    akt += ch; len += l;
  }
  teile.push(akt);
  return teile.join('\r\n ');
}

const tag = (d: string) => d.replace(/-/g, '');
const folgetag = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);

export function kalenderIcs(termine: Termin[], o: { name?: string; jetzt?: Date } = {}): string {
  const stamp = (o.jetzt ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const z: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ausschreibung//Termine//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (o.name) z.push(`X-WR-CALNAME:${esc(o.name)}`);
  for (const t of termine) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.datum)) continue;
    z.push('BEGIN:VEVENT', `UID:${t.uid}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${tag(t.datum)}`, `DTEND;VALUE=DATE:${tag(folgetag(t.datum))}`,
      `SUMMARY:${esc(t.titel)}`, 'TRANSP:TRANSPARENT');
    if (t.beschreibung) z.push(`DESCRIPTION:${esc(t.beschreibung)}`);
    if (t.erinnerungTage !== undefined) z.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.titel)}`, `TRIGGER:-P${t.erinnerungTage}D`, 'END:VALARM');
    z.push('END:VEVENT');
  }
  z.push('END:VCALENDAR');
  return z.map(falten).join('\r\n') + '\r\n';
}

const lvName = (e: { lvCode?: string; bezeichnung?: string; vorhaben?: string }) => [e.vorhaben, [e.lvCode, e.bezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');

/** Abgabetermine (nur noch nicht abgegebene Angebote) und Ende der Bindefrist (abgegebene Angebote) */
export function angebotsbuchTermine(eintraege: AngebotsbuchEintrag[], o: { erinnerungTage?: number } = {}): Termin[] {
  const out: Termin[] = [];
  for (const e of eintraege) {
    const text = lvName(e);
    const info = [e.nr && `Angebot Nr. ${e.nr}`, e.auftraggeber && `Auftraggeber: ${e.auftraggeber}`, e.summe && `Summe netto: ${formatDecimal(e.summe)} €`].filter(Boolean).join('\n');
    if (e.abgabeAm && e.status === 'in-bearbeitung')
      out.push({ uid: `abgabe-${e.lvId}@ausschreibung`, datum: e.abgabeAm, titel: `Angebotsabgabe: ${text}`, beschreibung: info, erinnerungTage: o.erinnerungTage ?? 3 });
    if (e.bindefrist && e.status === 'abgegeben')
      out.push({ uid: `bindefrist-${e.lvId}@ausschreibung`, datum: e.bindefrist, titel: `Ende Bindefrist: ${text}`, beschreibung: info, erinnerungTage: o.erinnerungTage ?? 3 });
  }
  return out;
}

export interface HaftbriefEintrag {
  lvId: string;
  lvCode?: string;
  bezeichnung?: string;
  vorhaben?: string;
  projektId?: string;
  haftbrief: Haftbrief;
  status: HaftbriefStatus;
  tage?: number;
}

/** Projektübergreifende Haftbriefliste */
export function haftbriefEintraege(lvs: { id: string; lvCode?: string; bezeichnung?: string; vorhaben?: string; projektId?: string; haftbriefe: Haftbrief[] }[], stichtag?: string): HaftbriefEintrag[] {
  return lvs.flatMap((l) => l.haftbriefe.map((h) => ({ lvId: l.id, lvCode: l.lvCode, bezeichnung: l.bezeichnung, vorhaben: l.vorhaben, projektId: l.projektId, haftbrief: h, ...haftbriefStatus(h, stichtag) })))
    .sort((a, b) => (a.haftbrief.gueltigBis ?? '9999').localeCompare(b.haftbrief.gueltigBis ?? '9999'));
}

/** Ablauftermine aller nicht zurückgegebenen Haftbriefe (Erinnerung standardmäßig 30 Tage vorher) */
export function haftbriefTermine(eintraege: HaftbriefEintrag[], o: { erinnerungTage?: number } = {}): Termin[] {
  return eintraege.filter((e) => e.haftbrief.gueltigBis && !e.haftbrief.zurueckgegeben).map((e) => ({
    uid: `haftbrief-${e.haftbrief.id}@ausschreibung`,
    datum: e.haftbrief.gueltigBis!,
    titel: `Haftbrief läuft ab: ${HAFTBRIEF_ARTEN[e.haftbrief.art]} ${formatDecimal(e.haftbrief.betrag)} € (${e.haftbrief.bank})`,
    beschreibung: [lvName(e), e.haftbrief.nummer && `Nr. ${e.haftbrief.nummer}`, e.haftbrief.anmerkung].filter(Boolean).join('\n'),
    erinnerungTage: o.erinnerungTage ?? 30,
  }));
}
