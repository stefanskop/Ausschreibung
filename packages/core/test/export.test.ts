import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { allePositionen, importOnlv } from '../src/index.js';
import { exportXlsx } from '../src/export/xlsx.js';
import { exportPdf } from '../src/export/pdf.js';

const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
[...allePositionen(lv)][1]!.pos.einheitspreis = '12.34';

describe('XLSX-Export', () => {
  it('erzeugt LV- und Zusammenstellungs-Blatt mit Formeln', async () => {
    const buf = await exportXlsx(lv);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('LV')!;
    const rows: string[] = [];
    ws.eachRow((r) => rows.push(String(r.getCell(2).value ?? '')));
    expect(rows).toEqual(expect.arrayContaining(['01', '0112', '011202A', '011202B', '011240', '033301A1']));
    const posRow = ws.getRows(1, ws.rowCount)!.find((r) => r.getCell(2).value === '011202B')!;
    expect(posRow.getCell(5).value).toBe(3.5);
    expect(posRow.getCell(7).value).toBe(12.34);
    expect((posRow.getCell(8).value as { formula: string }).formula).toMatch(/^ROUND\(E\d+\*G\d+,2\)$/);
    expect(wb.getWorksheet('Zusammenstellung')).toBeDefined();
  });
});

describe('PDF-Export', () => {
  it('erzeugt ein PDF', async () => {
    const buf = await exportPdf(lv, { mitPreisen: true });
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(buf.length).toBeGreaterThan(5000);
  }, 20000);
});
