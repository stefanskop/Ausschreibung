/**
 * PDF-Export (Ausdruck Leistungsverzeichnis) mit pdfmake.
 *
 * Aufbau: Deckblatt mit Projektdaten und Angebotssummen-Formular,
 * Inhaltsverzeichnis (LG/ULG), Leistungsverzeichnis mit Lang- oder Kurztext,
 * Zusammenstellung je LG.
 */
import { createRequire } from 'node:module';
import type { Leistungsverzeichnis, RichNode, RichText } from '../model.js';
import { positionsnummer } from '../model.js';
import { positionsbetrag, zaehltZurSumme, zusammenstellung } from '../calc.js';
import { formatDecimal } from '../util/decimal.js';
import { BETEILIGTE, beteiligterKurz, beteiligterLesen } from '../beteiligte.js';

const require = createRequire(import.meta.url);

type Content = Record<string, unknown> | string | Content[];

export interface PdfExportOptions {
  /** Langtext (Standard) oder Kurztext-LV */
  langtext?: boolean;
  /** Preise drucken (sonst leere Preisfelder für Bieter) */
  mitPreisen?: boolean;
  titel?: string;
}

let fontsLoaded = false;
function pdfmake() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pm = require('pdfmake');
  if (!fontsLoaded) {
    const roboto = require('pdfmake/fonts/Roboto');
    pm.addFonts(roboto);
    // Keine externen Ressourcen nachladen, lokal nur die Schriftdateien lesen
    const fontFiles = new Set<string>(Object.values(roboto.Roboto as Record<string, string>));
    pm.setUrlAccessPolicy(() => false);
    pm.setLocalAccessPolicy((path: string) => fontFiles.has(path));
    fontsLoaded = true;
  }
  return pm;
}

const PZ_TEXT: Record<string, string> = {
  eventualposition: 'Eventualposition',
  wahlposition: 'Wahlposition',
  grundposition: 'Grundposition',
};

export function buildPdfDefinition(lv: Leistungsverzeichnis, opts: PdfExportOptions = {}) {
  const langtext = opts.langtext ?? true;
  const k = lv.kenndaten;
  const kopf = `${k.vorhaben ?? ''} – ${[k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')}`;
  const content: Content[] = [];

  // Deckblatt
  content.push(
    { text: opts.titel ?? 'AUSSCHREIBUNG / ANGEBOT', style: 'titel' },
    {
      table: {
        widths: [120, '*'],
        body: [
          ['Gewerk:', [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')],
          ['Projekt:', k.vorhaben ?? ''],
          ...BETEILIGTE.filter((b) => k[b.rolle]).map((b) => [`${b.titel}:`, beteiligterKurz(beteiligterLesen(k[b.rolle]))]),
          ['Preisbasis:', k.preisbasis ?? ''],
          ['Bearbeitungsstand:', k.bearbeitungsstand ?? ''],
          ['Währung:', k.waehrung ?? 'EUR'],
        ],
      },
      layout: 'noBorders',
      margin: [0, 10, 0, 20],
    },
    { text: 'ANGEBOTSSUMME', style: 'h2' },
    {
      table: {
        widths: ['*', 140],
        body: angebotssummeRows(lv, opts.mitPreisen ?? false),
      },
      layout: 'lightHorizontalLines',
      margin: [0, 5, 0, 30],
    },
    { text: 'Bieter:', bold: true, margin: [0, 10, 0, 40] },
    {
      columns: [
        { text: '______________________________\nOrt, Datum', alignment: 'center' },
        { text: '______________________________\nStempel und Unterschrift', alignment: 'center' },
      ],
    },
    { text: '', pageBreak: 'after' },
  );

  // Inhaltsverzeichnis
  content.push({ text: 'Inhalt', style: 'h1' });
  const toc: Content[] = [];
  for (const lg of lv.leistungsgruppen) {
    toc.push({ text: `${lg.nr}  ${lg.ueberschrift ?? ''}`, bold: true, margin: [0, 4, 0, 0] });
    for (const ulg of lg.ulgs) toc.push({ text: `${lg.nr}${ulg.nr}  ${ulg.ueberschrift ?? ''}`, margin: [15, 0, 0, 0] });
  }
  content.push({ stack: toc, fontSize: 9 }, { text: '', pageBreak: 'after' });

  // Leistungsverzeichnis
  for (const lg of lv.leistungsgruppen) {
    content.push({ text: `${lg.nr}  ${lg.ueberschrift ?? ''}`, style: 'h1', headlineLevel: 1 });
    if (langtext && lg.vorbemerkung?.length) content.push(richToPdf(lg.vorbemerkung, { fontSize: 8.5 }));
    for (const ulg of lg.ulgs) {
      content.push({ text: `${lg.nr}${ulg.nr}  ${ulg.ueberschrift ?? ''}`, style: 'h2', headlineLevel: 2 });
      if (langtext && ulg.vorbemerkung?.length) content.push(richToPdf(ulg.vorbemerkung, { fontSize: 8.5 }));
      for (const gt of ulg.grundtexte) {
        if (langtext && gt.grundtext?.langtext?.length) {
          content.push({
            columns: [
              { text: `${lg.nr}${ulg.nr}${gt.nr}`, width: 60, bold: true },
              { stack: [richToPdf(gt.grundtext.langtext)], width: '*' },
            ],
            margin: [0, 6, 0, 2],
          });
        }
        for (const pos of gt.positionen) {
          const nr = positionsnummer(lg, ulg, gt, pos) + (pos.mfv ?? '');
          const kz = [pos.herkunftskennzeichen, pos.vorbemerkungskennzeichen].filter(Boolean).join(' ');
          const art = PZ_TEXT[pos.positionsart ?? ''];
          const stichwort = pos.stichwort ?? [pos.stichwortKurz, pos.stichwortLuecke].filter(Boolean).join(' ');
          const body: Content[] = [{ text: [{ text: stichwort, bold: true }, art ? { text: `  (${art})`, italics: true } : ''] }];
          if (langtext && pos.langtext?.length) body.push(richToPdf(pos.langtext));
          if (pos.einheit !== undefined) body.push(preiszeile(pos.menge, pos.einheit, opts.mitPreisen ? pos.einheitspreis : undefined,
            opts.mitPreisen ? positionsbetrag(pos) : undefined, !zaehltZurSumme(pos)));
          content.push({
            columns: [
              { text: [nr, kz ? { text: `\n${kz}`, fontSize: 7, color: '#6b7280' } : ''], width: 60 },
              { stack: body, width: '*' },
            ],
            margin: [0, 4, 0, 4],
            unbreakable: !langtext,
          });
        }
      }
    }
  }

  // Zusammenstellung
  content.push({ text: 'Zusammenstellung', style: 'h1', pageBreak: 'before' });
  const zs = zusammenstellung(lv);
  content.push({
    table: {
      headerRows: 1,
      widths: [30, '*', 100],
      body: [
        [{ text: 'LG', bold: true }, { text: 'Bezeichnung', bold: true }, { text: 'Summe', bold: true, alignment: 'right' }],
        ...zs.leistungsgruppen.map((l) => [l.nr, l.ueberschrift, { text: opts.mitPreisen ? formatDecimal(l.summe) : '', alignment: 'right' }]),
      ],
    },
    layout: 'lightHorizontalLines',
  });
  content.push({ table: { widths: ['*', 140], body: angebotssummeRows(lv, opts.mitPreisen ?? false) }, layout: 'lightHorizontalLines', margin: [0, 15, 0, 0] });

  return {
    pageSize: 'A4',
    pageMargins: [50, 60, 40, 50],
    info: { title: kopf, creator: 'Ausschreibung' },
    header: (current: number) =>
      current === 1 ? '' : { text: kopf, fontSize: 8, margin: [50, 25, 40, 0], color: '#4b5563' },
    footer: (current: number, total: number) => ({
      columns: [
        { text: `Leistungsverzeichnis / ${k.waehrung ?? 'EUR'}`, fontSize: 8 },
        { text: `Seite ${current} von ${total}`, alignment: 'right', fontSize: 8 },
      ],
      margin: [50, 15, 40, 0],
    }),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 9.5, lineHeight: 1.15 },
    styles: {
      titel: { fontSize: 18, bold: true, margin: [0, 40, 0, 10] },
      h1: { fontSize: 13, bold: true, margin: [0, 12, 0, 6] },
      h2: { fontSize: 11, bold: true, margin: [0, 10, 0, 4] },
    },
  };
}

function angebotssummeRows(lv: Leistungsverzeichnis, mitPreisen: boolean) {
  const zs = zusammenstellung(lv);
  const v = (x: string) => ({ text: mitPreisen ? `${formatDecimal(x)} EUR` : '.................. EUR', alignment: 'right' });
  return [
    ['Gesamtsumme netto', v(zs.leistungssumme)],
    [`Nachlass ${mitPreisen ? formatDecimal(zs.nachlassProzent, 3) : '.......'} %`, v(zs.nachlassBetrag)],
    ['Leistungssumme netto', v(zs.gesamtpreisNetto)],
    [`Umsatzsteuer ${zs.ustProzent} %`, v(zs.ust)],
    [{ text: 'Angebotspreis brutto', bold: true }, v(zs.angebotspreisBrutto)],
  ];
}

function preiszeile(menge: string | undefined, eh: string, ep: string | undefined, gb: string | undefined, eventual: boolean): Content {
  return {
    columns: [
      { text: `${formatDecimal(menge)} ${eh}`, width: 90 },
      { text: `EP: ${ep !== undefined ? formatDecimal(ep) : '..............'}`, width: '*', alignment: 'right' },
      { text: `PP: ${eventual ? '*****' : gb !== undefined ? formatDecimal(gb) : '..............'}`, width: 120, alignment: 'right' },
    ],
    margin: [0, 3, 0, 0],
  };
}

/** RichText → pdfmake-Inhalt */
export function richToPdf(rt: RichText, style: Record<string, unknown> = {}): Content {
  const blocks: Content[] = [];
  let inline: Content[] = [];
  const flush = () => {
    if (inline.length) blocks.push({ text: inline });
    inline = [];
  };
  for (const n of rt) {
    if (typeof n === 'string' || !isBlockTag(n.tag)) {
      inline.push(...inlineToPdf([n], {}));
      continue;
    }
    flush();
    if (n.tag === 'ul' || n.tag === 'ol') {
      const items = n.children.filter((c) => typeof c !== 'string').map((li) => richToPdf((li as { children: RichNode[] }).children));
      blocks.push(n.tag === 'ul' ? { ul: items } : { ol: items });
    } else if (n.tag === 'li') {
      blocks.push({ ul: [richToPdf(n.children)] });
    } else {
      const parts = inlineToPdf(n.children, n.tag === 'h3' ? { bold: true } : {});
      blocks.push({ text: parts.length ? parts : ' ', margin: [0, 0, 0, 2] });
    }
  }
  flush();
  return { stack: blocks, ...style };
}

function isBlockTag(t: string) {
  return t === 'p' || t === 'ul' || t === 'ol' || t === 'li' || t === 'h1' || t === 'h2' || t === 'h3';
}

function inlineToPdf(nodes: RichNode[], marks: Record<string, unknown>): Content[] {
  const out: Content[] = [];
  for (const n of nodes) {
    if (typeof n === 'string') {
      const t = n.replace(/\s*\r?\n\s*/g, ' ');
      if (t) out.push({ text: t, ...marks });
      continue;
    }
    switch (n.tag) {
      case 'br': out.push({ text: '\n', ...marks }); break;
      case 'b': out.push(...inlineToPdf(n.children, { ...marks, bold: true })); break;
      case 'i': out.push(...inlineToPdf(n.children, { ...marks, italics: true })); break;
      case 'u': out.push(...inlineToPdf(n.children, { ...marks, decoration: 'underline' })); break;
      case 'sup': out.push(...inlineToPdf(n.children, { ...marks, sup: true })); break;
      case 'sub': out.push(...inlineToPdf(n.children, { ...marks, sub: true })); break;
      case 'al': out.push(...inlineToPdf(n.children, { ...marks, bold: true })); break;
      case 'bl':
      case 'blo': {
        const txt = n.children.length ? inlineToPdf(n.children, { ...marks, italics: true }) : [{ text: '______________________', ...marks }];
        out.push(...txt);
        break;
      }
      default: out.push(...inlineToPdf(n.children, marks));
    }
  }
  return out;
}

/** Erzeugt ein PDF aus einer pdfmake-Dokumentdefinition (gemeinsam mit anderen Ausdrucken genutzt). */
export async function pdfAusDefinition(def: Record<string, unknown>): Promise<Buffer> {
  const buf: Uint8Array = await pdfmake().createPdf(def).getBuffer();
  return Buffer.from(buf);
}

export async function exportPdf(lv: Leistungsverzeichnis, opts: PdfExportOptions = {}): Promise<Buffer> {
  const def = buildPdfDefinition(lv, opts);
  const buf: Uint8Array = await pdfmake().createPdf(def).getBuffer();
  return Buffer.from(buf);
}
