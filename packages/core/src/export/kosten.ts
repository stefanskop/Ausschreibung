/**
 * Kostenplan, Kostenverfolgung und festgeschriebene Kostenstände eines Projekts als Excel-Arbeitsmappe.
 * Das Blatt „Kostenplan“ lässt sich wieder einlesen (KG | Bezeichnung | Menge | EH | Kennwert | Betrag).
 */
import ExcelJS from 'exceljs';
import { eintragsBetrag, KOSTENGRUPPEN, kostenplanSummen, type Kostenplan, type Kostenverfolgung } from '../kosten.js';

const EUR = '#,##0.00';
const n = (v?: string) => (v === undefined || v === '' ? undefined : Number(v));

export async function exportKostenXlsx(titel: string, plan: Kostenplan, verfolgung?: Kostenverfolgung): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';

  const kp = wb.addWorksheet('Kostenplan', { views: [{ state: 'frozen', ySplit: 3 }] });
  kp.columns = [{ width: 8 }, { width: 46 }, { width: 12 }, { width: 10 }, { width: 14 }, { width: 16 }];
  kp.getCell('A1').value = `Kostenplan – ${titel}`;
  kp.getCell('A1').font = { bold: true, size: 13 };
  kp.getCell('A2').value = [plan.stufe, plan.stand && `Stand ${plan.stand.split('-').reverse().join('.')}`, plan.bgf && `BGF ${plan.bgf} m²`].filter(Boolean).join(' · ');
  kp.addRow(['KG', 'Bezeichnung', 'Menge', 'EH', 'Kennwert', 'Betrag']).font = { bold: true };
  const sortiert = [...plan.eintraege].sort((a, b) => a.kg.localeCompare(b.kg));
  for (const e of sortiert) {
    const r = kp.addRow([e.kg, e.bezeichnung, n(e.menge), e.einheit ?? '', n(e.kennwert), Number(eintragsBetrag(e))]);
    r.getCell(5).numFmt = EUR; r.getCell(6).numFmt = EUR;
  }
  const summe = sortiert.reduce((s, e) => s + Number(eintragsBetrag(e)), 0);
  const sr = kp.addRow(['', 'Summe netto', '', '', '', Math.round(summe * 100) / 100]);
  sr.font = { bold: true }; sr.getCell(6).numFmt = EUR;
  if (plan.bgf && Number(plan.bgf) > 0) {
    const r = kp.addRow(['', 'je m² BGF', '', '', '', Math.round((summe / Number(plan.bgf)) * 100) / 100]);
    r.getCell(6).numFmt = EUR;
  }

  if (verfolgung) {
    const kv = wb.addWorksheet('Kostenverfolgung');
    kv.columns = [{ width: 6 }, { width: 28 }, ...Array.from({ length: 6 }, () => ({ width: 16 }))];
    kv.getCell('A1').value = `Kostenverfolgung – ${titel}`;
    kv.getCell('A1').font = { bold: true, size: 13 };
    kv.addRow([]);
    kv.addRow(['KG', 'Bezeichnung', 'Budget', 'Kostenberechnung', 'Auftrag', 'Abgerechnet', 'Prognose', 'Abweichung']).font = { bold: true };
    for (const z of verfolgung.zeilen) {
      const r = kv.addRow([z.kg, z.titel, Number(z.budget), Number(z.berechnet), Number(z.auftrag), Number(z.abgerechnet), Number(z.prognose), Number(z.abweichung)]);
      for (let i = 3; i <= 8; i++) r.getCell(i).numFmt = EUR;
      for (const l of z.lvs) kv.addRow(['', `  ${l.bezeichnung}`]).font = { italic: true, color: { argb: 'FF666666' } };
    }
    const s = verfolgung.summe;
    const r = kv.addRow(['', 'Summe netto', Number(s.budget), Number(s.berechnet), Number(s.auftrag), Number(s.abgerechnet), Number(s.prognose), Number(s.abweichung)]);
    r.font = { bold: true };
    for (let i = 3; i <= 8; i++) r.getCell(i).numFmt = EUR;
  }

  if (plan.staende?.length) {
    const st = wb.addWorksheet('Kostenstände');
    st.columns = [{ width: 6 }, { width: 28 }, ...plan.staende.map(() => ({ width: 18 })), { width: 18 }];
    st.getCell('A1').value = `Kostenstände – ${titel}`;
    st.getCell('A1').font = { bold: true, size: 13 };
    st.addRow([]);
    st.addRow(['KG', 'Bezeichnung', ...plan.staende.map((x) => [x.stufe, x.datum.split('-').reverse().join('.'), x.bezeichnung].filter(Boolean).join(' ')), 'Aktuell']).font = { bold: true };
    const aktuell = kostenplanSummen(plan);
    const summen = [...plan.staende.map(() => 0), 0];
    for (const { kg, titel: t } of KOSTENGRUPPEN) {
      const werte = [...plan.staende.map((x) => Number(x.summen[kg] ?? 0)), Number(aktuell[kg] ?? 0)];
      if (werte.every((w) => !w)) continue;
      werte.forEach((w, i) => { summen[i]! += w; });
      const r = st.addRow([kg, t, ...werte]);
      for (let i = 3; i < 3 + werte.length; i++) r.getCell(i).numFmt = EUR;
    }
    const r = st.addRow(['', 'Summe netto', ...summen.map((x) => Math.round(x * 100) / 100)]);
    r.font = { bold: true };
    for (let i = 3; i < 3 + summen.length; i++) r.getCell(i).numFmt = EUR;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Leistungs- und Mittelabflussplanung als Excel (Monate, je LG) */
export async function exportPlanungXlsx(titel: string, e: import('../planung.js').PlanungsErgebnis): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  const ws = wb.addWorksheet('Planung', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.columns = [{ width: 10 }, ...Array.from({ length: 6 }, () => ({ width: 16 }))];
  ws.getCell('A1').value = `${e.stichtag ? `Folgeplanung zum ${e.stichtag.split('-').reverse().join('.')}` : 'Erstplanung'} – ${titel}`;
  ws.getCell('A1').font = { bold: true, size: 13 };
  ws.getCell('A2').value = 'Beträge netto ohne Nachlass';
  ws.addRow([]);
  ws.addRow(['Monat', 'Erstplanung', 'Ist', e.stichtag ? 'Folgeplanung' : 'Planung', 'Plan kumuliert', 'Prognose kumuliert', 'Lohnstunden']).font = { bold: true };
  for (const z of e.monate) {
    const r = ws.addRow([z.monat, Number(z.plan), Number(z.ist) || null, Number(z.prognose), Number(z.planKumuliert), Number(z.prognoseKumuliert), Number(z.stunden) || null]);
    for (let i = 2; i <= 6; i++) r.getCell(i).numFmt = EUR;
  }
  const s = ws.addRow(['Summe', Number(e.summePlan), Number(e.summeIst), Number(e.summePrognose), null, null, Number(e.stunden)]);
  s.font = { bold: true };
  for (let i = 2; i <= 4; i++) s.getCell(i).numFmt = EUR;

  const lg = wb.addWorksheet('Je Leistungsgruppe');
  const monate = e.monate.map((z) => z.monat);
  lg.columns = [{ width: 6 }, { width: 32 }, ...monate.map(() => ({ width: 13 })), { width: 15 }];
  lg.addRow(['LG', 'Bezeichnung', ...monate, 'Summe']).font = { bold: true };
  for (const l of e.jeLg) {
    const r = lg.addRow([l.nr, l.bezeichnung, ...monate.map((m) => (l.monate[m] ? Number(l.monate[m]) : null)), Number(l.summe)]);
    for (let i = 3; i <= 3 + monate.length; i++) r.getCell(i).numFmt = EUR;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
