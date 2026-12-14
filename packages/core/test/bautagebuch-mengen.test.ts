import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aufmassAnmerkungen, bautagebuchMengenOffen, bautagebuchMengenUebernehmen, blattAuswerten, importOnlv, neuesAufmassblatt, type Bautagebuch } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

describe('Mengen aus dem Bautagebuch', () => {
  it('übernimmt offene Mengen ins Aufmaßblatt und zeigt sie danach nicht mehr an', () => {
    const lv = importOnlv(fixture);
    const tb: Bautagebuch = { eintraege: [
      { id: 'e2', datum: '2026-12-02', personal: [], mengen: [{ id: 'm2', lvId: lv.id, position: '033301A1', menge: '4*3', text: 'Achse B' }] },
      { id: 'e1', datum: '2026-12-01', personal: [], mengen: [{ id: 'm1', lvId: lv.id, position: '033301A1', menge: '12.5' }, { id: 'mx', lvId: 'anderes', position: '033301A1', menge: '1' }] },
    ] };
    const offen = bautagebuchMengenOffen(tb, lv);
    expect(offen.map((m) => [m.id, m.datum])).toEqual([['m1', '2026-12-01'], ['m2', '2026-12-02']]);
    const b = neuesAufmassblatt(lv);
    expect(bautagebuchMengenUebernehmen(b, offen)).toBe(2);
    expect(b.zeilen[1]).toMatchObject({ position: '033301A1', formel: '4*3', text: 'Bautagebuch 02.12.2026: Achse B', bautagebuch: 'm2' });
    expect(blattAuswerten(lv, b).positionen['033301A1']!.original).toBe('24.500');
    expect(bautagebuchMengenOffen(tb, lv)).toEqual([]);
  });

  it('listet Blattanmerkungen und Prüfvermerke', () => {
    const lv = importOnlv(fixture);
    const b = neuesAufmassblatt(lv, { anmerkung: 'Skizze folgt', bauteil: 'EG' });
    b.zeilen.push({ id: 'z', position: '011202B', formel: '2', vermerk: 'nur 1 Stk sichtbar' });
    expect(aufmassAnmerkungen(lv)).toEqual([
      { blattNr: '0001', bauteil: 'EG', text: 'Skizze folgt', art: 'blatt' },
      { blattNr: '0001', bauteil: 'EG', position: '011202B', text: 'nur 1 Stk sichtbar', art: 'pruefvermerk' },
    ]);
  });
});
