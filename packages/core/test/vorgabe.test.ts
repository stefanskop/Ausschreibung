import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportStundenvorgabeXlsx, exportVorgabeLvPdf, exportVorgabescheinePdf } from '../src/export/unternehmer.js';
import { allePositionen, importOnlv, leereKalkulation, neueBlattZeile, neuesAufmassblatt, positionsSchluessel, stundenvorgabeBlaetter } from '../src/index.js';
import ExcelJS from 'exceljs';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';

function lv() {
  const l = importOnlv(fixture);
  l.kalkulation = leereKalkulation();
  for (const k of allePositionen(l)) if (positionsSchluessel(k.nr, k.pos.mfv) === P1) l.kalkulation.positionen[k.pos.id] = { aufwandswert: '1.5', komponenten: [] };
  const b1 = neuesAufmassblatt(l, { bezeichnung: 'Versuche', bauteil: 'EG' });
  b1.zeilen.push(neueBlattZeile(P1, '2'), { ...neueBlattZeile(P1, '4'), korrektur: '3' }, neueBlattZeile(P2, '10'));
  const b2 = neuesAufmassblatt(l, { bauteil: 'OG' });
  b2.zeilen.push({ ...neueBlattZeile(P1, '5'), gestrichen: true });
  return l;
}

describe('Stundenvorgabe nach Aufmaßblättern', () => {
  it('rechnet geprüfte Blattmengen × Aufwandswert und meldet Positionen ohne Aufwandswert', () => {
    const s = stundenvorgabeBlaetter(lv());
    expect(s.blaetter).toHaveLength(2);
    expect(s.blaetter[0]).toMatchObject({ nr: '0001', stunden: '7.50', ohneAufwandswert: [P2] });
    expect(s.blaetter[0]!.zeilen).toEqual([expect.objectContaining({ key: P1, menge: '5.000', stunden: '7.50' })]);
    expect(s.blaetter[1]).toMatchObject({ stunden: '0.00', zeilen: [] });
    expect(s.stunden).toBe('7.50');
  });

  it('erzeugt Vorgabescheine, Vorgabe-LV und das Excel-Blatt', async () => {
    const l = lv();
    for (const b of [await exportVorgabescheinePdf(l), await exportVorgabeLvPdf(l)]) expect(b.subarray(0, 5).toString()).toBe('%PDF-');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await exportStundenvorgabeXlsx(l)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('nach Aufmaßblättern')!;
    const werte = ws.getSheetValues().flat().map(String);
    expect(werte).toContain('Blatt 0001');
    expect(werte).toContain('Gesamtstunden aller Blätter');
  });
});
