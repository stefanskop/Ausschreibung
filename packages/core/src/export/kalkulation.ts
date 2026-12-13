/**
 * Kalkulationsblätter als Excel-Arbeitsmappe in Anlehnung an ÖNORM B 2061:
 * K3 (Mittellohnpreis), K6 (Gesamtzuschlag) und K7 (Preisermittlung je Position).
 */
import ExcelJS from 'exceljs';
import { betrag } from '../util/decimal.js';
import { allePositionen } from '../lv-ops.js';
import type { Leistungsverzeichnis } from '../model.js';
import { KOMPONENTEN_ARTEN, mittellohn, positionsPreis, type Zuschlaege } from '../kalkulation.js';
import { positionsSchluessel } from '../vergabe.js';

const n = (v?: string) => (v === undefined || v === '' ? undefined : Number(v));
const EUR = '#,##0.00';

export async function exportKalkulationXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const k = lv.kalkulation;
  if (!k) throw new Error('Für dieses LV gibt es keine Kalkulation.');
  const g = k.grundlagen;
  const ml = mittellohn(g);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  const titel = [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
  const kopf = (ws: ExcelJS.Worksheet, t: string) => {
    ws.getCell('A1').value = t;
    ws.getCell('A1').font = { bold: true, size: 13 };
    ws.getCell('A2').value = titel;
  };

  // K3
  const k3 = wb.addWorksheet('K3 Mittellohnpreis');
  kopf(k3, 'K3 – Mittellohnpreis');
  k3.columns = [{ width: 38 }, { width: 12 }, { width: 14 }, { width: 14 }];
  k3.addRow([]);
  k3.addRow(['Arbeitskraft', 'Anzahl', 'Lohn €/h', 'Summe €/h']).font = { bold: true };
  for (const a of g.arbeitskraefte) {
    const r = k3.addRow([a.bezeichnung, n(a.anzahl), n(a.stundenlohn), Number(betrag(a.anzahl, a.stundenlohn))]);
    r.getCell(3).numFmt = EUR; r.getCell(4).numFmt = EUR;
  }
  const zeile = (text: string, wert: string, fett = false) => {
    const r = k3.addRow([text, '', '', Number(wert)]);
    r.getCell(4).numFmt = '#,##0.0000';
    if (fett) r.font = { bold: true };
  };
  k3.addRow([]);
  zeile(`Mittellohn (${ml.anzahl.replace('.', ',')} Arbeitskräfte)`, ml.mittellohn, true);
  zeile(`Aufzahlungen ${g.aufzahlungenProzent ?? 0} %`, ml.aufzahlungen);
  zeile(`Umgelegte Lohnnebenkosten ${g.lohnnebenkostenProzent ?? 0} %`, ml.lohnnebenkosten);
  if (Number(ml.lohngebunden)) zeile('Sonstige lohngebundene Kosten', ml.lohngebunden);
  zeile('Mittellohnkosten', ml.mittellohnkosten, true);
  zeile(`Gesamtzuschlag Lohn ${ml.gesamtzuschlagLohn} %`, String(Number(ml.mittellohnpreis) - Number(ml.mittellohnkosten)));
  zeile('Mittellohnpreis', ml.mittellohnpreis, true);

  // K6
  const k6 = wb.addWorksheet('K6 Gesamtzuschlag');
  kopf(k6, 'K6 – Gesamtzuschlag');
  k6.columns = [{ width: 38 }, { width: 14 }, { width: 14 }];
  k6.addRow([]);
  k6.addRow(['Zuschlag in % der Kosten', 'auf Lohn', 'auf Sonstiges']).font = { bold: true };
  const zs: [string, keyof Zuschlaege][] = [['Geschäftsgemeinkosten', 'geschaeftsgemeinkosten'], ['Bauzinsen', 'bauzinsen'], ['Wagnis', 'wagnis'], ['Gewinn', 'gewinn'], ['Sonstige Zuschläge', 'sonstige']];
  for (const [t, key] of zs) k6.addRow([t, n(g.zuschlagLohn[key]) ?? 0, n(g.zuschlagSonstiges[key]) ?? 0]);
  k6.addRow(['Gesamtzuschlag', Number(ml.gesamtzuschlagLohn), Number(ml.gesamtzuschlagSonstiges)]).font = { bold: true };

  // K7
  const k7 = wb.addWorksheet('K7 Preisermittlung', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  kopf(k7, 'K7 – Preisermittlung je Position');
  const arten = KOMPONENTEN_ARTEN;
  k7.columns = [{ width: 11 }, { width: 40 }, { width: 6 }, { width: 11 }, { width: 9 }, { width: 11 }, ...arten.map(() => ({ width: 11 })), { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }];
  const h = k7.getRow(4);
  h.values = ['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'Std/EH', 'Lohnkosten', ...arten.map((a) => a.titel), 'Preis Lohn', 'Preis Sonst.', 'EP', 'GB'];
  h.font = { bold: true };
  h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }; });
  let summe = 0;
  for (const kk of allePositionen(lv)) {
    const pk = k.positionen[kk.pos.id];
    if (!pk || kk.pos.einheit === undefined) continue;
    const r = positionsPreis(g, pk, ml);
    const gb = Number(betrag(kk.pos.menge, r.ep));
    summe += gb;
    const row = k7.addRow([positionsSchluessel(kk.nr, kk.pos.mfv), kk.pos.stichwort ?? [kk.pos.stichwortKurz, kk.pos.stichwortLuecke].filter(Boolean).join(' '), kk.pos.einheit, n(kk.pos.menge), n(pk.aufwandswert), Number(r.kostenLohn),
      ...arten.map((a) => Number(r.jeArt[a.art])), Number(r.lohn), Number(r.sonstiges), Number(r.ep), gb]);
    for (let c = 6; c <= 10 + arten.length; c++) row.getCell(c).numFmt = EUR;
    row.getCell(4).numFmt = '#,##0.00';
    for (const c of pk.komponenten) {
      const e = r.komponenten.find((x) => x.id === c.id)!;
      const sub = k7.addRow(['', `   ${arten.find((a) => a.art === c.art)?.titel}: ${c.bezeichnung} – ${c.menge.replace('.', ',')} ${c.einheit ?? ''} × ${c.preis.replace('.', ',')} € (+${e.zuschlagProzent.replace('.', ',')} %)`]);
      sub.font = { italic: true, color: { argb: 'FF6B7280' }, size: 9 };
    }
  }
  const s = k7.addRow(['', 'Summe kalkulierter Positionen', '', '', '', '', ...arten.map(() => ''), '', '', '', summe]);
  s.font = { bold: true };
  s.getCell(10 + arten.length).numFmt = EUR;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
