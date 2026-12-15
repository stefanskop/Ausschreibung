/**
 * Ausgaben der Unternehmerseite: Nachunternehmer-Preisspiegel, Stundenvorgabe, Soll-Ist-Vergleich, Angebotsbuch (Excel).
 */
import ExcelJS from 'exceljs';
import type { BlattAuswahl } from '../aufmassblatt.js';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal } from '../util/decimal.js';
import { pdfAusDefinition } from './pdf.js';
import {
  ANGEBOTS_STATUS, angebotsStatistik, controllingAuswerten, KOSTEN_ARTEN, NU_STATUS, nuPreisspiegel, stundenvorgabe, stundenvorgabeBlaetter, deckungsbeitraege, leistungsbewertung,
  type AngebotsbuchEintrag, type KostenArt,
} from '../unternehmer.js';
import { basVergleich, stundennachkalkulation } from '../stundenkontrolle.js';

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
  const sb = stundenvorgabeBlaetter(lv);
  if (sb.blaetter.length) {
    const wa = wb.addWorksheet('nach Aufmaßblättern', { views: [{ state: 'frozen', ySplit: 2 }] });
    wa.addRow([`Stundenvorgabe nach Aufmaßblättern: ${titel(lv)}`]).font = { bold: true, size: 13 };
    fett(wa.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'Std/EH', 'Stunden']));
    for (const b of sb.blaetter) {
      fett(wa.addRow([`Blatt ${b.nr}`, [b.bezeichnung, b.bauteil].filter(Boolean).join(' · ')]));
      for (const z of b.zeilen) wa.addRow([z.key, z.stichwort, z.einheit, n(z.menge), n(z.aufwandswert), n(z.stunden)]);
      if (b.ohneAufwandswert.length) wa.addRow(['', `ohne Aufwandswert: ${b.ohneAufwandswert.join(', ')}`]).font = { italic: true, color: { argb: 'FF6B7280' } };
      fett(wa.addRow(['', `Summe Blatt ${b.nr}`, '', null, null, n(b.stunden)]));
    }
    fett(wa.addRow(['', 'Gesamtstunden aller Blätter', '', null, null, n(sb.stunden)]));
    wa.columns = [{ width: 13 }, { width: 46 }, { width: 6 }, { width: 12 }, { width: 10 }, { width: 12 }];
    wa.getColumn(4).numFmt = '#,##0.000';
    wa.getColumn(5).numFmt = '#,##0.0000';
    wa.getColumn(6).numFmt = '#,##0.00';
  }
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
  const lb = leistungsbewertung(lv);
  const wl = wb.addWorksheet('Leistungsbewertung');
  wl.addRow([`Leistungsbewertung${lb.stichtag ? ` zum ${datum(lb.stichtag)}` : ''}: ${titel(lv)}`]).font = { bold: true, size: 13 };
  for (const [t, v, b] of [['Auftragswert', lb.auftrag], ['abgerechnete Leistung', lb.abgerechnet], ['Abgrenzungsblätter', lb.abgrenzungBlaetter], ['weitere Abgrenzungen', lb.abgrenzungSonstige], ['Vorräte', lb.vorraete],
    ['bewertete Leistung', lb.gesamt, true], ['Rückstellung aus Umlagen', lb.rueckstellung], ['bereinigte Leistung', lb.bereinigt, true], ['Leistungsgrad %', lb.leistungsgradProzent], ['Restumsatz bis Bauende', lb.restumsatz], ['erwarteter Endumsatz', lb.endumsatz, true], ['Abweichung zum Auftrag', lb.abweichung]] as [string, string | undefined, boolean?][]) {
    const r = wl.addRow([t, n(v)]);
    if (b) fett(r);
  }
  if (lb.monate.length) {
    wl.addRow([]);
    fett(wl.addRow(['Monat', 'Umsatz', 'kumuliert']));
    for (const m of lb.monate) wl.addRow([m.monat, n(m.betrag), n(m.kumuliert)]);
  }
  wl.columns = [{ width: 30 }, { width: 16 }, { width: 16 }];
  wl.getColumn(2).numFmt = '#,##0.00';
  wl.getColumn(3).numFmt = '#,##0.00';
  stundenBlaetter(wb, lv);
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

// ---------------------------------------------------------------------------
// Stundenvorgabe als Arbeitsunterlage für die Baustelle (PDF)

const GRAU = '#6b7280';
const f = (v: string | undefined, d: number) => (v === undefined ? '' : formatDecimal(v, d));
const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
const r = (text: string, extra: Record<string, unknown> = {}) => ({ text, alignment: 'right', ...extra });
const kopf = ['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'Std/EH', 'Vorgabe-Std'].map((t, i) => ({ text: t, bold: true, ...(i >= 3 ? { alignment: 'right' } : {}) }));

function pdf(def: Record<string, unknown>): Promise<Buffer> {
  return pdfAusDefinition({ pageSize: 'A4', pageMargins: [40, 50, 40, 50], defaultStyle: { font: 'Roboto', fontSize: 9 }, ...def });
}

/** Vorgabescheine: je Aufmaßblatt eine Seite mit Vorgabestunden und Feldern für Ist-Stunden und Unterschriften */
export async function exportVorgabescheinePdf(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = { mitAbgrenzung: true }): Promise<Buffer> {
  const sb = stundenvorgabeBlaetter(lv, auswahl);
  const content: unknown[] = [];
  if (!sb.blaetter.length) content.push({ text: 'Keine Aufmaßblätter vorhanden.', italics: true });
  sb.blaetter.forEach((b, i) => {
    const zeitraum = b.leistungVon || b.leistungBis ? `Leistungszeitraum ${datum(b.leistungVon)} – ${datum(b.leistungBis)}` : '';
    content.push(
      { text: `Vorgabeschein zu Aufmaßblatt ${b.nr}`, fontSize: 15, bold: true, margin: [0, 0, 0, 2], ...(i > 0 ? { pageBreak: 'before' } : {}) },
      { text: titel(lv), color: GRAU },
      { text: [b.bezeichnung, b.bauteil, zeitraum].filter(Boolean).join(' · '), color: GRAU, margin: [0, 0, 0, 10] },
      b.zeilen.length ? {
        table: {
          headerRows: 1, widths: [58, '*', 28, 60, 50, 60],
          body: [kopf, ...b.zeilen.map((z) => [z.key, z.stichwort ?? '', z.einheit ?? '', r(f(z.menge, 3)), r(f(z.aufwandswert, 4)), r(f(z.stunden, 2))]),
            ['', { text: 'Vorgabestunden', bold: true }, '', '', '', r(f(b.stunden, 2), { bold: true })]],
        },
        layout: 'lightHorizontalLines',
      } : { text: 'Keine Positionen mit Aufwandswert auf diesem Blatt.', italics: true },
      ...(b.ohneAufwandswert.length ? [{ text: `Ohne Aufwandswert (nicht enthalten): ${b.ohneAufwandswert.join(', ')}`, color: GRAU, margin: [0, 4, 0, 0] }] : []),
      {
        margin: [0, 24, 0, 0], unbreakable: true,
        table: {
          widths: [140, '*'],
          body: [['Ist-Stunden der Partie', ''], ['Differenz (Vorgabe − Ist)', ''], ['Partieführer, Datum', ''], ['Bauleitung, Datum', '']].map(([a, c]) => [{ text: a, margin: [0, 6, 0, 6] }, c]),
        },
      },
    );
  });
  return pdf({
    header: { text: `Vorgabescheine – ${lv.kenndaten.vorhaben ?? ''}`, fontSize: 8, color: GRAU, margin: [40, 20, 40, 0] },
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, color: GRAU, margin: [40, 15, 40, 0] }),
    content,
  });
}

/** Vorgabe-LV: Leistungsverzeichnis ohne Preise mit Aufwandswerten und Vorgabestunden je Position, gegliedert nach LG */
export async function exportVorgabeLvPdf(lv: Leistungsverzeichnis, o: { basis?: 'lv' | 'leistung' } = {}): Promise<Buffer> {
  const sv = stundenvorgabe(lv, o);
  const body: unknown[][] = [kopf];
  let lg: string | undefined;
  const lgSumme = (nr: string) => ['', { text: `Summe LG ${nr}`, bold: true }, '', '', '', r(f(sv.jeLg.find((x) => x.lg === nr)?.stunden, 2), { bold: true })];
  for (const z of sv.zeilen) {
    if (z.lg !== lg) {
      if (lg !== undefined) body.push(lgSumme(lg));
      lg = z.lg;
      body.push([{ text: `LG ${z.lg}  ${sv.jeLg.find((x) => x.lg === z.lg)?.titel ?? ''}`, colSpan: 6, bold: true, fillColor: '#f3f4f6' }, '', '', '', '', '']);
    }
    body.push([z.key, z.stichwort ?? '', z.einheit ?? '', r(f(z.menge, 3)), r(f(z.aufwandswert, 4)), r(f(z.stunden, 2))]);
  }
  if (lg !== undefined) body.push(lgSumme(lg));
  body.push(['', { text: 'Gesamtstunden', bold: true }, '', '', '', r(f(sv.stunden, 2), { bold: true })]);
  return pdf({
    header: { text: `Vorgabe-LV – ${lv.kenndaten.vorhaben ?? ''}`, fontSize: 8, color: GRAU, margin: [40, 20, 40, 0] },
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, color: GRAU, margin: [40, 15, 40, 0] }),
    content: [
      { text: 'Vorgabe-LV (Stundenvorgabe)', fontSize: 15, bold: true, margin: [0, 0, 0, 2] },
      { text: titel(lv), color: GRAU },
      { text: `${o.basis === 'leistung' ? 'Mengen: Leistungsstand' : 'Mengen: LV-Mengen'} · Partie ${sv.partie} AK, ${sv.stundenProTag} h/Tag${sv.arbeitstage ? ` · ${f(sv.arbeitstage, 1)} Arbeitstage` : ''}`, color: GRAU, margin: [0, 0, 0, 10] },
      sv.zeilen.length ? { table: { headerRows: 1, widths: [58, '*', 28, 60, 50, 60], body }, layout: 'lightHorizontalLines' } : { text: 'Keine Positionen mit Aufwandswert.', italics: true },
    ],
  });
}

/** Deckungsbeitragsliste mit Umlageverfolgung und Rückstellungsbetrag */
export async function exportDeckungsbeitragXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const d = deckungsbeitraege(lv);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Deckungsbeiträge', { views: [{ state: 'frozen', ySplit: 3, xSplit: 2 }] });
  ws.addRow([`Deckungsbeitragsliste: ${titel(lv)}${lv.controlling?.stichtag ? ` · Stichtag ${datum(lv.controlling.stichtag)}` : ''}`]).font = { bold: true, size: 13 };
  ws.addRow(['', '', '', '', '', '', '', 'Deckungsbeitrag', '', '', 'Umlageverfolgung']);
  fett(ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'Leistung', 'EP', 'Einzelkosten', 'je EH', '%', 'Auftrag', 'EP kalkuliert', 'Umlage je EH', 'Umlage × Leistung']));
  for (const z of d.zeilen) ws.addRow([z.key, z.stichwort, z.einheit, n(z.menge), n(z.leistung), n(z.ep), n(z.kosten), n(z.db), n(z.dbProzent), n(z.dbAuftrag), n(z.epKalkuliert), n(z.umlage), n(z.umlageLeistung)]);
  fett(ws.addRow(['', 'Summe Auftrag', '', null, null, n(d.auftrag), n(d.kosten), null, n(d.dbProzent), n(d.db), null, null, n(d.rueckstellung)]));
  ws.addRow([]);
  ws.addRow(['', 'Leistung zum Stichtag', '', null, null, n(d.leistung)]);
  ws.addRow(['', 'Rückstellungsbetrag aus Umlagen', '', null, null, n(d.rueckstellung)]);
  fett(ws.addRow(['', 'Bereinigte Leistung (Bauerlösabgrenzung)', '', null, null, n(d.leistungBereinigt)]));
  ws.columns = [{ width: 13 }, { width: 40 }, { width: 6 }, { width: 11 }, { width: 11 }, ...Array(8).fill({ width: 13 })];
  for (const c of [4, 5]) ws.getColumn(c).numFmt = '#,##0.000';
  for (let c = 6; c <= 13; c++) ws.getColumn(c).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Stundenkontrolle: BAS-Vergleich, Stundennachkalkulation und erfasste Ist-Stunden */
function stundenBlaetter(wb: ExcelJS.Workbook, lv: Leistungsverzeichnis) {
  const c = lv.controlling;
  const zugeordnet = Object.values(lv.kalkulation?.positionen ?? {}).some((p) => p.bas);
  if (!c?.basStunden?.length && !c?.basTabelle?.length && !zugeordnet) return;
  const v = basVergleich(lv);
  const wv = wb.addWorksheet('BAS-Vergleich', { views: [{ state: 'frozen', ySplit: 2 }] });
  wv.addRow([`BAS-Vergleich: ${titel(lv)}`]).font = { bold: true, size: 13 };
  fett(wv.addRow(['BAS', 'Bezeichnung', 'Soll-Stunden', 'Ist-Stunden', 'Delta', 'Delta %', 'Positionen']));
  for (const z of v.zeilen) wv.addRow([z.nr, z.bezeichnung, n(z.sollStunden), n(z.istStunden), n(z.delta), z.deltaProzent === '?' ? '?' : n(z.deltaProzent), z.positionen.join(', ')]);
  fett(wv.addRow(['', 'Summe', n(v.summe.soll), n(v.summe.ist), n(v.summe.delta)]));
  wv.columns = [{ width: 8 }, { width: 34 }, { width: 13 }, { width: 13 }, { width: 11 }, { width: 10 }, { width: 50 }];
  for (const i of [3, 4, 5, 6]) wv.getColumn(i).numFmt = '#,##0.00';
  const nk = stundennachkalkulation(lv);
  const wn = wb.addWorksheet('Stundennachkalkulation', { views: [{ state: 'frozen', ySplit: 2 }] });
  wn.addRow([`Stundennachkalkulation: ${titel(lv)}${nk.nichtZugeordnet !== '0.00' ? ` · ${formatDecimal(nk.nichtZugeordnet, 2)} h ohne Soll verteilt` : ''}`]).font = { bold: true, size: 13 };
  fett(wn.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'BAS', 'Leistungsmenge', 'Aufwandswert Soll', 'Soll-Stunden', 'Ist-Stunden', 'Aufwandswert Ist', 'Abweichung %', 'Prognosemenge', 'Soll gesamt', 'Prognose Stunden']));
  for (const z of nk.zeilen) wn.addRow([z.key, z.stichwort, z.einheit, z.bas, n(z.menge), n(z.sollAw), n(z.sollStunden), n(z.istStunden), n(z.istAw), n(z.abweichungProzent), n(z.prognoseMenge), n(z.sollGesamt), n(z.prognoseStunden)]);
  fett(wn.addRow(['', 'Summe', '', '', null, null, n(nk.summe.soll), n(nk.summe.ist), null, n(nk.summe.abweichungProzent), null, n(nk.summe.sollGesamt), n(nk.summe.prognose)]));
  wn.columns = [{ width: 11 }, { width: 36 }, { width: 6 }, { width: 7 }, ...Array(9).fill({ width: 13 })];
  for (const i of [5, 11]) wn.getColumn(i).numFmt = '#,##0.000';
  for (const i of [6, 9]) wn.getColumn(i).numFmt = '#,##0.0000';
  for (const i of [7, 8, 10, 12, 13]) wn.getColumn(i).numFmt = '#,##0.00';
  const ws = wb.addWorksheet('BAS-Stunden');
  fett(ws.addRow(['Datum', 'BAS', 'LZ', 'Bauteil', 'Stunden', 'Text']));
  for (const s of c?.basStunden ?? []) ws.addRow([s.datum, s.bas, s.lz, s.bauteil, n(s.stunden), s.text]);
  ws.columns = [{ width: 11 }, { width: 7 }, { width: 5 }, { width: 10 }, { width: 10 }, { width: 40 }];
  ws.getColumn(5).numFmt = '#,##0.00';
}
