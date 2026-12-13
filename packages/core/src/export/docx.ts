/**
 * Word-Export (DOCX) des Leistungsverzeichnisses – gleicher Aufbau wie der
 * PDF-Ausdruck (Deckblatt, Inhaltsverzeichnis, LV, Zusammenstellung), aber
 * weiter bearbeitbar. Überschriften als Formatvorlagen „Überschrift 1/2“,
 * damit Word das Inhaltsverzeichnis aktualisieren kann.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
  type FileChild,
  type IRunOptions,
} from 'docx';
import { BETEILIGTE, beteiligterKurz, beteiligterLesen } from '../beteiligte.js';
import { positionsbetrag, zaehltZurSumme, zusammenstellung } from '../calc.js';
import { positionsnummer, type Leistungsverzeichnis, type Position, type RichNode, type RichText } from '../model.js';
import { formatDecimal } from '../util/decimal.js';

export interface DocxExportOptions {
  langtext?: boolean;
  mitPreisen?: boolean;
  titel?: string;
}

const PZ_TEXT: Record<string, string> = {
  eventualposition: 'Eventualposition', wahlposition: 'Wahlposition', grundposition: 'Grundposition',
};

type Stil = Pick<IRunOptions, 'bold' | 'italics' | 'underline' | 'superScript' | 'subScript' | 'highlight'>;

/** RichText → Absätze */
function richAbsaetze(rt: RichText | undefined, einzug = 0, groesse = 19): Paragraph[] {
  const out: Paragraph[] = [];
  let runs: TextRun[] = [];
  const flush = () => { if (runs.length) out.push(new Paragraph({ children: runs, indent: { left: einzug }, spacing: { after: 40 } })); runs = []; };
  const inline = (nodes: RichNode[], stil: Stil) => {
    for (const n of nodes) {
      if (typeof n === 'string') { runs.push(new TextRun({ text: n.replace(/\s*\r?\n\s*/g, ' '), size: groesse, ...stil })); continue; }
      switch (n.tag) {
        case 'br': runs.push(new TextRun({ break: 1, size: groesse })); break;
        case 'b': inline(n.children, { ...stil, bold: true }); break;
        case 'i': inline(n.children, { ...stil, italics: true }); break;
        case 'u': inline(n.children, { ...stil, underline: {} }); break;
        case 'sup': inline(n.children, { ...stil, superScript: true }); break;
        case 'sub': inline(n.children, { ...stil, subScript: true }); break;
        case 'al': inline(n.children.length ? n.children : [' '], { ...stil, highlight: 'lightGray' }); break;
        case 'bl': case 'blo':
          if (n.children.length) inline(n.children, { ...stil, underline: {} });
          else runs.push(new TextRun({ text: '..............................', size: groesse, ...stil }));
          break;
        default: inline(n.children, stil);
      }
    }
  };
  const block = (n: RichNode) => {
    if (typeof n === 'string') { if (n.trim()) inline([n], {}); return; }
    if (n.tag === 'ul' || n.tag === 'ol') { for (const li of n.children) block(li); return; }
    if (n.tag === 'li') { flush(); runs.push(new TextRun({ text: '– ', size: groesse })); inline(n.children, {}); flush(); return; }
    if (n.tag === 'p' || /^h\d$/.test(n.tag)) { flush(); inline(n.children, /^h\d$/.test(n.tag) ? { bold: true } : {}); flush(); return; }
    inline([n], {});
  };
  for (const n of rt ?? []) block(n);
  flush();
  return out;
}

const OHNE_RAHMEN = { top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } };
const LINIE = { ...OHNE_RAHMEN, bottom: { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB' } };

function zelle(text: string | Paragraph[], breite: number, opt: { rechts?: boolean; fett?: boolean; rahmen?: typeof LINIE } = {}): TableCell {
  return new TableCell({
    width: { size: breite, type: WidthType.DXA },
    borders: opt.rahmen ?? OHNE_RAHMEN,
    children: typeof text === 'string'
      ? [new Paragraph({ alignment: opt.rechts ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text, bold: opt.fett, size: 19 })] })]
      : text,
  });
}

function summenTabelle(lv: Leistungsverzeichnis, mitPreisen: boolean): Table {
  const zs = zusammenstellung(lv);
  const v = (x: string) => (mitPreisen ? `${formatDecimal(x)} EUR` : '.................. EUR');
  const zeilen: [string, string, boolean?][] = [
    ['Gesamtsumme netto', v(zs.leistungssumme)],
    [`Nachlass ${mitPreisen ? formatDecimal(zs.nachlassProzent, 3) : '.......'} %`, v(zs.nachlassBetrag)],
    ['Leistungssumme netto', v(zs.gesamtpreisNetto)],
    [`Umsatzsteuer ${zs.ustProzent} %`, v(zs.ust)],
    ['Angebotspreis brutto', v(zs.angebotspreisBrutto), true],
  ];
  return new Table({
    width: { size: 9000, type: WidthType.DXA },
    rows: zeilen.map(([a, b, f]) => new TableRow({ children: [zelle(a, 6000, { fett: f, rahmen: LINIE }), zelle(b, 3000, { rechts: true, fett: f, rahmen: LINIE })] })),
  });
}

function preisZeile(p: Position, mitPreisen: boolean): Paragraph {
  const eventual = !zaehltZurSumme(p);
  const ep = mitPreisen && p.einheitspreis !== undefined ? formatDecimal(p.einheitspreis) : '..............';
  const gb = eventual ? '*****' : mitPreisen && positionsbetrag(p) !== undefined ? formatDecimal(positionsbetrag(p)) : '..............';
  return new Paragraph({
    indent: { left: 1200 },
    spacing: { before: 40, after: 120 },
    tabStops: [{ type: TabStopType.RIGHT, position: 6600 }, { type: TabStopType.RIGHT, position: 9000 }],
    children: [new TextRun({ text: `${formatDecimal(p.menge)} ${p.einheit ?? ''}\tEP: ${ep}\tPP: ${gb}`, size: 19 })],
  });
}

export async function exportDocx(lv: Leistungsverzeichnis, opts: DocxExportOptions = {}): Promise<Buffer> {
  const langtext = opts.langtext ?? true;
  const mitPreisen = opts.mitPreisen ?? false;
  const k = lv.kenndaten;
  const kopf = `${k.vorhaben ?? ''} – ${[k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')}`;

  const deckblatt: FileChild[] = [
    new Paragraph({ spacing: { before: 1200, after: 300 }, children: [new TextRun({ text: opts.titel ?? 'AUSSCHREIBUNG / ANGEBOT', bold: true, size: 36 })] }),
    new Table({
      width: { size: 9000, type: WidthType.DXA },
      rows: [
        ['Gewerk:', [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')],
        ['Projekt:', k.vorhaben ?? ''],
        ...BETEILIGTE.filter((b) => k[b.rolle]).map((b) => [`${b.titel}:`, beteiligterKurz(beteiligterLesen(k[b.rolle]))]),
        ['Preisbasis:', k.preisbasis ?? ''],
        ['Bearbeitungsstand:', k.bearbeitungsstand ?? ''],
        ['Währung:', k.waehrung ?? 'EUR'],
      ].map(([a, b]) => new TableRow({ children: [zelle(a!, 2400), zelle(b!, 6600)] })),
    }),
    new Paragraph({ spacing: { before: 400, after: 120 }, children: [new TextRun({ text: 'ANGEBOTSSUMME', bold: true, size: 22 })] }),
    summenTabelle(lv, mitPreisen),
    new Paragraph({ spacing: { before: 600, after: 800 }, children: [new TextRun({ text: 'Bieter:', bold: true })] }),
    new Paragraph({
      tabStops: [{ type: TabStopType.CENTER, position: 2200 }, { type: TabStopType.CENTER, position: 6800 }],
      children: [new TextRun('\t______________________________\t______________________________'), new TextRun({ break: 1, text: '\tOrt, Datum\tStempel und Unterschrift' })],
    }),
    new Paragraph({ pageBreakBefore: true, spacing: { after: 120 }, children: [new TextRun({ text: 'Inhalt', bold: true, size: 26 })] }),
    new TableOfContents('Inhalt', { hyperlink: true, headingStyleRange: '1-2' }),
    new Paragraph({ children: [new TextRun({ text: '(Inhaltsverzeichnis in Word mit F9 aktualisieren)', italics: true, size: 16, color: '6B7280' })] }),
  ];

  const lvTeil: FileChild[] = [];
  let erste = true;
  for (const lg of lv.leistungsgruppen) {
    lvTeil.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: erste, children: [new TextRun(`${lg.nr}  ${lg.ueberschrift ?? ''}`)] }));
    erste = false;
    if (langtext) lvTeil.push(...richAbsaetze(lg.vorbemerkung, 0, 17));
    for (const ulg of lg.ulgs) {
      lvTeil.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(`${lg.nr}${ulg.nr}  ${ulg.ueberschrift ?? ''}`)] }));
      if (langtext) lvTeil.push(...richAbsaetze(ulg.vorbemerkung, 0, 17));
      for (const gt of ulg.grundtexte) {
        if (langtext && gt.grundtext?.langtext?.length) {
          lvTeil.push(new Paragraph({ spacing: { before: 160 }, children: [new TextRun({ text: `${lg.nr}${ulg.nr}${gt.nr}`, bold: true, size: 19 })] }));
          lvTeil.push(...richAbsaetze(gt.grundtext.langtext, 1200));
        }
        for (const pos of gt.positionen) {
          const nr = positionsnummer(lg, ulg, gt, pos) + (pos.mfv ?? '');
          const art = PZ_TEXT[pos.positionsart ?? ''];
          const kz = [pos.herkunftskennzeichen, pos.vorbemerkungskennzeichen].filter(Boolean).join(' ');
          const stichwort = pos.stichwort ?? [pos.stichwortKurz, pos.stichwortLuecke].filter(Boolean).join(' ');
          lvTeil.push(new Paragraph({
            spacing: { before: 120, after: 40 },
            keepNext: true,
            indent: { left: 1200, hanging: 1200 },
            tabStops: [{ type: TabStopType.LEFT, position: 1200 }],
            children: [
              new TextRun({ text: nr, size: 19 }),
              new TextRun({ text: `\t${stichwort}`, bold: true, size: 19 }),
              ...(art ? [new TextRun({ text: `  (${art})`, italics: true, size: 19 })] : []),
              ...(kz ? [new TextRun({ text: `  ${kz}`, size: 14, color: '6B7280' })] : []),
            ],
          }));
          if (langtext) lvTeil.push(...richAbsaetze(pos.langtext, 1200));
          if (pos.einheit !== undefined) lvTeil.push(preisZeile(pos, mitPreisen));
        }
      }
    }
  }

  const zs = zusammenstellung(lv);
  const schluss: FileChild[] = [
    new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun('Zusammenstellung')] }),
    new Table({
      width: { size: 9000, type: WidthType.DXA },
      rows: [
        new TableRow({ tableHeader: true, children: [zelle('LG', 900, { fett: true, rahmen: LINIE }), zelle('Bezeichnung', 5700, { fett: true, rahmen: LINIE }), zelle('Summe', 2400, { fett: true, rechts: true, rahmen: LINIE })] }),
        ...zs.leistungsgruppen.map((l) => new TableRow({ children: [zelle(l.nr, 900, { rahmen: LINIE }), zelle(l.ueberschrift ?? '', 5700, { rahmen: LINIE }), zelle(mitPreisen ? formatDecimal(l.summe) : '', 2400, { rechts: true, rahmen: LINIE })] })),
      ],
    }),
    new Paragraph({ spacing: { before: 300 }, children: [] }),
    summenTabelle(lv, mitPreisen),
  ];

  const doc = new Document({
    creator: 'Ausschreibung',
    title: kopf,
    features: { updateFields: true },
    styles: {
      default: { document: { run: { font: 'Arial', size: 19 } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', run: { bold: true, size: 26 }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', run: { bold: true, size: 22 }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
      ],
    },
    sections: [{
      properties: { page: { margin: { top: 1200, bottom: 1000, left: 1000, right: 800 } }, titlePage: true },
      headers: {
        default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: kopf, size: 16, color: '4B5563' })] })] }),
        first: new Header({ children: [new Paragraph({ children: [] })] }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            tabStops: [{ type: TabStopType.RIGHT, position: 10100 }],
            children: [
              new TextRun({ text: `Leistungsverzeichnis / ${k.waehrung ?? 'EUR'}\tSeite `, size: 16 }),
              new TextRun({ children: [PageNumber.CURRENT], size: 16 }),
              new TextRun({ text: ' von ', size: 16 }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16 }),
            ],
          })],
        }),
      },
      children: [...deckblatt, ...lvTeil, ...schluss],
    }],
  });
  return Packer.toBuffer(doc);
}
