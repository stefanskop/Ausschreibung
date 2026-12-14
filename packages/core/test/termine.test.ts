import { describe, expect, it } from 'vitest';
import { angebotsbuchTermine, haftbriefEintraege, haftbriefTermine, kalenderIcs } from '../src/index.js';

describe('Termine (iCalendar)', () => {
  it('erzeugt ganztägige Termine mit Erinnerung, maskiert und faltet', () => {
    const ics = kalenderIcs([{ uid: 'x@a', datum: '2026-12-31', titel: 'Abgabe; Bau, Los 1', beschreibung: 'Zeile 1\nZeile 2 ' + 'ä'.repeat(60), erinnerungTage: 3 }], { name: 'Test', jetzt: new Date('2026-12-14T10:00:00Z') });
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
    expect(ics).toContain('SUMMARY:Abgabe\; Bau\\, Los 1');
    expect(ics).toContain('TRIGGER:-P3D');
    expect(ics).toContain('DTSTAMP:20261214T100000Z');
    for (const z of ics.split('\r\n')) expect(new TextEncoder().encode(z).length).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n /g, '')).toContain('Zeile 1\\nZeile 2 ' + 'ä'.repeat(60));
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('Angebotsbuch: Abgabe nur in Bearbeitung, Bindefrist nur abgegeben', () => {
    const t = angebotsbuchTermine([
      { lvId: '1', status: 'in-bearbeitung', abgabeAm: '2027-01-10', bindefrist: '2027-03-01', vorhaben: 'Schule' },
      { lvId: '2', status: 'abgegeben', abgabeAm: '2026-11-01', bindefrist: '2027-02-01', lvCode: 'BM' },
      { lvId: '3', status: 'beauftragt', abgabeAm: '2026-10-01', bindefrist: '2026-12-01' },
    ]);
    expect(t.map((x) => [x.uid, x.datum])).toEqual([['abgabe-1@ausschreibung', '2027-01-10'], ['bindefrist-2@ausschreibung', '2027-02-01']]);
    expect(t[0]!.titel).toBe('Angebotsabgabe: Schule');
  });

  it('Haftbriefe: projektübergreifend mit Status, zurückgegebene ohne Termin', () => {
    const e = haftbriefEintraege([
      { id: 'lv1', bezeichnung: 'Baumeister', haftbriefe: [
        { id: 'h1', art: 'haftruecklass', bank: 'Bank A', betrag: '5000', gueltigBis: '2027-01-05' },
        { id: 'h2', art: 'vorauszahlung', bank: 'Bank B', betrag: '1000', gueltigBis: '2026-12-01', zurueckgegeben: '2026-11-30' },
      ] },
      { id: 'lv2', haftbriefe: [{ id: 'h3', art: 'erfuellung', bank: 'Bank C', betrag: '2000', gueltigBis: '2026-12-10' }] },
    ], '2026-12-14');
    expect(e.map((x) => [x.haftbrief.id, x.status])).toEqual([['h2', 'zurueckgegeben'], ['h3', 'abgelaufen'], ['h1', 'laeuftAb']]);
    const t = haftbriefTermine(e);
    expect(t.map((x) => x.uid)).toEqual(['haftbrief-h3@ausschreibung', 'haftbrief-h1@ausschreibung']);
    expect(t[1]!.titel).toBe('Haftbrief läuft ab: Haftrücklass 5.000,00 € (Bank A)');
  });
});
