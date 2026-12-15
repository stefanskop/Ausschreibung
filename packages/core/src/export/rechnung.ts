/**
 * Ausdruck einer Teil- oder Schlussrechnung (Rechnungsprüfung) als PDF:
 * Deckblatt mit Rechnungsaufbau und Positionsliste mit kumulierten Mengen.
 */
import type { Leistungsverzeichnis } from '../model.js';
import { abrechnungsstand, eingereichteMenge, zaehltInAbrechnung } from '../abrechnung.js';
import { betrag, formatDecimal } from '../util/decimal.js';
import { pdfAusDefinition } from './pdf.js';
import ExcelJS from 'exceljs';
import { beteiligterKurz, beteiligterLesen } from '../beteiligte.js';
import { HAFTBRIEF_ARTEN, rechnungsFristen } from '../rechnungswesen.js';
import { allePositionen } from '../lv-ops.js';

export interface RechnungDruckOptionen {
  /** nur Deckblatt mit Rechnungsaufbau */
  nurDeckblatt?: boolean;
  /** Gliederung der Positionsliste: einzelne Positionen (Standard) oder Summen je Leistungsgruppe */
  gliederung?: 'positionen' | 'lg';
  /** Rechnungsart als Text, z.B. „Teilschlussrechnung“ (Standard aus der Rechnung) */
  rechnungsart?: string;
  /** Rechnungsnummer für den Druck */
  rechnungsnummer?: string;
  /** zusätzliche Textzeile unter dem Titel */
  textzeile?: string;
  /** Text für die Endsumme (Standard „Rechnungsbetrag brutto“) */
  endsummeText?: string;
  /** Zusammenstellung (Rechnungsaufbau) drucken, Standard ja; wahlweise auf eigener Seite */
  zusammenstellung?: boolean;
  zusammenstellungNeueSeite?: boolean;
  /** Preise unterdrücken: Positionsliste nur mit Mengen */
  preiseUnterdruecken?: boolean;
  /** Nummer der ersten Seite */
  ersteSeite?: number;
}

export async function exportRechnungPdf(lv: Leistungsverzeichnis, nr: number, optionen: RechnungDruckOptionen = {}): Promise<Buffer> {
  const a = lv.abrechnung;
  const r = a?.rechnungen.find((x) => x.nr === nr);
  if (!a || !r) throw new Error(`Rechnung ${nr} nicht gefunden`);
  const stand = abrechnungsstand(lv);
  const e = stand.rechnungen.find((x) => x.nr === nr)!;
  const idx = stand.rechnungen.findIndex((x) => x.nr === nr);
  const f = (v?: string, d = 2) => (v === undefined ? '' : formatDecimal(v, d));
  const titel = `${optionen.rechnungsart?.trim() ? `${optionen.rechnungsart.trim()}${r.art === 'schluss' ? '' : ` Nr. ${r.nr}`}` : r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}${r.status === 'geprueft' ? ' – geprüft' : ''}`;
  const ohnePreis = !!optionen.preiseUnterdruecken;

  const aufbau: unknown[][] = [
    ['Leistung LV-Positionen (kumuliert)', { text: f(e.leistungPositionen), alignment: 'right' }],
    ['Regieleistungen (kumuliert)', { text: f(e.leistungRegie), alignment: 'right' }],
    ...e.zuschlaege.map((z) => [`${z.bezeichnung} ${f(z.prozent, 2)} %${z.entfallen ? ' (entfällt: Mindergrenze unterschritten)' : z.begrenzt ? ` (Bemessung begrenzt auf ${f(z.basis)})` : ''}`, { text: f(z.betrag), alignment: 'right' }]),
    [`Nachlass ${f(e.nachlassProzent, 2)} %`, { text: f(e.nachlass), alignment: 'right' }],
    ...(a.preisgleitung?.aktiv ? [['Preisgleitung (kumuliert)', { text: f(e.preisgleitung), alignment: 'right' }]] : []),
    [{ text: 'Gesamtleistung netto', bold: true }, { text: f(e.gesamtleistung), alignment: 'right', bold: true }],
    [`${e.ruecklassArt} ${f(e.ruecklassProzent, 2)} %${e.ruecklassAbgeloest ? ` (${f(e.ruecklassAbgeloest)} durch Haftbrief abgelöst)` : ''}`, { text: f(e.ruecklass), alignment: 'right' }],
    ['Abzüglich bisherige Rechnungen', { text: f(e.bisherige), alignment: 'right' }],
    [{ text: 'Rechnungsbetrag netto', bold: true }, { text: f(e.netto), alignment: 'right', bold: true }],
    [`Umsatzsteuer ${f(e.ustProzent, 0)} %`, { text: f(e.ust), alignment: 'right' }],
    [{ text: optionen.endsummeText?.trim() || 'Rechnungsbetrag brutto', bold: true }, { text: f(e.brutto), alignment: 'right', bold: true }],
  ];
  if (e.betragAn !== undefined) {
    aufbau.push(['Rechnungsbetrag netto laut Auftragnehmer', { text: f(e.betragAn), alignment: 'right' }]);
    aufbau.push(['Differenz Prüfung – Auftragnehmer', { text: f(e.differenzAn), alignment: 'right' }]);
  }

  const zeilen: unknown[][] = [[
    { text: 'Pos.-Nr.', bold: true }, { text: 'Kurztext', bold: true }, { text: 'EH', bold: true },
    { text: 'EP', bold: true, alignment: 'right' }, { text: 'Auftrag', bold: true, alignment: 'right' },
    { text: 'bisher', bold: true, alignment: 'right' }, { text: 'eingereicht', bold: true, alignment: 'right' },
    { text: 'geprüft', bold: true, alignment: 'right' }, { text: 'Betrag kum.', bold: true, alignment: 'right' },
  ]];
  for (const p of optionen.gliederung === 'lg' ? [] : stand.positionen) {
    const m = p.mengen[idx];
    if (m === undefined) continue;
    const rm = r.mengen[p.key];
    const bisher = idx > 0 ? p.mengen[idx - 1] : undefined;
    const ueber = p.auftragsmenge !== undefined && Number(m) > Number(p.auftragsmenge);
    zeilen.push([
      { text: `${p.nr}${p.nachtrag ? ` ${p.nachtrag}` : ''}`, fontSize: 7 },
      { text: p.stichwort, fontSize: 7 },
      { text: p.einheit ?? '', fontSize: 7 },
      { text: ohnePreis ? '' : f(p.ep), alignment: 'right', fontSize: 7 },
      { text: f(p.auftragsmenge, 3), alignment: 'right', fontSize: 7 },
      { text: f(bisher, 3), alignment: 'right', fontSize: 7 },
      { text: f(eingereichteMenge(r, p.key, lv), 3), alignment: 'right', fontSize: 7 },
      { text: f(rm?.geprueft, 3), alignment: 'right', fontSize: 7, color: ueber ? '#b91c1c' : undefined },
      { text: ohnePreis ? '' : f(betrag(m, p.ep ?? '0')), alignment: 'right', fontSize: 7 },
    ]);
  }
  const lgZeilen: unknown[][] = [[{ text: 'LG', bold: true }, { text: 'Bezeichnung', bold: true }, { text: 'Leistung kumuliert', bold: true, alignment: 'right' }, { text: 'davon diese Rechnung', bold: true, alignment: 'right' }]];
  if (optionen.gliederung === 'lg') {
    const vorher = idx > 0 ? stand.rechnungen[idx - 1]!.leistungJeLg : {};
    for (const lg of lv.leistungsgruppen) {
      const kum = e.leistungJeLg[lg.nr];
      if (kum === undefined) continue;
      lgZeilen.push([lg.nr, lg.ueberschrift ?? '', { text: f(kum), alignment: 'right' }, { text: f(String(Math.round((Number(kum) - Number(vorher[lg.nr] ?? 0)) * 100) / 100)), alignment: 'right' }]);
    }
  }

  const ang = a.rechnungsangaben ?? {};
  const fristen = rechnungsFristen(ang, r);
  const ag = lv.kenndaten.auftraggeber ? beteiligterKurz(beteiligterLesen(lv.kenndaten.auftraggeber)) : '';
  const an = lv.kenndaten.bieter ? beteiligterKurz(beteiligterLesen(lv.kenndaten.bieter)) : '';
  const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
  const kopf: [string, string][] = ([
    ['Auftraggeber', [ag, ang.uidAuftraggeber && `UID ${ang.uidAuftraggeber}`].filter(Boolean).join(' · ')],
    ['Auftragnehmer', [an, ang.uidAuftragnehmer && `UID ${ang.uidAuftragnehmer}`].filter(Boolean).join(' · ')],
    ['Auftrag', [ang.auftragsreferenz, ang.auftragsdatum && `vom ${datum(ang.auftragsdatum)}`].filter(Boolean).join(' ')],
    ['Rechnungsnummer AN', r.rechnungsNrAn ?? ''],
    ['Rechnungsdatum', datum(r.datum)],
    ['Eingang', datum(r.eingangAm)],
    ['Leistungszeitraum', [datum(r.leistungVon), datum(r.leistungBis)].filter(Boolean).join(' bis ')],
    ['Zahlbar bis', datum(fristen.faelligAm)],
    ['Skonto', fristen.skontoBis ? `${f(ang.skontoProzent)} % bei Zahlung bis ${datum(fristen.skontoBis)}` : ''],
    ['Bankverbindung', [ang.iban, ang.bic, ang.bank].filter(Boolean).join(' · ')],
  ] as [string, string][]).filter(([, v]) => v);
  const pgPerioden = a.preisgleitung?.aktiv ? e.preisgleitungPerioden : [];
  const hb = r.haftbriefId ? a.haftbriefe?.find((h) => h.id === r.haftbriefId) : undefined;
  if (optionen.rechnungsnummer?.trim()) kopf.unshift(['Rechnungsnummer', optionen.rechnungsnummer.trim()]);
  const mitZs = optionen.zusammenstellung !== false;
  const deckblatt: unknown[] = [
    { text: titel, fontSize: 16, bold: true, margin: [0, 0, 0, optionen.textzeile ? 2 : 8] },
    optionen.textzeile?.trim() ? { text: optionen.textzeile.trim(), margin: [0, 0, 0, 8] } : '',
    kopf.length ? { table: { widths: [120, '*'], body: kopf.map(([k, v]) => [{ text: k, color: '#6b7280' }, v]) }, layout: 'noBorders', margin: [0, 0, 0, 12] } : '',
    mitZs ? { table: { widths: ['*', 120], body: aufbau }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 10], ...(optionen.zusammenstellungNeueSeite ? { pageBreak: 'before' } : {}) } : '',
    hb ? { text: `Haftbrief: ${HAFTBRIEF_ARTEN[hb.art]}, ${hb.bank}${hb.nummer ? ` Nr. ${hb.nummer}` : ''}, ${f(hb.betrag)} €${hb.gueltigBis ? `, gültig bis ${datum(hb.gueltigBis)}` : ''}`, fontSize: 8, margin: [0, 0, 0, 6] } : '',
    pgPerioden.length ? {
      table: { headerRows: 1, widths: [40, 50, '*', 70, 70], body: [
        ['Periode', 'Monat', 'Indexänderung (wirksam)', { text: 'Leistung', alignment: 'right' }, { text: 'Preisgleitung', alignment: 'right' }].map((t) => (typeof t === 'string' ? { text: t, bold: true, fontSize: 8 } : { ...t, bold: true, fontSize: 8 })),
        ...pgPerioden.map((p) => [
          { text: `${p.nr}.`, fontSize: 8 }, { text: p.monat ?? '', fontSize: 8 },
          { text: [...p.aenderungen.map((x) => `${x.index}: ${f(x.aenderungProzent, 2)} % (${f(x.wirksamProzent, 2)} %)`), ...p.fehler].join('; '), fontSize: 8, color: p.fehler.length ? '#b91c1c' : undefined },
          { text: f(p.basis), alignment: 'right', fontSize: 8 }, { text: f(p.betrag), alignment: 'right', fontSize: 8 },
        ]),
      ] }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 10],
    } : '',
    e.mehrmengen.length ? { text: `Mehrmengen gegenüber Auftrag: ${e.mehrmengen.map((x) => x.pos).join(', ')}`, fontSize: 8, color: '#b91c1c', margin: [0, 0, 0, 8] } : '',
    r.anmerkung ? { text: `Anmerkung: ${r.anmerkung}`, margin: [0, 4, 0, 0], fontSize: 9 } : '',
    { columns: [{ text: '\n\n____________________________\nsachlich richtig', fontSize: 8 }, { text: '\n\n____________________________\nrechnerisch richtig', fontSize: 8 }, { text: '\n\n____________________________\nzur Zahlung freigegeben', fontSize: 8 }], margin: [0, 18, 0, 0] },
  ];

  const erste = Math.max(1, optionen.ersteSeite ?? 1);
  return pdfAusDefinition({
    pageSize: 'A4',
    pageMargins: [40, 50, 30, 40],
    header: { text: `${lv.kenndaten.vorhaben ?? ''} – ${[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}`, margin: [40, 20, 30, 0], fontSize: 8 },
    footer: (c: number, t: number) => ({ text: `Seite ${c + erste - 1} von ${t + erste - 1}`, alignment: 'right', fontSize: 8, margin: [40, 10, 30, 0] }),
    content: [
      ...deckblatt,
      ...(optionen.nurDeckblatt ? [] : optionen.gliederung === 'lg' ? [
        { text: 'Leistung je Leistungsgruppe', bold: true, margin: [0, 6, 0, 4], pageBreak: 'before' },
        { table: { headerRows: 1, widths: [30, '*', 100, 100], body: lgZeilen }, layout: 'lightHorizontalLines' },
      ] : [
        { text: 'Positionen (kumulierte Mengen)', bold: true, margin: [0, 6, 0, 4], pageBreak: 'before' },
        { table: { headerRows: 1, widths: [48, '*', 22, 40, 42, 42, 46, 42, 52], body: zeilen }, layout: 'lightHorizontalLines' },
      ]),
    ],
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}

/** Leistungsmeldung: Leistung je Leistungsgruppe und Abrechnungsperiode (Zuwachs und kumuliert) */
export async function exportLeistungsmeldungXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const stand = abrechnungsstand(lv);
  const re = [...(lv.abrechnung?.rechnungen ?? [])].sort((x, y) => x.nr - y.nr);
  const lgs = lv.leistungsgruppen.map((l) => ({ nr: l.nr, titel: l.ueberschrift ?? '' }));
  const auftragJeLg = new Map<string, number>();
  for (const k of allePositionen(lv)) {
    if (!zaehltInAbrechnung(lv, k.pos)) continue;
    auftragJeLg.set(k.lg.nr, (auftragJeLg.get(k.lg.nr) ?? 0) + Number(betrag(k.pos.menge, k.pos.einheitspreis ?? '0')));
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Leistungsmeldung', { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
  ws.addRow([`Leistungsmeldung – ${[lv.kenndaten.vorhaben, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' – ')}`]).font = { bold: true, size: 13 };
  ws.addRow(['Leistung LV-Positionen netto je Abrechnungsperiode (Zuwachs); Regie, Nachlass und Preisgleitung gesondert']);
  ws.addRow([]);
  const perioden = re.map((r) => `${r.art === 'schluss' ? 'SR' : `${r.nr}. TR`}${r.leistungBis ? ` bis ${r.leistungBis.split('-').reverse().join('.')}` : ''}`);
  ws.addRow(['LG', 'Bezeichnung', 'Auftrag', ...perioden, 'kumuliert', '% vom Auftrag']).font = { bold: true };
  ws.getColumn(1).width = 6; ws.getColumn(2).width = 36;
  for (let c = 3; c <= perioden.length + 5; c++) { ws.getColumn(c).width = 15; ws.getColumn(c).numFmt = '#,##0.00'; }
  const zeile = (lg: string, titel: string, werte: number[], auftragWert?: number) => {
    const kum = werte.reduce((s, v) => s + v, 0);
    ws.addRow([lg, titel, auftragWert ?? null, ...werte, kum, auftragWert ? Math.round((kum / auftragWert) * 10000) / 100 : null]);
  };
  for (const lg of lgs) {
    const kumuliert = stand.rechnungen.map((e) => Number(e.leistungJeLg[lg.nr] ?? 0));
    if (!kumuliert.some((v) => v) && !auftragJeLg.get(lg.nr)) continue;
    zeile(lg.nr, lg.titel, kumuliert.map((v, i) => Math.round((v - (kumuliert[i - 1] ?? 0)) * 100) / 100), auftragJeLg.get(lg.nr));
  }
  const diff = (f: (e: (typeof stand.rechnungen)[number]) => string) => stand.rechnungen.map((e, i) => Math.round((Number(f(e)) - (i ? Number(f(stand.rechnungen[i - 1]!)) : 0)) * 100) / 100);
  zeile('', 'Regieleistungen', diff((e) => e.leistungRegie));
  if (stand.rechnungen.some((e) => e.zuschlaege.length)) zeile('', 'Aufschläge/Nachlässe', diff((e) => String(e.zuschlaege.reduce((s, z) => s + Number(z.betrag), 0))));
  zeile('', 'Nachlass', diff((e) => e.nachlass));
  if (lv.abrechnung?.preisgleitung?.aktiv) zeile('', 'Preisgleitung', diff((e) => e.preisgleitung));
  const summe = ws.addRow(['', 'Gesamtleistung netto', Number(stand.auftragssumme), ...diff((e) => e.gesamtleistung), Number(stand.rechnungen.at(-1)?.gesamtleistung ?? 0), Number(stand.abgerechnetProzent)]);
  summe.font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
