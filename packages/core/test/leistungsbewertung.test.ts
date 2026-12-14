import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, leistungsbewertung, neueBlattZeile, neuesAufmassblatt, positionsSchluessel } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

describe('Leistungsbewertung und Auftragsentwicklung', () => {
  it('bewertet Leistung, Abgrenzung und Vorräte und rechnet den Endumsatz', () => {
    const lv = importOnlv(fixture);
    for (const k of allePositionen(lv)) {
      const key = positionsSchluessel(k.nr, k.pos.mfv);
      if (key === '011202B') Object.assign(k.pos, { menge: '10', einheitspreis: '100' });
      if (key === '033301A1') Object.assign(k.pos, { menge: '100', einheitspreis: '10' });
    }
    const b = neuesAufmassblatt(lv, { abgrenzung: true });
    b.zeilen.push(neueBlattZeile('033301A1', '20'));
    lv.controlling = {
      buchungen: [], stichtag: '2026-12-31', leistung: { '011202B': '4' },
      bewertung: {
        abgrenzung: [{ id: 'a', text: 'Regie Dezember', betrag: '50' }],
        vorraete: [{ id: 'v', text: 'Bewehrungsstahl', betrag: '150' }],
        auftragsentwicklung: [{ monat: '2027-02', betrag: '600' }, { monat: '2027-01', betrag: '700' }],
      },
    };
    const r = leistungsbewertung(lv);
    expect(r).toMatchObject({
      auftrag: '2000.00', abgerechnet: '400.00', abgrenzungBlaetter: '200.00', abgrenzungSonstige: '50.00', vorraete: '150.00',
      gesamt: '800.00', rueckstellung: '0.00', bereinigt: '800.00', leistungsgradProzent: '40.00', restumsatz: '1300.00', endumsatz: '2100.00', abweichung: '100.00',
    });
    expect(r.monate).toEqual([{ monat: '2027-01', betrag: '700.00', kumuliert: '1500.00' }, { monat: '2027-02', betrag: '600.00', kumuliert: '2100.00' }]);
  });
});
