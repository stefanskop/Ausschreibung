/** BIM-Bauteilliste mit Mengen und zugeordneten Positionen als Excel */
import ExcelJS from 'exceljs';
import { bimMengenarten, bimZuordnungen, type BimRegel } from '../bim/zuordnung.js';
import { KLASSEN_TEXT, grundKlasse, type BimModell } from '../bim/ifc.js';

export async function exportBimXlsx(m: BimModell, regeln: BimRegel[] = []): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bauteile', { views: [{ state: 'frozen', ySplit: 1 }] });
  const mengen = bimMengenarten(m.elemente).map((x) => x.name);
  const zu = bimZuordnungen(m, regeln);
  ws.columns = [
    { header: 'GlobalId', key: 'gid', width: 24 },
    { header: 'Klasse', key: 'klasse', width: 18 },
    { header: 'Bauteil', key: 'art', width: 16 },
    { header: 'Name', key: 'name', width: 20 },
    { header: 'Typ', key: 'typ', width: 34 },
    { header: 'Geschoß', key: 'geschoss', width: 16 },
    { header: 'Material', key: 'material', width: 30 },
    { header: 'Positionen', key: 'pos', width: 16 },
    ...mengen.map((n) => ({ header: n, key: `m:${n}`, width: Math.max(10, Math.min(28, n.length + 2)), style: { numFmt: '#,##0.000' } })),
  ];
  for (const e of m.elemente) {
    const row: Record<string, unknown> = {
      gid: e.gid, klasse: e.klasse, art: KLASSEN_TEXT[grundKlasse(e.klasse)] ?? '', name: e.name, typ: e.typ, geschoss: e.geschoss, material: e.material,
      pos: (zu.get(e.gid) ?? []).join(', '),
    };
    for (const n of mengen) row[`m:${n}`] = e.mengen[n]?.wert;
    ws.addRow(row);
  }
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
