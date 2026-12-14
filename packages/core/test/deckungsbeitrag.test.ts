import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportDeckungsbeitragXlsx } from '../src/export/unternehmer.js';
import { allePositionen, deckungsbeitraege, importOnlv, positionsSchluessel } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';

function lv() {
  const l = importOnlv(fixture);
  const id: Record<string, string> = {};
  for (const k of allePositionen(l)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    id[key] = k.pos.id;
    if (key === P1) k.pos.menge = '10';
    if (key === P2) k.pos.menge = '100';
  }
  l.kalkulation = {
    grundlagen: { arbeitskraefte: [], zuschlagLohn: {}, zuschlagSonstiges: {} },
    positionen: {
      [id[P1]!]: { komponenten: [{ id: 'a', art: 'sonstiges', bezeichnung: 'Baustelleneinrichtung', menge: '1', preis: '100' }] },
      [id[P2]!]: { komponenten: [{ id: 'b', art: 'material', bezeichnung: 'Beton', menge: '1', preis: '10' }] },
    },
    umlagen: [{ id: 'u', bezeichnung: 'BE umlegen', quellen: [id[P1]!], anteilProzent: '100', basis: 'gesamt' }],
  };
  l.controlling = { buchungen: [], leistung: { [P2]: '50' } };
  return l;
}

describe('Deckungsbeiträge und Umlageverfolgung', () => {
  it('rechnet DB je Position und den Rückstellungsbetrag aus Umlagen', () => {
    const d = deckungsbeitraege(lv());
    const z2 = d.zeilen.find((z) => z.key === P2)!;
    expect(z2).toMatchObject({ ep: '20.00', kosten: '10.00', db: '10.00', dbProzent: '50.00', epKalkuliert: '10.00', umlage: '10.00', umlageLeistung: '500.00' });
    expect(d.zeilen.find((z) => z.key === P1)).toMatchObject({ ep: '0.00', db: '-100.00', umlage: '-100.00', umlageLeistung: '0.00' });
    expect(d).toMatchObject({ auftrag: '2000.00', kosten: '2000.00', db: '0.00', leistung: '1000.00', rueckstellung: '500.00', leistungBereinigt: '500.00' });
  });

  it('nimmt den EP des LV, wenn vorhanden, und exportiert nach Excel', async () => {
    const l = lv();
    for (const k of allePositionen(l)) if (positionsSchluessel(k.nr, k.pos.mfv) === P2) k.pos.einheitspreis = '25';
    expect(deckungsbeitraege(l).zeilen.find((z) => z.key === P2)).toMatchObject({ ep: '25.00', db: '15.00', dbAuftrag: '1500.00' });
    expect((await exportDeckungsbeitragXlsx(l)).subarray(0, 2).toString()).toBe('PK');
  });
});
