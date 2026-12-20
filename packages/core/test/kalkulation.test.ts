import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, exportOnlv, hatPreisanteile, importOnlv, kalkulationUebernehmen, leereKalkulation, mittellohn,
  neueKomponente, positionsPreis, preisanteileEinschalten,
} from '../src/index.js';

import ExcelJS from 'exceljs';
import { exportKalkulationXlsx } from '../src/export/kalkulation.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

describe('Kalkulation nach ÖNORM B 2061', () => {
  const g = leereKalkulation().grundlagen;

  it('berechnet den Mittellohnpreis (K3/K6)', () => {
    const m = mittellohn(g);
    // (22 + 3×19,50 + 16,50) / 5 = 19,40; +10 % = 21,34; +95 % LNK = 41,613; +14 % = 47,43882
    expect(m).toMatchObject({ anzahl: '5.00', mittellohn: '19.4000', mittellohnkosten: '41.6130', gesamtzuschlagLohn: '14.00', gesamtzuschlagSonstiges: '12.00', mittellohnpreis: '47.44' });
  });

  it('kalkuliert eine Position (K7) mit Lohn und Sonstiges', () => {
    const r = positionsPreis(g, {
      aufwandswert: '0.5',
      komponenten: [
        neueKomponente('material', { bezeichnung: 'Fliesen', menge: '1.05', einheit: 'm2', preis: '20' }),
        neueKomponente('geraet', { bezeichnung: 'Schneider', menge: '0.1', einheit: 'h', preis: '50', zuschlagProzent: '0' }),
      ],
    });
    expect(r).toMatchObject({ lohn: '23.72', sonstiges: '28.52', ep: '52.24', kostenSonstiges: '26.0000' });
    expect(r.jeArt.material).toBe('21.0000');
    expect(r.komponenten.map((k) => k.zuschlagProzent)).toEqual(['12.00', '0.00']);
  });

  it('übernimmt die Preise ins LV, mit Preisanteilen nur wenn vorgesehen', () => {
    const lv = importOnlv(fixture);
    const pos = [...allePositionen(lv)].find((k) => k.pos.einheit)!.pos;
    lv.kalkulation = leereKalkulation();
    lv.kalkulation.positionen[pos.id] = { aufwandswert: '1', komponenten: [neueKomponente('material', { menge: '2', preis: '10' })] };
    expect(hatPreisanteile(lv)).toBe(false);
    expect(kalkulationUebernehmen(lv)).toEqual({ positionen: 1, mitPreisanteilen: false });
    expect(pos.einheitspreis).toBe('69.84'); // 47,44 + 22,40
    expect(pos.preisanteilLohn).toBeUndefined();

    preisanteileEinschalten(lv);
    expect(hatPreisanteile(lv)).toBe(true);
    kalkulationUebernehmen(lv);
    expect([pos.preisanteilLohn, pos.preisanteilSonstiges]).toEqual(['47.44', '22.40']);
    lv.art = 'angebots-lv';
    const xml = exportOnlv(lv);
    expect(xml).toContain('preisanteil1bez');
    const wieder = importOnlv(xml);
    const nr = [...allePositionen(lv)].find((x) => x.pos === pos)!.nr;
    const p2 = [...allePositionen(wieder)].find((k) => k.nr === nr && k.pos.mfv === pos.mfv)!.pos;
    expect([p2.einheitspreis, p2.preisanteilLohn, p2.preisanteilSonstiges]).toEqual(['69.84', '47.44', '22.40']);
  });

  it('erstellt die K-Blätter als Excel', async () => {
    const lv = importOnlv(fixture);
    const pos = [...allePositionen(lv)].find((k) => k.pos.einheit)!.pos;
    lv.kalkulation = leereKalkulation();
    lv.kalkulation.positionen[pos.id] = { aufwandswert: '1', komponenten: [neueKomponente('material', { bezeichnung: 'Beton', menge: '2', preis: '10' })] };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await exportKalkulationXlsx(lv)) as unknown as ArrayBuffer);
    expect(wb.worksheets.filter((w) => w.state === 'visible').map((w) => w.name)).toEqual(['K3 Mittellohnpreis', 'K6 Gesamtzuschlag', 'K7 Preisermittlung']);
    const k7 = wb.getWorksheet('K7 Preisermittlung')!;
    expect(k7.getRow(5).getCell(13).value).toBe(69.84);
    expect(String(k7.getRow(6).getCell(2).value)).toContain('Material: Beton');
  });
});
