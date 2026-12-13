/**
 * Excel-Export (XLSX) eines LV: Blatt "LV" (Kurz-LV mit Preisspalten,
 * Formeln für Gesamtbetrag und Summen) und Blatt "Zusammenstellung".
 *
 * Aufbau orientiert sich an üblichen Preisspiegel-/Angebots-Exceltabellen
 * österreichischer AVA-Programme (Gr. | Pos.-Nr. | Kurztext | PZ | Menge | EH | EP | GB).
 */
import ExcelJS from 'exceljs';
import type { Leistungsverzeichnis } from '../model.js';
import { toPlainText } from '../richtext.js';
import { zaehltZurSumme } from '../calc.js';
import { positionsnummer } from '../model.js';
import { normalizeDecimal } from '../util/decimal.js';

export interface XlsxExportOptions {
  /** Langtexte als eigene Zeile unter der Position ausgeben */
  mitLangtext?: boolean;
  ustProzent?: number;
}

const PZ_KUERZEL: Record<string, string> = {
  normalposition: '',
  eventualposition: 'E',
  wahlposition: 'W',
  grundposition: 'G',
};

export async function exportXlsx(lv: Leistungsverzeichnis, opts: XlsxExportOptions = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  wb.created = new Date();

  const ws = wb.addWorksheet('LV', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [
    { key: 'gr', width: 5 },
    { key: 'nr', width: 12 },
    { key: 'text', width: 60 },
    { key: 'pz', width: 5 },
    { key: 'menge', width: 12 },
    { key: 'eh', width: 6 },
    { key: 'ep', width: 13 },
    { key: 'gb', width: 15 },
    // Hilfsspalte: 1 = zählt zur Summe (Eventual-/Wahlpositionen nicht)
    { key: 'sum', width: 4, hidden: true },
  ];

  ws.mergeCells('A1:H1');
  ws.getCell('A1').value = lv.kenndaten.vorhaben ?? '';
  ws.getCell('A1').font = { bold: true, size: 13 };
  ws.mergeCells('A2:H2');
  ws.getCell('A2').value = [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ');
  ws.getCell('A2').font = { bold: true };

  const header = ws.getRow(4);
  header.values = ['Gr.', 'Pos.-Nr.', 'Kurztext', 'PZ', 'Menge', 'EH', 'EP', 'Gesamtbetrag'];
  header.font = { bold: true };
  header.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
    c.border = { bottom: { style: 'thin' } };
  });

  const numFmtMenge = '#,##0.00';
  const numFmtEur = '#,##0.00';
  const lgSummenZellen: { nr: string; titel: string; ref: string }[] = [];

  for (const lg of lv.leistungsgruppen) {
    const lgRow = ws.addRow({ gr: 'LG', nr: lg.nr, text: lg.ueberschrift });
    lgRow.font = { bold: true, size: 12 };
    const lgStart = lgRow.number;
    for (const ulg of lg.ulgs) {
      const ulgRow = ws.addRow({ gr: 'ULG', nr: `${lg.nr}${ulg.nr}`, text: ulg.ueberschrift });
      ulgRow.font = { bold: true };
      for (const gt of ulg.grundtexte) {
        if (gt.grundtext?.langtext?.length) {
          const t = toPlainText(gt.grundtext.langtext);
          const r = ws.addRow({ gr: 'GT', nr: `${lg.nr}${ulg.nr}${gt.nr}`, text: opts.mitLangtext ? t : firstLine(t) });
          r.font = { italic: true, color: { argb: 'FF4B5563' } };
          r.getCell('text').alignment = { wrapText: true, vertical: 'top' };
        }
        for (const pos of gt.positionen) {
          const nr = positionsnummer(lg, ulg, gt, pos) + (pos.mfv ?? '');
          const istMenge = pos.einheit !== undefined;
          const menge = normalizeDecimal(pos.menge);
          const ep = normalizeDecimal(pos.einheitspreis);
          const row = ws.addRow({
            gr: istMenge ? '' : '--',
            nr,
            text: pos.stichwort ?? [pos.stichwortKurz, pos.stichwortLuecke].filter(Boolean).join(' '),
            pz: PZ_KUERZEL[pos.positionsart ?? 'normalposition'] ?? pos.positionsart,
            menge: menge !== undefined ? Number(menge) : undefined,
            eh: pos.einheit,
            ep: ep !== undefined ? Number(ep) : undefined,
          });
          row.getCell('menge').numFmt = numFmtMenge;
          row.getCell('ep').numFmt = numFmtEur;
          row.getCell('gb').numFmt = numFmtEur;
          if (istMenge) {
            const r = row.number;
            row.getCell('gb').value = { formula: `ROUND(E${r}*G${r},2)` };
            if (zaehltZurSumme(pos)) row.getCell('sum').value = 1;
            else row.getCell('gb').font = { italic: true, color: { argb: 'FF6B7280' } };
            // Bieter darf EP eintragen
            row.getCell('ep').protection = { locked: false };
            row.getCell('ep').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
          }
          if (opts.mitLangtext && pos.langtext?.length) {
            const lt = ws.addRow({ text: toPlainText(pos.langtext) });
            lt.getCell('text').alignment = { wrapText: true, vertical: 'top' };
            lt.font = { size: 9, color: { argb: 'FF374151' } };
          }
        }
      }
    }
    const sumRow = ws.addRow({ text: `Summe LG ${lg.nr} ${lg.ueberschrift ?? ''}` });
    sumRow.font = { bold: true };
    const lgEnd = sumRow.number - 1;
    sumRow.getCell('gb').value = { formula: `SUMIF(I${lgStart}:I${lgEnd},1,H${lgStart}:H${lgEnd})` };
    sumRow.getCell('gb').numFmt = numFmtEur;
    sumRow.getCell('gb').border = { top: { style: 'thin' } };
    lgSummenZellen.push({ nr: lg.nr, titel: lg.ueberschrift ?? '', ref: `LV!H${sumRow.number}` });
    ws.addRow({});
  }

  // Zusammenstellung
  const zs = wb.addWorksheet('Zusammenstellung');
  zs.columns = [{ width: 8 }, { width: 50 }, { width: 18 }];
  zs.addRow(['LG', 'Bezeichnung', 'Summe']).font = { bold: true };
  const first = 2;
  for (const s of lgSummenZellen) {
    const r = zs.addRow([s.nr, s.titel]);
    r.getCell(3).value = { formula: s.ref };
    r.getCell(3).numFmt = numFmtEur;
  }
  const last = zs.rowCount;
  const ust = opts.ustProzent ?? 20;
  const ls = zs.addRow(['', 'Leistungssumme']);
  ls.getCell(3).value = { formula: `SUM(C${first}:C${last})` };
  const nlp = zs.addRow(['', 'Nachlass in %', 0]);
  nlp.getCell(3).protection = { locked: false };
  nlp.getCell(3).numFmt = '0.000';
  const nl = zs.addRow(['', 'Nachlass']);
  nl.getCell(3).value = { formula: `-ROUND(C${ls.number}*C${nlp.number}/100,2)` };
  const netto = zs.addRow(['', 'Gesamtpreis netto']);
  netto.getCell(3).value = { formula: `C${ls.number}+C${nl.number}` };
  const u = zs.addRow(['', `Umsatzsteuer ${ust} %`]);
  u.getCell(3).value = { formula: `ROUND(C${netto.number}*${ust}/100,2)` };
  const brutto = zs.addRow(['', 'Angebotspreis brutto']);
  brutto.getCell(3).value = { formula: `C${netto.number}+C${u.number}` };
  for (const r of [ls, nl, netto, u, brutto]) r.getCell(3).numFmt = numFmtEur;
  for (const r of [ls, netto, brutto]) r.font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}

function firstLine(t: string): string {
  const l = t.split('\n')[0] ?? '';
  return l.length > 120 ? `${l.slice(0, 117)}...` : l;
}
