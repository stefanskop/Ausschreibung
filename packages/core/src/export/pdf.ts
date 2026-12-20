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
import { ausmassAuswerten } from '../mengenermittlung.js';
import { lvUmgebung } from '../ausmass-lv.js';
import { variantenzusammenstellung } from '../positionsarten.js';
import { wertungsMenge, type Mengenbasis } from '../vergabe.js';

const require = createRequire(import.meta.url);

type Content = Record<string, unknown> | string | Content[];

export interface PdfExportOptions {
  /** Langtext (Standard) oder Kurztext-LV */
  langtext?: boolean;
  /** Preise drucken (sonst leere Preisfelder für Bieter) */
  mitPreisen?: boolean;
  titel?: string;
  /** Mengenbasis: LV-Menge (Standard) oder Prognosemenge */
  mengenbasis?: Mengenbasis;
  /** Druckumfang: ganzes LV mit/ohne Zusammenstellung, nur Zusammenstellung; optional nur bestimmte LG */
  umfang?: 'mit-zusammenstellung' | 'ohne-zusammenstellung' | 'nur-zusammenstellung';
  lgs?: string[];
  /** Deckblatt mit Projektdaten (Standard: ja) */
  deckblatt?: boolean;
  /** Inhaltsverzeichnis (Standard: ja) */
  inhaltsverzeichnis?: boolean;
  /** Nummer der ersten Seite */
  ersteSeite?: number;
  /** Leer-LV: ohne Mengen und Preise */
  leer?: boolean;
  /** Mengenberechnung (Rechenansätze) unter der Position */
  mengenberechnung?: boolean;
  /** Zusammenstellung der Varianten (Wahlpositionen) anhängen */
  varianten?: boolean;
  /** Seitenumbruch vor jeder Leistungsgruppe bzw. Unterleistungsgruppe */
  umbruchLg?: boolean;
  umbruchUlg?: boolean;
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
  const umfang = opts.umfang ?? 'mit-zusammenstellung';
  const preise = (opts.mitPreisen ?? false) && !opts.leer;
  opts = { ...opts, mitPreisen: preise };
  const lgAuswahl = opts.lgs?.length ? new Set(opts.lgs) : undefined;
  const umg = opts.mengenberechnung ? lvUmgebung(lv) : undefined;
  const ersteSeite = Math.max(1, opts.ersteSeite ?? 1);
  const k = lv.kenndaten;
  const kopf = `${k.vorhaben ?? ''} – ${[k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')}`;
  const content: Content[] = [];

  // Deckblatt
  if (opts.deckblatt !== false) content.push(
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
  const lgs = lv.leistungsgruppen.filter((lg) => !lgAuswahl || lgAuswahl.has(lg.nr));
  if (opts.inhaltsverzeichnis !== false && umfang !== 'nur-zusammenstellung') {
  content.push({ text: 'Inhalt', style: 'h1' });
  const toc: Content[] = [];
  for (const lg of lgs) {
    toc.push({ text: `${lg.nr}  ${lg.ueberschrift ?? ''}`, bold: true, margin: [0, 4, 0, 0] });
    for (const ulg of lg.ulgs) toc.push({ text: `${lg.nr}${ulg.nr}  ${ulg.ueberschrift ?? ''}`, margin: [15, 0, 0, 0] });
  }
  content.push({ stack: toc, fontSize: 9 }, { text: '', pageBreak: 'after' });
  }

  // Ständige Vorbemerkungen (Allgemeine Projektdaten) vor der ersten Leistungsgruppe
  const staendig = lv.projektdaten?.staendigeVorbemerkungen?.trim();
  if (staendig && umfang !== 'nur-zusammenstellung') content.push({ text: 'Ständige Vorbemerkungen', style: 'h1' }, { text: staendig, fontSize: 8.5, margin: [0, 0, 0, 12] });

  // Leistungsverzeichnis
  for (const [li, lg] of (umfang === 'nur-zusammenstellung' ? [] : lgs).entries()) {
    content.push({ text: `${lg.nr}  ${lg.ueberschrift ?? ''}`, style: 'h1', headlineLevel: 1, ...(opts.umbruchLg && li > 0 ? { pageBreak: 'before' } : {}) });
    if (langtext && lg.vorbemerkung?.length) content.push(richToPdf(lg.vorbemerkung, { fontSize: 8.5 }));
    for (const [ui, ulg] of lg.ulgs.entries()) {
      content.push({ text: `${lg.nr}${ulg.nr}  ${ulg.ueberschrift ?? ''}`, style: 'h2', headlineLevel: 2, ...(opts.umbruchUlg && ui > 0 ? { pageBreak: 'before' } : {}) });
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
          if (opts.mengenberechnung && umg && pos.mengenermittlung?.length) {
            const a = ausmassAuswerten(pos.mengenermittlung, umg);
            body.push({
              table: { widths: ['*', 'auto', 60], body: pos.mengenermittlung.map((z) => {
                const w = a.zeilen[z.id];
                return [{ text: z.text ?? '', color: '#4b5563' }, { text: z.formel, font: 'Roboto' }, { text: w?.fehler ? 'Fehler' : z.hilfe ? `(${formatDecimal(w?.wert, 3)})` : formatDecimal(w?.wert, 3), alignment: 'right' }];
              }) },
              layout: 'noBorders', fontSize: 8, margin: [0, 2, 0, 0],
            });
          }
          if (pos.einheit !== undefined) {
            const menge = opts.leer ? undefined : wertungsMenge(pos, opts.mengenbasis);
            const pp = opts.mitPreisen ? (opts.mengenbasis && opts.mengenbasis !== 'lv' ? positionsbetrag({ ...pos, menge }) : positionsbetrag(pos)) : undefined;
            body.push(preiszeile(menge, pos.einheit, opts.mitPreisen ? pos.einheitspreis : undefined, pp, !zaehltZurSumme(pos), opts.leer));
          }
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
  if (umfang !== 'ohne-zusammenstellung') {
  content.push({ text: 'Zusammenstellung', style: 'h1', ...(content.length ? { pageBreak: 'before' } : {}) });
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
  }
  if (opts.varianten) {
    const vs = variantenzusammenstellung(lv);
    content.push({ text: 'Zusammenstellung der Varianten', style: 'h1', pageBreak: 'before' });
    if (!vs.length) content.push({ text: 'Keine Wahlpositionen vorhanden.', color: '#6b7280' });
    else content.push({
      table: { headerRows: 1, widths: [40, 30, '*', 90, 90], body: [
        ['ZZ', 'Var.', 'Wahlpositionen', { text: 'Leistungssumme', alignment: 'right' }, { text: 'Differenz', alignment: 'right' }].map((t) => (typeof t === 'string' ? { text: t, bold: true } : { ...t, bold: true })),
        ...vs.map((v) => [v.zz, v.variantennummer, v.positionen.join(', '), { text: opts.mitPreisen ? formatDecimal(v.leistungssumme) : '', alignment: 'right' }, { text: opts.mitPreisen ? formatDecimal(v.differenz) : '', alignment: 'right' }]),
      ] },
      layout: 'lightHorizontalLines',
    });
  }

  return {
    pageSize: 'A4',
    pageMargins: [50, 60, 40, 50],
    info: { title: kopf, creator: 'Ausschreibung' },
    header: (current: number) =>
      current === 1 && opts.deckblatt !== false ? '' : { text: kopf, fontSize: 8, margin: [50, 25, 40, 0], color: '#4b5563' },
    footer: (current: number, total: number) => ({
      columns: [
        { text: `${opts.titel ?? 'Leistungsverzeichnis'} / ${k.waehrung ?? 'EUR'}`, fontSize: 8 },
        { text: `Seite ${current + ersteSeite - 1} von ${total + ersteSeite - 1}`, alignment: 'right', fontSize: 8 },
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

function preiszeile(menge: string | undefined, eh: string, ep: string | undefined, gb: string | undefined, eventual: boolean, leer = false): Content {
  return {
    columns: [
      { text: leer ? `.......... ${eh}` : `${formatDecimal(menge)} ${eh}`, width: 90 },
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
