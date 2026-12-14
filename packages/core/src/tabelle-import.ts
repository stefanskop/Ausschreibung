/**
 * LV aus einer Tabelle einlesen (Excel oder CSV), z.B. aus Fremdprogrammen oder selbst erstellten Listen.
 *
 * Erkannt wird eine Kopfzeile mit einer Nummernspalte („Pos.-Nr.“, „OZ“, „Position“, „Nr.“) und einer Textspalte
 * („Kurztext“, „Stichwort“, „Bezeichnung“, „Text“). Optional: „Langtext“, „Menge“, „EH“/„Einheit“, „EP“.
 *
 * Nummern:
 * - ÖNORM-Gliederung (auch mit Punkten): 2 Stellen = LG, 4 = ULG, 6 = Grundtext, 6 + Buchstabe (+ MFV) = Position
 * - sonst hierarchisch mit Punkten (z.B. „1.2.10“): erste Stufe LG, zweite ULG, die Positionen werden fortlaufend nummeriert
 * Zeilen ohne Nummer, aber mit Text, ergänzen den Langtext der vorigen Position (wie im eigenen Excel-Export).
 */
import ExcelJS from 'exceljs';
import { createLv } from './lv-ops.js';
import { newId, type Grundtextnummer, type Leistungsgruppe, type Leistungsverzeichnis, type Position, type Unterleistungsgruppe } from './model.js';
import { fromPlainText, toPlainText } from './richtext.js';
import { normalizeDecimal } from './util/decimal.js';

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[\s.\-_:]/g, '');
const pad2 = (n: number) => String(n).padStart(2, '0');

function zahl(v: unknown): string | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  if (typeof v === 'number') return normalizeDecimal(v);
  const s = String(v).trim().replace(/\s|€|EUR/gi, '');
  if (!s) return undefined;
  const t = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return /^-?\d+(\.\d+)?$/.test(t) ? normalizeDecimal(t) : undefined;
}

interface Spalten { nr: number; text: number; langtext?: number; menge?: number; eh?: number; ep?: number }

function kopfErkennen(werte: unknown[]): Spalten | undefined {
  const idx = (...namen: string[]) => werte.findIndex((w) => namen.includes(norm(w)));
  const nr = idx('posnr', 'oz', 'position', 'positionsnummer', 'nr', 'ordnungszahl', 'posnummer');
  const text = idx('kurztext', 'stichwort', 'bezeichnung', 'text', 'leistung', 'beschreibung');
  if (nr < 0 || text < 0) return undefined;
  const opt = (...n: string[]) => { const i = idx(...n); return i >= 0 ? i : undefined; };
  return { nr, text, langtext: opt('langtext'), menge: opt('menge', 'lvmenge', 'anzahl'), eh: opt('eh', 'einheit', 'me', 'mengeneinheit'), ep: opt('ep', 'einheitspreis') };
}

export interface TabellenImportErgebnis {
  lv: Leistungsverzeichnis;
  positionen: number;
  hinweise: string[];
}

/** Baut ein LV aus Tabellenzeilen (erste erkannte Kopfzeile bestimmt die Spalten) */
export function lvAusZeilen(zeilen: unknown[][], dateiname = 'tabelle'): TabellenImportErgebnis {
  let sp: Spalten | undefined;
  const lv = createLv({ lvBezeichnung: dateiname.replace(/\.[^.]+$/, '') });
  lv.quelle = { format: 'XLSX', dateiname };
  const hinweise: string[] = [];
  let lg: Leistungsgruppe | undefined, ulg: Unterleistungsgruppe | undefined, gt: Grundtextnummer | undefined, pos: Position | undefined;
  let positionen = 0;
  const lgHolen = (nr: string, titel?: string) => {
    let l = lv.leistungsgruppen.find((x) => x.nr === nr);
    if (!l) { l = { id: newId('lg'), nr, ueberschrift: titel ?? `Leistungsgruppe ${nr}`, ulgs: [] }; lv.leistungsgruppen.push(l); } else if (titel) l.ueberschrift = titel;
    lg = l; ulg = undefined; gt = undefined; pos = undefined;
    return l;
  };
  const ulgHolen = (nr: string, titel?: string) => {
    if (!lg) lgHolen('01');
    let u = lg!.ulgs.find((x) => x.nr === nr);
    if (!u) { u = { id: newId('ulg'), nr, ueberschrift: titel ?? `Unterleistungsgruppe ${nr}`, grundtexte: [] }; lg!.ulgs.push(u); } else if (titel) u.ueberschrift = titel;
    ulg = u; gt = undefined; pos = undefined;
    return u;
  };
  const gtHolen = (nr: string, text?: string) => {
    if (!ulg) ulgHolen('01');
    let g = ulg!.grundtexte.find((x) => x.nr === nr);
    if (!g) { g = { id: newId('gt'), nr, grundtext: { langtext: text ? fromPlainText(text) : [], herkunftskennzeichen: 'Z' }, positionen: [] }; ulg!.grundtexte.push(g); }
    gt = g; pos = undefined;
    return g;
  };
  const neuePos = (g: Grundtextnummer, ftnr: string, mfv: string, w: unknown[]) => {
    const text = String(w[sp!.text] ?? '').trim();
    const lang = sp!.langtext !== undefined ? String(w[sp!.langtext] ?? '').trim() : '';
    const eh = sp!.eh !== undefined ? String(w[sp!.eh] ?? '').trim() : '';
    const p: Position = {
      id: newId('pos'), typ: 'folgeposition', ftnr, mfv, stichwort: text || 'Position', herkunftskennzeichen: 'Z',
      einheit: eh || 'Stk', positionsart: 'normalposition', leistungsteil: '1',
      menge: (sp!.menge !== undefined ? zahl(w[sp!.menge]) : undefined) ?? '1',
      ...(sp!.ep !== undefined && zahl(w[sp!.ep]) !== undefined ? { einheitspreis: zahl(w[sp!.ep]) } : { nichtAngeboten: true }),
      ...(lang ? { langtext: fromPlainText(lang) } : {}),
    };
    if (!eh) hinweise.push(`${dateiname}: Position „${text}“ ohne Einheit, „Stk“ angenommen`);
    g.positionen.push(p);
    pos = p;
    positionen++;
  };
  let laufend = 0;

  for (const w of zeilen) {
    if (!sp) { sp = kopfErkennen(w); continue; }
    const roh = String(w[sp.nr] ?? '').trim();
    const text = String(w[sp.text] ?? '').trim();
    const eh = sp.eh !== undefined ? String(w[sp.eh] ?? '').trim() : '';
    if (!roh) {
      // Fortsetzung des Langtextes
      if (text && pos && !eh) pos.langtext = fromPlainText([toPlainText(pos.langtext), text].filter(Boolean).join('\n'));
      continue;
    }
    const ohnePunkte = roh.replace(/[\s.]/g, '').toUpperCase();
    // ÖNORM-Nummer: ohne Punkte oder mit zweistelligen Stufen (01.12.02A)
    const teileRoh = roh.split('.').map((t) => t.trim());
    const oenorm = teileRoh.length === 1 || teileRoh.every((t, i) => (i === teileRoh.length - 1 ? /^\d{2}[A-Za-z]?\d*$/ : /^\d{2}$/).test(t));
    const m = oenorm ? /^(\d{2})(\d{2})?(\d{2})?([A-Z])?(\d*)$/.exec(ohnePunkte) : null;
    if (m && !(m[4] === undefined && m[3] !== undefined && eh)) {
      const [, l, u, g, ft, mfv] = m;
      if (!u) { lgHolen(l!, text || undefined); continue; }
      if (lg?.nr !== l) lgHolen(l!);
      if (!g) { ulgHolen(u, text || undefined); continue; }
      if (ulg?.nr !== u) ulgHolen(u);
      if (!ft) { gtHolen(g, text); continue; }
      const gg = gt?.nr === g ? gt : gtHolen(g);
      neuePos(gg, ft, mfv ?? '', w);
      continue;
    }
    // Hierarchische Ordnungszahl (z.B. 1.2.10)
    const teile = roh.split('.').map((t) => t.trim()).filter(Boolean);
    if (teile.length === 1 && !eh) { lgHolen(pad2(Number(teile[0]) || lv.leistungsgruppen.length + 1).slice(-2), text || undefined); continue; }
    if (teile.length === 2 && !eh) { if (lg?.nr !== pad2(Number(teile[0]) || 1)) lgHolen(pad2(Number(teile[0]) || 1)); ulgHolen(pad2(Number(teile[1]) || 1).slice(-2), text || undefined); continue; }
    if (teile.length >= 2) {
      const l = pad2(Number(teile[0]) || 1).slice(-2);
      if (lg?.nr !== l) lgHolen(l);
      if (teile.length >= 3) { const u = pad2(Number(teile[1]) || 1).slice(-2); if (ulg?.nr !== u) ulgHolen(u); } else if (!ulg) ulgHolen('01');
    } else if (!ulg) ulgHolen('01');
    laufend = Math.max(laufend, ...ulg!.grundtexte.map((x) => Number(x.nr) || 0)) + 1;
    if (laufend > 99) { hinweise.push(`${dateiname}: mehr als 99 Positionen in ULG ${lg!.nr}${ulg!.nr}`); laufend = 99; }
    neuePos(gtHolen(pad2(laufend)), 'A', '', w);
    laufend = 0;
  }
  if (!sp) throw new Error('Keine Kopfzeile mit den Spalten „Pos.-Nr.“ (oder „OZ“) und „Kurztext“ gefunden.');
  if (!positionen) throw new Error('Die Tabelle enthält keine Positionen.');
  lv.leistungsgruppen.sort((a, b) => a.nr.localeCompare(b.nr));
  return { lv, positionen, hinweise: [...new Set(hinweise)].slice(0, 20) };
}

function zellwert(v: ExcelJS.CellValue): unknown {
  if (v && typeof v === 'object') {
    if ('result' in v) return (v as { result?: unknown }).result;
    if ('richText' in v) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
    if ('text' in v) return (v as { text: string }).text;
  }
  return v;
}

/** Alle Zeilen des ersten Tabellenblatts */
export async function zeilenAusXlsx(daten: Uint8Array): Promise<unknown[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(daten) as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Die Datei enthält kein Tabellenblatt.');
  const zeilen: unknown[][] = [];
  ws.eachRow((row) => { zeilen.push((row.values as ExcelJS.CellValue[]).map(zellwert)); });
  return zeilen;
}

export async function lvAusXlsx(daten: Uint8Array, dateiname = 'tabelle.xlsx'): Promise<TabellenImportErgebnis> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(daten) as unknown as ArrayBuffer);
  let letzterFehler: Error | undefined;
  for (const ws of wb.worksheets) {
    const zeilen: unknown[][] = [];
    ws.eachRow((row) => { zeilen.push((row.values as ExcelJS.CellValue[]).map(zellwert)); });
    try { return lvAusZeilen(zeilen, dateiname); } catch (e) { letzterFehler = e as Error; }
  }
  throw letzterFehler ?? new Error('Die Datei enthält kein Tabellenblatt.');
}

/** CSV (Trennzeichen ; , oder Tab, Anführungszeichen erlaubt) in Zeilen zerlegen */
export function csvZeilen(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const erste = t.split(/\r?\n/, 1)[0] ?? '';
  const trenn = [';', '\t', ','].sort((a, b) => erste.split(b).length - erste.split(a).length)[0]!;
  const out: string[][] = [];
  let zeile: string[] = [], feld = '', inQ = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (inQ) {
      if (c === '"') { if (t[i + 1] === '"') { feld += '"'; i++; } else inQ = false; } else feld += c;
    } else if (c === '"') inQ = true;
    else if (c === trenn) { zeile.push(feld); feld = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      zeile.push(feld); out.push(zeile); zeile = []; feld = '';
    } else feld += c;
  }
  if (feld || zeile.length) { zeile.push(feld); out.push(zeile); }
  return out;
}

export function lvAusCsv(text: string, dateiname = 'tabelle.csv'): TabellenImportErgebnis {
  return lvAusZeilen(csvZeilen(text), dateiname);
}
