/**
 * Einlesen ausgefüllter Excel-Angebote.
 *
 * Erkannt wird die Kopfzeile mit einer Spalte für die Positionsnummer
 * („Pos.-Nr.“, „Position“, „OZ“) und einer für den Einheitspreis („EP“,
 * „Einheitspreis“). Menge und Gesamtbetrag werden – falls vorhanden – für
 * die Rechenprüfung mitgelesen. Passt zum eigenen XLSX-Export.
 */
import ExcelJS from 'exceljs';
import { normalizeDecimal } from './util/decimal.js';

export interface TabellenZeile {
  nr: string;
  ep?: string;
  gb?: string;
  menge?: string;
}

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[\s.\-_]/g, '');

function zellwert(v: ExcelJS.CellValue): unknown {
  if (v && typeof v === 'object') {
    if ('result' in v) return (v as { result?: unknown }).result;
    if ('richText' in v) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
    if ('text' in v) return (v as { text: string }).text;
  }
  return v;
}

function zahl(v: unknown): string | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  if (typeof v === 'number') return normalizeDecimal(v);
  const s = String(v).trim().replace(/\s|€|EUR/gi, '');
  if (!s) return undefined;
  // Österreichisches Format 1.234,56 → 1234.56
  const t = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return /^-?\d+(\.\d+)?$/.test(t) ? normalizeDecimal(t) : undefined;
}

export async function tabelleAusXlsx(daten: Uint8Array): Promise<TabellenZeile[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(daten) as unknown as ArrayBuffer);
  for (const ws of wb.worksheets) {
    let spalten: { nr: number; ep: number; gb?: number; menge?: number } | undefined;
    const zeilen: TabellenZeile[] = [];
    ws.eachRow((row) => {
      const werte = (row.values as ExcelJS.CellValue[]).map(zellwert);
      if (!spalten) {
        const idx = (pred: (s: string) => boolean) => werte.findIndex((w) => pred(norm(w)));
        const nr = idx((s) => s === 'posnr' || s === 'position' || s === 'oz' || s === 'positionsnummer');
        const ep = idx((s) => s === 'ep' || s === 'einheitspreis' || s.startsWith('ep(') || s.startsWith('einheitspreis'));
        if (nr > 0 && ep > 0) {
          const gb = idx((s) => s === 'gb' || s === 'gesamtbetrag' || s === 'gesamtpreis' || s === 'pospreis');
          const menge = idx((s) => s === 'menge' || s === 'lvmenge');
          spalten = { nr, ep, gb: gb > 0 ? gb : undefined, menge: menge > 0 ? menge : undefined };
        }
        return;
      }
      const nr = String(werte[spalten.nr] ?? '').trim();
      // Positionsnummern: 6 Ziffern + Folgetext (+ MFV), z.B. 011202A
      if (!/^\d{6}[A-Z]?\d*$/.test(nr.replace(/\s/g, ''))) return;
      const z: TabellenZeile = {
        nr: nr.replace(/\s/g, ''),
        ep: zahl(werte[spalten.ep]),
        gb: spalten.gb ? zahl(werte[spalten.gb]) : undefined,
        menge: spalten.menge ? zahl(werte[spalten.menge]) : undefined,
      };
      // Grundtext- und Textzeilen ohne Zahlen überspringen
      if (z.ep !== undefined || z.gb !== undefined || z.menge !== undefined) zeilen.push(z);
    });
    if (spalten) return zeilen;
  }
  throw new Error('Keine Tabelle mit den Spalten „Pos.-Nr.“ und „EP“ gefunden.');
}
