/**
 * Ausgaben der Unternehmerseite: Nachunternehmer-Preisspiegel, Stundenvorgabe, Soll-Ist-Vergleich, Angebotsbuch (Excel).
 */
import ExcelJS from 'exceljs';
import type { Leistungsverzeichnis } from '../model.js';
import {
  ANGEBOTS_STATUS, angebotsStatistik, controllingAuswerten, KOSTEN_ARTEN, NU_STATUS, nuPreisspiegel, stundenvorgabe,
  type AngebotsbuchEintrag, type KostenArt,
} from '../unternehmer.js';

const n = (v?: string) => (v === undefined || v === '' ? null : Number(v));
const titel = (lv: Leistungsverzeichnis) => [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
const fett = (r: ExcelJS.Row) => { r.font = { bold: true }; };

export async function exportNuPreisspiegelXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const s = nuPreisspiegel(lv);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('NU-Preisspiegel', { views: [{ state: 'frozen', ySplit: 3, xSplit: 2 }] });
  ws.addRow([`Nachunternehmer-Preisspiegel: ${titel(lv)}`]).font = { bold: true, size: 13 };
  ws.addRow(['', '', '', '', 'Eigen', ...s.anfragen.map((a) => `${NU_STATUS[a.status]}${a.rang ? ` · Rang ${a.rang}` : ''}`)]);
  fett(ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'EP', ...s.anfragen.map((a) => a.firma)]));
  for (const z of s.zeilen) {
    const r = ws.addRow([z.key, z.stichwort, z.einheit, n(z.menge), n(z.eigen), ...s.anfragen.map((a) => n(z.preise[a.id]))]);
    if (z.bester) { const i = s.anfragen.findIndex((a) => a.id === z.bester); r.getCell(6 + i).font = { bold: true, color: { argb: 'FF15803D' } }; }
  }
  fett(ws.addRow(['', 'Summe (Menge × EP)', '', '', null, ...s.anfragen.map((a) => n(a.summe))]));
  ws.addRow(['', 'fehlende Preise', '', '', null, ...s.anfragen.map((a) => a.fehlend)]);
  ws.columns = [{ width: 13 }, { width: 44 }, { width: 6 }, { width: 11 }, ...Array(s.anfragen.length + 1).fill({ width: 15 })];
  ws.getColumn(4).numFmt = '#,##0.000';
  for (let c = 5; c <= 5 + s.anfragen.length; c++) ws.getColumn(c).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportStundenvorgabeXlsx(lv: Leistungsverzeichnis, o: { basis?: 'lv' | 'leistung' } = {}): Promise<Buffer> {
  const sv = stundenvorgabe(lv, o);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Stundenvorgabe', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`Stundenvorgabe: ${titel(lv)}`]).font = { bold: true, size: 13 };
  ws.addRow([o.basis === 'leistung' ? 'Mengen: Leistungsstand' : 'Mengen: LV-Mengen', `Partie ${sv.partie} AK, ${sv.stundenProTag} h/Tag`]);
  fett(ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'Std/EH', 'Stunden']));
  let lg: string | undefined;
  for (const z of sv.zeilen) {
    if (z.lg !== lg) {
      if (lg !== undefined) { const s = sv.jeLg.find((x) => x.lg === lg); fett(ws.addRow(['', `Summe LG ${lg}`, '', null, null, n(s?.stunden)])); }
      lg = z.lg;
    }
    ws.addRow([z.key, z.stichwort, z.einheit, n(z.menge), n(z.aufwandswert), n(z.stunden)]);
  }
  if (lg !== undefined) { const s = sv.jeLg.find((x) => x.lg === lg); fett(ws.addRow(['', `Summe LG ${lg}`, '', null, null, n(s?.stunden)])); }
  fett(ws.addRow(['', 'Gesamtstunden', '', null, null, n(sv.stunden)]));
  if (sv.arbeitstage) ws.addRow(['', 'Arbeitstage der Partie', '', null, null, n(sv.arbeitstage)]);
  ws.columns = [{ width: 13 }, { width: 46 }, { width: 6 }, { width: 12 }, { width: 10 }, { width: 12 }];
  ws.getColumn(4).numFmt = '#,##0.000';
  ws.getColumn(5).numFmt = '#,##0.0000';
  ws.getColumn(6).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportControllingXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const c = controllingAuswerten(lv);
  const arten = Object.keys(KOSTEN_ARTEN) as KostenArt[];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Soll-Ist', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`Soll-Ist-Vergleich: ${titel(lv)}${lv.controlling?.stichtag ? ` · Stichtag ${lv.controlling.stichtag.split('-').reverse().join('.')}` : ''}`]).font = { bold: true, size: 13 };
  ws.addRow(['', '', '', 'Stunden', '', ...arten.flatMap((a) => [KOSTEN_ARTEN[a], '']), 'Kosten gesamt', '', '', '']);
  fett(ws.addRow(['LG', 'Bezeichnung', 'Leistung', 'Soll', 'Ist', ...arten.flatMap(() => ['Soll', 'Ist']), 'Soll', 'Ist', 'Abweichung', 'Ergebnis', 'Restaufwand', 'Prognose Kosten', 'Prognose Ergebnis']));
  const zeile = (z: (typeof c.zeilen)[number], b = false) => {
    const r = ws.addRow([z.lg, z.titel, n(z.leistung), n(z.sollStunden), n(z.istStunden), ...arten.flatMap((a) => [n(z.soll[a]), n(z.ist[a])]), n(z.soll.gesamt), n(z.ist.gesamt), n(z.abweichung), n(z.ergebnis), n(z.restaufwand), n(z.prognoseKosten), n(z.prognoseErgebnis)]);
    if (b) fett(r);
  };
  for (const z of c.zeilen) zeile(z);
  zeile(c.summe, true);
  if (c.ohneKalkulation) ws.addRow([`${c.ohneKalkulation} Positionen mit Leistung ohne Kalkulation (kein Soll)`]);
  ws.columns = [{ width: 6 }, { width: 32 }, ...Array(5 + arten.length * 2 + 2).fill({ width: 13 })];
  for (let i = 3; i <= 5 + arten.length * 2 + 4; i++) ws.getColumn(i).numFmt = '#,##0.00';
  const ib = wb.addWorksheet('Ist-Buchungen');
  fett(ib.addRow(['Datum', 'Art', 'LG', 'Betrag', 'Stunden', 'Text', 'Beleg']));
  for (const b of lv.controlling?.buchungen ?? []) ib.addRow([b.datum, KOSTEN_ARTEN[b.art], b.lg, n(b.betrag), n(b.stunden), b.text, b.beleg]);
  ib.columns = [{ width: 11 }, { width: 14 }, { width: 6 }, { width: 13 }, { width: 10 }, { width: 40 }, { width: 14 }];
  ib.getColumn(4).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportAngebotsbuchXlsx(eintraege: AngebotsbuchEintrag[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Angebotsbuch', { views: [{ state: 'frozen', ySplit: 1 }] });
  fett(ws.addRow(['Nr.', 'Vorhaben', 'LV', 'Auftraggeber', 'Abgabe', 'Bindefrist', 'Status', 'Summe netto', 'Bestbieter', 'Abstand %', 'Rang', 'Bearbeiter', 'Anmerkung']));
  for (const e of eintraege) ws.addRow([e.nr, e.vorhaben, [e.lvCode, e.bezeichnung].filter(Boolean).join(' '), e.auftraggeber, e.abgabeAm, e.bindefrist, ANGEBOTS_STATUS[e.status], n(e.summe), n(e.bestbieterSumme), n(e.abstandProzent), e.rang, e.bearbeiter, e.anmerkung]);
  ws.columns = [{ width: 8 }, { width: 30 }, { width: 30 }, { width: 24 }, { width: 11 }, { width: 11 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 10 }, { width: 6 }, { width: 14 }, { width: 30 }];
  for (const c of [8, 9]) ws.getColumn(c).numFmt = '#,##0.00';
  ws.getColumn(10).numFmt = '0.00';
  const st = angebotsStatistik(eintraege);
  const s = wb.addWorksheet('Statistik');
  fett(s.addRow(['Status', 'Anzahl', 'Summe netto']));
  for (const [k, v] of Object.entries(st.jeStatus)) s.addRow([ANGEBOTS_STATUS[k as keyof typeof ANGEBOTS_STATUS], v.anzahl, n(v.summe)]);
  if (st.trefferquote) s.addRow(['Trefferquote %', n(st.trefferquote)]);
  s.columns = [{ width: 20 }, { width: 10 }, { width: 16 }];
  s.getColumn(3).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
