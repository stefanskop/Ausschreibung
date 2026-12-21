/**
 * Ausgaben der Bauabrechnung: Aufmaßblätter (mit Prüfvermerken und Skizzen), Summenblatt,
 * Mengenvergleich und Korrekturprotokoll.
 */
import ExcelJS from 'exceljs';
import { allePositionen } from '../lv-ops.js';
import type { Leistungsverzeichnis } from '../model.js';
import { betrag, formatDecimal, fromScaled, toScaled } from '../util/decimal.js';
import { positionsSchluessel } from '../vergabe.js';
import { ansatzText,
  blattAuswerten, blaetterAuswaehlen, korrekturprotokoll, mengenvergleich, summenblatt, type BlattAuswahl, type Aufmassblatt,
} from '../aufmassblatt.js';
import { pdfAusDefinition } from './pdf.js';

const f3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const f2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));
const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
const GRAU = '#6b7280';
const ROT = '#b91c1c';
const STATUS: Record<Aufmassblatt['status'], string> = { offen: 'offen', eingereicht: 'eingereicht', geprueft: 'geprüft' };

function lvTitel(lv: Leistungsverzeichnis): string {
  const k = lv.kenndaten;
  return [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
}

function positionsInfo(lv: Leistungsverzeichnis): Map<string, { stichwort: string; einheit: string; ep?: string }> {
  const m = new Map<string, { stichwort: string; einheit: string; ep?: string }>();
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    m.set(positionsSchluessel(k.nr, k.pos.mfv), { stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '), einheit: k.pos.einheit, ep: k.pos.einheitspreis });
  }
  return m;
}

export function zeitraumText(b: Aufmassblatt): string {
  if (b.abgrenzung) return 'Abgrenzung';
  return b.rechnungNr === undefined ? 'nicht zugeordnet' : `${b.rechnungNr}. Rechnung`;
}

const tabellenLayout = {
  hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === 1 || i >= node.table.body.length - 1 ? 0.6 : 0.2),
  vLineWidth: () => 0,
  hLineColor: () => '#9ca3af',
};

function fusszeile(links: string) {
  return (current: number, total: number) => ({
    columns: [{ text: links, fontSize: 8, color: GRAU }, { text: `Seite ${current} von ${total}`, alignment: 'right', fontSize: 8, color: GRAU }],
    margin: [40, 15, 40, 0],
  });
}

/** Aufmaßblätter: je Blatt eine Seite mit Kopf, Zeilen je Position, Prüfvermerken, Skizzen und Unterschriften */
export interface AufmassblattDruckOptionen {
  /** EP und Positionsbetrag (geprüft), Blattbetrag neben den Unterschriften */
  mitPreisen?: boolean;
  /** Prüfstatus der Blätter: alle, nur geprüfte oder nur ungeprüfte */
  pruefstatus?: 'alle' | 'geprueft' | 'ungeprueft';
}

export async function exportAufmassblaetterPdf(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = { mitAbgrenzung: true }, o: AufmassblattDruckOptionen = {}): Promise<Buffer> {
  const blaetter = blaetterAuswaehlen(lv, auswahl).filter((b) => !o.pruefstatus || o.pruefstatus === 'alle' || (o.pruefstatus === 'geprueft') === (b.status === 'geprueft'));
  const info = positionsInfo(lv);
  const content: unknown[] = [];
  if (!blaetter.length) content.push({ text: 'Keine Aufmaßblätter vorhanden.', italics: true });
  blaetter.forEach((b, bi) => {
    const a = blattAuswerten(lv, b);
    let blattBetrag = 0n;
    content.push({
      text: `Aufmaßblatt ${b.nr}${b.bezeichnung ? ` – ${b.bezeichnung}` : ''}`, fontSize: 15, bold: true, margin: [0, 0, 0, 2],
      ...(bi > 0 ? { pageBreak: 'before' } : {}),
    });
    content.push({ text: lvTitel(lv), color: GRAU, margin: [0, 0, 0, 8] });
    const kopf: [string, string][] = [
      ['Bauteil / Bereich', b.bauteil ?? ''],
      ['Leistungszeitraum', [b.lz ? `LZ ${b.lz}` : '', [datum(b.leistungVon), datum(b.leistungBis)].filter(Boolean).join(' bis ')].filter(Boolean).join(' · ')],
      ['Firma / Partie', [b.firma, b.partie].filter(Boolean).join(' / ')],
      ['Vorgang / Takt', [b.vorgang, b.takt].filter(Boolean).join(' / ')],
      ['Abrechnungszeitraum', zeitraumText(b)],
      ['Status', STATUS[b.status] + (b.geprueftAm ? ` am ${datum(b.geprueftAm)}` : '')],
      ['Datum', datum(b.datum)],
    ];
    content.push({
      table: { widths: [110, '*'], body: kopf.filter(([, v]) => v).map(([k, v]) => [{ text: k, color: GRAU }, v]) },
      layout: 'noBorders', margin: [0, 0, 0, 10],
    });
    // Zeilen nach Position in Blattreihenfolge gruppieren
    const reihenfolge: string[] = [];
    for (const z of b.zeilen) if (!reihenfolge.includes(z.position)) reihenfolge.push(z.position);
    for (const key of reihenfolge) {
      const p = info.get(key);
      const ein = p?.einheit ?? '';
      const zeilen = b.zeilen.filter((z) => z.position === key);
      const body: unknown[][] = [[
        { text: `${key}  ${p?.stichwort ?? '(Position nicht im LV)'}`, bold: true, colSpan: 4, fillColor: '#f3f4f6', color: p ? undefined : ROT }, {}, {},
        { text: ein, bold: true, alignment: 'right', fillColor: '#f3f4f6' },
      ]];
      zeilen.forEach((z, i) => {
        const e = a.zeilen[z.id]!;
        const korrigiert = !!z.korrektur?.trim();
        const ansatz: unknown[] = [{ text: z.variable ? `${z.variable} = ${ansatzText(z.formel, z.faktor)}` : ansatzText(z.formel, z.faktor), decoration: korrigiert || z.gestrichen ? 'lineThrough' : undefined }];
        if (korrigiert) ansatz.push({ text: `\n${ansatzText(z.korrektur!, z.faktor)}`, color: ROT });
        const ergebnis: unknown[] = [];
        const wert = (w?: string) => (w === undefined ? 'Fehler' : z.hilfe ? `(${f3(w)})` : f3(w));
        if (korrigiert || z.gestrichen) {
          ergebnis.push({ text: wert(e.original.wert), decoration: 'lineThrough', color: GRAU });
          ergebnis.push({ text: `\n${wert(e.geprueft.wert)}`, color: ROT });
        } else ergebnis.push({ text: wert(e.original.wert), color: e.original.wert === undefined ? ROT : z.hilfe ? GRAU : undefined });
        const text = [z.text, z.hilfe ? '(Hilfsansatz)' : '', z.gestrichen ? '(gestrichen)' : ''].filter(Boolean).join(' ');
        body.push([
          { text: String(i + 1), color: GRAU },
          { stack: [{ text, color: z.hilfe ? GRAU : undefined }, ...(z.vermerk ? [{ text: `Prüfvermerk: ${z.vermerk}`, color: ROT, italics: true, fontSize: 8 }] : [])] },
          { text: ansatz },
          { text: ergebnis, alignment: 'right' },
        ]);
      });
      const s = a.positionen[key]!;
      const geaendert = s.original !== s.geprueft;
      body.push([
        { text: 'Summe', bold: true, colSpan: 3 }, {}, {},
        { text: geaendert ? [{ text: `${f3(s.original)}\n`, decoration: 'lineThrough', color: GRAU }, { text: `${f3(s.geprueft)} ${ein}`, color: ROT, bold: true }] : `${f3(s.geprueft)} ${ein}`, bold: true, alignment: 'right' },
      ]);
      if (o.mitPreisen && p?.ep !== undefined) {
        const bt = betrag(s.geprueft, p.ep);
        blattBetrag += toScaled(bt, 2);
        body.push([{ text: `EP ${formatDecimal(p.ep, 2)} × ${f3(s.geprueft)} ${ein}`, colSpan: 3, color: GRAU }, {}, {}, { text: `${formatDecimal(bt, 2)} €`, alignment: 'right' }]);
      }
      content.push({ table: { headerRows: 1, dontBreakRows: true, widths: [18, '*', 180, 75], body }, layout: tabellenLayout, margin: [0, 0, 0, 8] });
    }
    if (b.anmerkung) content.push({ text: [{ text: 'Anmerkung: ', bold: true }, b.anmerkung], margin: [0, 4, 0, 8] });
    for (const s of b.skizzen ?? []) {
      content.push({ stack: [...(s.titel ? [{ text: s.titel, bold: true, margin: [0, 0, 0, 3] }] : []), { image: s.bild, fit: [515, 320] }], unbreakable: true, margin: [0, 6, 0, 8] });
    }
    content.push({
      columns: [
        { stack: [{ text: '\n\n____________________________' }, { text: `Aufgestellt${b.aufgestelltVon ? `: ${b.aufgestelltVon}` : ''}`, color: GRAU, fontSize: 8 }] },
        { stack: [{ text: '\n\n____________________________' }, { text: `Geprüft${b.geprueftVon ? `: ${b.geprueftVon}` : ''}`, color: GRAU, fontSize: 8 }] },
        ...(o.mitPreisen ? [{ stack: [{ text: '\n\nBlattbetrag netto', color: GRAU, fontSize: 8 }, { text: `${formatDecimal(fromScaled(blattBetrag, 2), 2)} €`, bold: true }], alignment: 'right' }] : []),
      ],
      margin: [0, 16, 0, 0], unbreakable: true,
    });
  });
  return pdfAusDefinition({
    pageSize: 'A4', pageMargins: [40, 50, 40, 50],
    header: { text: `Aufmaßblätter – ${lv.kenndaten.vorhaben ?? ''}`, fontSize: 8, color: GRAU, margin: [40, 20, 40, 0] },
    footer: fusszeile('Durchgestrichen: Ansatz des Auftragnehmers; rot: Ergebnis der Prüfung'),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}

function summenblattTitel(auswahl: BlattAuswahl): string {
  if (auswahl.umfang === 'nur-abgrenzung') return 'Summenblatt (nur Abgrenzungsblätter)';
  const namen: Record<string, string> = { lz: 'LZ', az: 'AZ', bauteil: 'Bauteil', blatt: 'Blatt', firma: 'Firma', partie: 'Partie', vorgang: 'Vorgang', takt: 'Takt' };
  const grenzen = [...Object.entries(auswahl.bereiche ?? {}).filter(([, g]) => g.von?.trim() || g.bis?.trim()).map(([k, g]) => `${namen[k]} ${g.von?.trim() ?? ''}–${g.bis?.trim() ?? ''}`),
    ...(auswahl.posVon || auswahl.posBis ? [`Pos. ${auswahl.posVon ?? ''}–${auswahl.posBis ?? ''}`] : [])];
  if (grenzen.length) return `Summenblatt (${grenzen.join(', ')})`;
  if (auswahl.bisRechnung !== undefined) return `Summenblatt bis zur ${auswahl.bisRechnung}. Rechnung`;
  return auswahl.mitAbgrenzung ? 'Summenblatt (alle Blätter einschließlich Abgrenzung)' : 'Summenblatt (alle Blätter)';
}

/** Summenblatt: je Position die Summen aus den gewählten Blättern mit Blattnachweis */
export interface SummenblattDruckOptionen {
  /** Blattnachweis (Blätter je Position) weglassen */
  ohneBlattnachweis?: boolean;
  /** Einheitspreis und Betrag (geprüft) drucken */
  mitPreisen?: boolean;
  /** Nur Positionen mit Korrekturen (eingereicht ≠ geprüft) */
  nurKorrekturen?: boolean;
  /** Detailberechnungen: Ansätze je Blatt unter der Blattsumme */
  details?: boolean;
  /** Zeilennummer des Blattes bei den Ansätzen (Rückweg zum Blatt) */
  zeilennummer?: boolean;
  /** Variablen als Kommentar („Variable = Ansatz“) bei den Ansätzen */
  variablen?: boolean;
  /** Neue Seite je Position */
  seiteJePosition?: boolean;
}

export async function exportSummenblattPdf(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = {}, o: SummenblattDruckOptionen = {}): Promise<Buffer> {
  const s = summenblatt(lv, auswahl);
  const titel = summenblattTitel(auswahl);
  const p = !!o.mitPreisen;
  const body: unknown[][] = [[
    { text: 'Pos.', bold: true }, { text: o.ohneBlattnachweis ? 'Kurztext' : 'Kurztext / Blätter', bold: true }, { text: 'EH', bold: true },
    { text: 'Auftrag', bold: true, alignment: 'right' }, { text: 'eingereicht', bold: true, alignment: 'right' }, { text: 'geprüft', bold: true, alignment: 'right' },
    ...(p ? [{ text: 'EP', bold: true, alignment: 'right' }, { text: 'Betrag', bold: true, alignment: 'right' }] : []),
  ]];
  let summe = 0n;
  const auswertungen = new Map<string, ReturnType<typeof blattAuswerten>>();
  /** bei „neue Seite je Position“: Tabellenzeilen je Position */
  const seiten: unknown[][][] = [];
  for (const z of s.zeilen) {
    if (o.nurKorrekturen && z.original === z.geprueft) continue;
    const betragZ = z.ep !== undefined ? betrag(z.geprueft, z.ep) : undefined;
    if (betragZ) summe += toScaled(betragZ, 2);
    body.push([
      { text: z.key, bold: true }, { text: z.stichwort, bold: true }, z.einheit ?? '',
      { text: f3(z.auftragsmenge), alignment: 'right', color: GRAU }, { text: f3(z.original), alignment: 'right' },
      { text: f3(z.geprueft), alignment: 'right', bold: true, color: z.original !== z.geprueft ? ROT : undefined },
      ...(p ? [{ text: z.ep !== undefined ? formatDecimal(z.ep, 2) : '', alignment: 'right' }, { text: betragZ ? formatDecimal(betragZ, 2) : '', alignment: 'right' }] : []),
    ]);
    if (!o.ohneBlattnachweis || o.details) for (const t of z.blaetter) {
      body.push([
        '', { text: `Blatt ${t.nr}${t.bauteil ? ` (${t.bauteil})` : ''}`, color: GRAU, fontSize: 8 }, '', '',
        { text: f3(t.original), alignment: 'right', color: GRAU, fontSize: 8 }, { text: f3(t.geprueft), alignment: 'right', color: GRAU, fontSize: 8 },
        ...(p ? ['', ''] : []),
      ]);
      if (!o.details) continue;
      const blatt = s.blaetter.find((b) => b.id === t.blattId);
      if (!blatt) continue;
      const a = auswertungen.get(blatt.id) ?? auswertungen.set(blatt.id, blattAuswerten(lv, blatt)).get(blatt.id)!;
      blatt.zeilen.forEach((bz, i) => {
        if (bz.position !== z.key) return;
        const e = a.zeilen[bz.id];
        const korr = !!bz.korrektur?.trim() || bz.gestrichen;
        const ansatz = `${o.zeilennummer ? `Z ${i + 1}: ` : ''}${o.variablen && bz.variable ? `${bz.variable} = ` : ''}${ansatzText(bz.formel, bz.faktor)}${bz.text ? `  '${bz.text}'` : ''}`;
        body.push([
          '', { stack: [{ text: ansatz, fontSize: 7.5, color: GRAU, decoration: korr ? 'lineThrough' : undefined }, ...(bz.korrektur?.trim() ? [{ text: `Korrektur: ${ansatzText(bz.korrektur, bz.faktor)}`, fontSize: 7.5, color: ROT }] : [])], margin: [8, 0, 0, 0] }, '', '',
          { text: bz.hilfe ? `(${f3(e?.original.wert)})` : f3(e?.original.wert), alignment: 'right', color: GRAU, fontSize: 7.5 },
          { text: bz.hilfe ? '' : f3(e?.geprueft.wert), alignment: 'right', color: korr ? ROT : GRAU, fontSize: 7.5 },
          ...(p ? ['', ''] : []),
        ]);
      });
    }
    if (o.seiteJePosition) seiten.push(body.splice(1));
  }
  if (p) body.push([{ text: 'Summe netto', bold: true, colSpan: 7 }, '', '', '', '', '', '', { text: formatDecimal(fromScaled(summe, 2), 2), bold: true, alignment: 'right' }]);
  const content: unknown[] = [
    { text: titel, fontSize: 15, bold: true, margin: [0, 0, 0, 2] },
    { text: lvTitel(lv), color: GRAU, margin: [0, 0, 0, 4] },
    { text: `${s.blaetter.length} Blätter: ${s.blaetter.map((b) => b.nr).join(', ') || '–'}`, color: GRAU, margin: [0, 0, 0, 10] },
    ...(!s.zeilen.length ? [{ text: 'Keine Aufmaßzeilen.', italics: true }]
      : o.seiteJePosition ? seiten.map((zeilen, i) => ({ table: { headerRows: 1, widths: p ? [50, '*', 24, 52, 52, 52, 48, 60] : [55, '*', 28, 62, 62, 62], body: [body[0], ...zeilen, ...(i === seiten.length - 1 ? body.slice(1) : [])] }, layout: 'lightHorizontalLines', ...(i > 0 ? { pageBreak: 'before' } : {}) }))
      : [{ table: { headerRows: 1, widths: p ? [50, '*', 24, 52, 52, 52, 48, 60] : [55, '*', 28, 62, 62, 62], body }, layout: 'lightHorizontalLines' }]),
  ];
  if (s.unbekannt.length) content.push({ text: `Zeilen zu Positionen, die nicht im LV sind: ${s.unbekannt.join(', ')}`, color: ROT, margin: [0, 8, 0, 0] });
  return pdfAusDefinition({
    pageSize: 'A4', pageMargins: [40, 50, 40, 50],
    header: { text: `${titel} – ${lv.kenndaten.vorhaben ?? ''}`, fontSize: 8, color: GRAU, margin: [40, 20, 40, 0] },
    footer: fusszeile('Aufgestellt: ____________________   Geprüft: ____________________'),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}

/** Summenblatt, Blattverzeichnis und Korrekturprotokoll als Arbeitsmappe */
export async function exportSummenblattXlsx(lv: Leistungsverzeichnis, auswahl: BlattAuswahl = {}): Promise<Buffer> {
  const s = summenblatt(lv, auswahl);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Summenblatt', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`${summenblattTitel(auswahl)} – ${lvTitel(lv)}`]).font = { bold: true, size: 13 };
  ws.addRow([`Blätter: ${s.blaetter.map((b) => b.nr).join(', ')}`]);
  // Bei einem Abrechnungszeitraum ab 2: Summe aus den vorherigen Leistungszeiträumen und Zuwachs dieses Zeitraums
  const vor = auswahl.bisRechnung && auswahl.bisRechnung > 1
    ? new Map(summenblatt(lv, { ...auswahl, bisRechnung: auswahl.bisRechnung - 1, blattIds: undefined }).zeilen.map((z) => [z.key, Number(z.geprueft)]))
    : undefined;
  ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'EP', 'Auftragsmenge', 'eingereicht', 'geprüft', 'Differenz Prüfung', 'Betrag geprüft', 'ungeprüfte Zeilen', ...(vor ? ['Vorperioden geprüft', 'dieser Zeitraum'] : [])]).font = { bold: true };
  ws.columns = [{ width: 13 }, { width: 44 }, { width: 6 }, { width: 11 }, { width: 14 }, { width: 13 }, { width: 13 }, { width: 14 }, { width: 15 }, { width: 10 }, { width: 15 }, { width: 15 }];
  for (const z of s.zeilen) {
    const v = vor?.get(z.key) ?? 0;
    const r = ws.addRow([z.key, z.stichwort, z.einheit, Number(z.ep ?? 0), Number(z.auftragsmenge ?? 0), Number(z.original), Number(z.geprueft), Number(z.geprueft) - Number(z.original), null, z.ungeprueft || null, ...(vor ? [v, null] : [])]);
    r.getCell(9).value = { formula: `D${r.number}*G${r.number}`, result: Math.round(Number(z.ep ?? 0) * Number(z.geprueft) * 100) / 100 };
    if (vor) r.getCell(12).value = { formula: `G${r.number}-K${r.number}`, result: Math.round((Number(z.geprueft) - v) * 1000) / 1000 };
  }
  for (const c of [5, 6, 7, 8, 11, 12]) ws.getColumn(c).numFmt = '#,##0.000';
  for (const c of [4, 9]) ws.getColumn(c).numFmt = '#,##0.00';

  const bl = wb.addWorksheet('Blätter', { views: [{ state: 'frozen', ySplit: 1 }] });
  bl.addRow(['Blatt', 'Pos.-Nr.', 'Zeile', 'Text', 'Ansatz', 'Korrektur', 'gestrichen', 'eingereicht', 'geprüft', 'Vermerk', 'Bauteil', 'Abrechnungszeitraum', 'Status']).font = { bold: true };
  bl.columns = [{ width: 7 }, { width: 13 }, { width: 6 }, { width: 28 }, { width: 28 }, { width: 22 }, { width: 9 }, { width: 12 }, { width: 12 }, { width: 24 }, { width: 14 }, { width: 18 }, { width: 11 }];
  for (const b of s.blaetter) {
    const a = blattAuswerten(lv, b);
    b.zeilen.forEach((z, i) => {
      const e = a.zeilen[z.id]!;
      bl.addRow([b.nr, z.position, i + 1, z.text ?? '', z.variable ? `${z.variable} = ${ansatzText(z.formel, z.faktor)}` : ansatzText(z.formel, z.faktor), z.korrektur ?? '', z.gestrichen ? 'ja' : '',
        e.original.wert === undefined ? 'Fehler' : Number(e.original.wert), e.geprueft.wert === undefined ? 'Fehler' : Number(e.geprueft.wert),
        z.vermerk ?? '', b.bauteil ?? '', zeitraumText(b), STATUS[b.status]]);
    });
  }
  for (const c of [8, 9]) bl.getColumn(c).numFmt = '#,##0.000';

  const kp = wb.addWorksheet('Korrekturen');
  kp.addRow(['Blatt', 'Pos.-Nr.', 'Text', 'Ansatz', 'Korrektur', 'gestrichen', 'eingereicht', 'geprüft', 'Differenz', 'Vermerk']).font = { bold: true };
  kp.columns = [{ width: 7 }, { width: 13 }, { width: 28 }, { width: 28 }, { width: 22 }, { width: 9 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 30 }];
  const ids = new Set(s.blaetter.map((b) => b.id));
  for (const e of korrekturprotokoll(lv, { mitAbgrenzung: true }).filter((x) => ids.has(x.blattId))) {
    kp.addRow([e.blattNr, e.position, e.text ?? '', e.ansatz, e.korrektur ?? '', e.gestrichen ? 'ja' : '', Number(e.original ?? 0), Number(e.geprueft ?? 0), Number(e.differenz ?? 0), e.vermerk ?? '']);
  }
  for (const c of [7, 8, 9]) kp.getColumn(c).numFmt = '#,##0.000';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Mengenvergleich Auftrag – Prognose – Aufmaß – abgerechnet */
export async function exportMengenvergleichXlsx(lv: Leistungsverzeichnis, optionen: { schwelleProzent?: string } = {}): Promise<Buffer> {
  const v = mengenvergleich(lv, optionen);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mengenvergleich', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`Mengenvergleich – ${lvTitel(lv)}`]).font = { bold: true, size: 13 };
  ws.addRow([`Markiert: Mengenänderung über ${f2(v.schwelleProzent)} %`]);
  ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'EP', 'Auftrag', 'Prognose', 'Aufmaß', 'abgerechnet', 'Differenz', 'Differenz %', 'Mehr-/Minderkosten']).font = { bold: true };
  ws.columns = [{ width: 13 }, { width: 44 }, { width: 6 }, { width: 11 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 11 }, { width: 16 }];
  const n = (x?: string) => (x === undefined ? null : Number(x));
  for (const z of v.zeilen) {
    const r = ws.addRow([z.key, z.stichwort, z.einheit, n(z.ep), n(z.auftrag), n(z.prognose), n(z.aufmass), n(z.abgerechnet), n(z.differenz), n(z.differenzProzent), n(z.differenzBetrag)]);
    if (z.ueberSchwelle) r.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE68A' } }; });
  }
  ws.addRow([]);
  ws.addRow(['', 'Mehrkosten', '', '', '', '', '', '', '', '', Number(v.mehrkosten)]).font = { bold: true };
  ws.addRow(['', 'Minderkosten', '', '', '', '', '', '', '', '', Number(v.minderkosten)]).font = { bold: true };
  for (const c of [5, 6, 7, 8, 9]) ws.getColumn(c).numFmt = '#,##0.000';
  for (const c of [4, 10, 11]) ws.getColumn(c).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
