/**
 * Vergabevermerk: Dokumentation des Vergabeverfahrens (Verfahrenswahl,
 * eingeladene Bieter, Angebotsöffnung, Prüfung, Reihung, Zuschlag) als PDF
 * und als bearbeitbares Word-Dokument. Beide Ausgaben nutzen denselben
 * Inhalt aus `vergabevermerkInhalt`.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
  type FileChild,
} from 'docx';
import { beteiligterKurz, beteiligterLesen } from '../beteiligte.js';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal } from '../util/decimal.js';
import { leereVergabe, MENGENBASEN, preisspiegel } from '../vergabe.js';
import { BEURTEILUNGEN, GESAMTPREIS, vertieftePruefungStand } from '../vertiefte-pruefung.js';
import { teilvergabe } from '../teilvergabe.js';
import { bestbieter } from '../wertung.js';
import { pdfAusDefinition } from './pdf.js';

export interface VermerkTabelle {
  kopf: string[];
  zeilen: string[][];
  /** Spalten (Index), die rechtsbündig gesetzt werden */
  rechts: number[];
  /** relative Spaltenbreiten */
  breiten: number[];
}

export interface VermerkAbschnitt {
  titel: string;
  felder?: [string, string][];
  tabelle?: VermerkTabelle;
  text?: string;
}

export interface VermerkInhalt {
  titel: string;
  untertitel: string;
  abschnitte: VermerkAbschnitt[];
  ort?: string;
  verfasser?: string;
}

const datum = (iso?: string) => {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}${m[4] ? `, ${m[4]}:${m[5]} Uhr` : ''}`;
};
const eur = (v?: string) => (v === undefined || v === '' ? '' : `${formatDecimal(v)} €`);

export function vergabevermerkInhalt(lv: Leistungsverzeichnis): VermerkInhalt {
  const v = lv.vergabe ?? leereVergabe();
  const m = v.vermerk ?? {};
  const k = lv.kenndaten;
  const ps = preisspiegel(lv);
  const angebotVon = (bid: string) => v.angebote.find((a) => a.bieterId === bid);
  const bester = ps.bieter.find((b) => b.rang === 1);
  const bb = v.zuschlagskriterien?.length ? bestbieter(lv) : undefined;
  const bestbieterId = bb?.bieter.find((b) => b.rang === 1)?.bieterId;
  const vorschlagId = v.vorschlagBieterId ?? bestbieterId ?? bester?.bieterId;
  const vorschlag = ps.bieter.find((b) => b.bieterId === vorschlagId);
  const ag = k.auftraggeber ? beteiligterKurz(beteiligterLesen(k.auftraggeber)) : '';
  const vs = k.vergebendeStelle ? beteiligterKurz(beteiligterLesen(k.vergebendeStelle)) : '';
  const abschnitte: VermerkAbschnitt[] = [];

  abschnitte.push({
    titel: 'Gegenstand',
    felder: [
      ['Vorhaben', k.vorhaben ?? ''],
      ['Leistung', [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')],
      ...(ag ? [['Auftraggeber', ag] as [string, string]] : []),
      ...(vs ? [['Vergebende Stelle', vs] as [string, string]] : []),
      ['Geschätzter Auftragswert netto', eur(m.geschaetzterWert)],
    ],
  });

  abschnitte.push({
    titel: 'Vergabeverfahren',
    felder: [
      ['Verfahrensart', m.verfahren ?? ''],
      ['Begründung der Verfahrenswahl', m.verfahrensbegruendung ?? ''],
      ['Bekanntmachung / Einladung am', datum(m.bekanntmachungAm)],
      ['Ende der Angebotsfrist', datum(m.angebotsfristBis)],
      ['Zuschlagsprinzip', m.zuschlagsprinzip === 'bestbieter' ? 'Bestbieterprinzip' : m.zuschlagsprinzip === 'billigst' ? 'Billigstbieterprinzip' : ''],
      ...((m.zuschlagsprinzip === 'bestbieter' || m.kriterien) && !v.zuschlagskriterien?.length ? [['Zuschlagskriterien', m.kriterien ?? ''] as [string, string]] : []),
      ...(v.mengenbasis && v.mengenbasis !== 'lv' ? [['Mengenbasis der Wertung', MENGENBASEN.find((m) => m.wert === v.mengenbasis)?.text ?? 'Prognosemengen'] as [string, string]] : []),
    ],
  });

  abschnitte.push({
    titel: 'Eingeladene bzw. teilnehmende Unternehmen',
    tabelle: {
      kopf: ['Unternehmen', 'Ort', 'Unterlagen versendet', 'Angebot'],
      zeilen: v.bieter.map((b) => {
        const a = angebotVon(b.id);
        return [b.name, b.ort ?? '', datum(b.versendetAm), a ? (datum(a.eingelangtAm) || 'eingelangt') : 'kein Angebot'];
      }),
      rechts: [],
      breiten: [3, 2, 1.5, 1.5],
    },
  });

  abschnitte.push({
    titel: 'Angebotsöffnung',
    felder: [
      ['Zeitpunkt', datum(m.oeffnungAm)],
      ['Teilnehmer', m.oeffnungTeilnehmer ?? ''],
    ],
    tabelle: {
      kopf: ['Bieter', 'Angebotspreis laut Bieter', 'Nachlass'],
      zeilen: ps.bieter.map((b) => {
        const a = angebotVon(b.bieterId);
        return [b.name, eur(a?.summeBieter), b.nachlassProzent === '0' ? '' : b.nachlassProzent];
      }),
      rechts: [1, 2],
      breiten: [3, 2, 1],
    },
  });

  const pruefung = ps.bieter.map((b) => {
    const a = angebotVon(b.bieterId);
    const befund: string[] = [];
    if (b.ausgeschieden) befund.push('ausgeschieden');
    else if (!b.vollstaendig) befund.push('unvollständig');
    else befund.push('vollständig');
    if (b.teilangebot) befund.push(`Teilangebot LG ${b.teilangebot.join(', ')}`);
    if (a?.summeBieter !== undefined && a.summeBieter !== b.netto) befund.push(`Rechenprüfung: ${eur(a.summeBieter)} → ${eur(b.netto)}`);
    if (b.auffaellig) befund.push(`${b.auffaellig} auffällige Einheitspreise`);
    if (a?.anmerkung) befund.push(a.anmerkung);
    return [b.name, befund.join('; ')];
  });
  abschnitte.push({
    titel: 'Angebotsprüfung',
    tabelle: { kopf: ['Bieter', 'Ergebnis der Prüfung'], zeilen: pruefung, rechts: [], breiten: [2, 5] },
    text: `Auffällig sind Einheitspreise, die mehr als ${formatDecimal(ps.grenzeProzent, 0)} % vom Median aller Angebote abweichen oder 0 sind; sie wurden auf Plausibilität geprüft.`,
  });

  for (const b of ps.bieter) {
    const p = v.vertiefte?.[b.bieterId];
    const st = vertieftePruefungStand(lv, b.bieterId);
    if (!p || !st?.punkte.length) continue;
    abschnitte.push({
      titel: `Vertiefte Angebotsprüfung ${b.name}`,
      felder: [
        ['Aufklärung verlangt am', [datum(p.aufklaerungAm), p.antwortBis && `Frist bis ${datum(p.antwortBis)}`].filter(Boolean).join(', ')],
        ['Antwort eingelangt am', datum(p.antwortAm)],
        ['Ergebnis', p.ergebnis === 'in-ordnung' ? 'Preise nachvollziehbar, Angebot bleibt in der Wertung' : p.ergebnis === 'ausscheiden' ? 'Preise nicht nachvollziehbar, Angebot auszuscheiden' : 'offen'],
        ['Begründung', p.begruendung ?? ''],
        ...(p.geprueftVon ? [['Geprüft von', p.geprueftVon] as [string, string]] : []),
      ],
      tabelle: {
        kopf: ['Position', 'Preis', 'Grund der Prüfung', 'Antwort des Bieters', 'Beurteilung'],
        zeilen: st.punkte.map((x) => [
          x.schluessel === GESAMTPREIS ? 'Gesamtpreis' : `${x.schluessel} ${x.stichwort}`.trim(), eur(x.ep), x.grund, x.antwort ?? '',
          [x.beurteilung ? BEURTEILUNGEN[x.beurteilung] : 'offen', x.anmerkung].filter(Boolean).join(': '),
        ]),
        rechts: [1],
        breiten: [2, 1.2, 1.8, 2.6, 2],
      },
    });
  }

  const reihung = [...ps.bieter].sort((a, b) => (a.rang ?? 999) - (b.rang ?? 999));
  abschnitte.push({
    titel: 'Reihung der Angebote (geprüfte Preise)',
    tabelle: {
      kopf: ['Rang', 'Bieter', 'Summe netto', 'Nachlass', 'Gesamtpreis netto', 'Differenz'],
      zeilen: reihung.map((b) => [
        b.rang ? `${b.rang}.` : b.ausgeschieden ? 'ausg.' : b.teilangebot ? 'Teil' : 'unv.',
        b.name, eur(b.summe), eur(b.nachlass), eur(b.netto),
        b.differenzZumBesten !== undefined ? `${formatDecimal(b.differenzZumBesten)} (${formatDecimal(b.differenzProzent, 1)} %)` : '',
      ]),
      rechts: [2, 3, 4, 5],
      breiten: [0.6, 2.6, 1.5, 1.2, 1.5, 1.6],
    },
  });

  if (bb) {
    const reihe = [...bb.bieter].sort((a, b) => (a.rang ?? 999) - (b.rang ?? 999));
    abschnitte.push({
      titel: 'Bestbieterermittlung',
      felder: bb.kriterien.map((x) => [x.bezeichnung, `${formatDecimal(x.gewicht, 0)} %${x.art === 'preis' ? (x.formel === 'abstand' ? ' – Preis, Abstand zum Billigstpreis' : ' – Preis, Billigstpreis / Angebotspreis') : ` – bis ${formatDecimal(x.maxPunkte ?? '100', 0)} Punkte`}${x.beschreibung ? `; ${x.beschreibung}` : ''}`] as [string, string]),
      tabelle: {
        kopf: ['Rang', 'Bieter', ...bb.kriterien.map((x) => x.bezeichnung), 'Punkte'],
        zeilen: reihe.map((z) => [z.rang ? `${z.rang}.` : '', z.name, ...z.kriterien.map((x) => (x.gewichtet !== undefined ? formatDecimal(x.gewichtet) : '–')), z.gesamt !== undefined ? formatDecimal(z.gesamt) : '–']),
        rechts: [...bb.kriterien.map((_, i) => i + 2), bb.kriterien.length + 2],
        breiten: [0.6, 2.4, ...bb.kriterien.map(() => 1.2), 1],
      },
      text: bb.fehler.length ? bb.fehler.join(' ') : 'Gewichtete Punkte je Kriterium (Erfüllungsgrad × Gewicht), höchstens 100 Punkte. Bei Punktegleichstand entscheidet der niedrigere Preis.',
    });
  }

  const lgMitTeil = ps.lgSummen.filter((l) => ps.bieter.some((b) => b.teilangebot?.includes(l.nr)));
  if (lgMitTeil.length) {
    abschnitte.push({
      titel: 'Wertung je Leistungsgruppe (Teilangebote)',
      tabelle: {
        kopf: ['LG', ...ps.bieter.map((b) => b.name)],
        zeilen: lgMitTeil.map((l) => [`${l.nr} ${l.ueberschrift}`, ...l.summen.map((s, i) => (l.vollstaendig[i] ? `${formatDecimal(String((Number(s) + Number(l.nachlaesse[i])).toFixed(2)))}${l.rang[i] ? ` (${l.rang[i]}.)` : ''}` : '–'))]),
        rechts: ps.bieter.map((_, i) => i + 1),
        breiten: [2.5, ...ps.bieter.map(() => 1.5)],
      },
    });
  }

  if (ps.varianten.length) {
    abschnitte.push({
      titel: 'Wertung der Varianten (Wahlpositionen)',
      tabelle: {
        kopf: ['Variante', ...ps.bieter.map((b) => b.name)],
        zeilen: ps.varianten.map((x) => [`ZZ ${x.zz}${x.variantennummer ? ` / V ${x.variantennummer}` : ''}`, ...x.netto.map((n, i) => (n === undefined ? '–' : `${formatDecimal(n)}${x.rang[i] ? ` (${x.rang[i]}.)` : ''}`))]),
        rechts: ps.bieter.map((_, i) => i + 1),
        breiten: [1.5, ...ps.bieter.map(() => 1.5)],
      },
      text: 'Gesamtpreis netto bei Ausführung der jeweiligen Wahlpositionen statt der zugehörigen Normalpositionen (Nachlass anteilig).',
    });
  }

  const teil = v.teilvergabe ? teilvergabe(lv) : undefined;
  if (teil?.auftraege.length) {
    abschnitte.push({
      titel: 'Teilvergabe nach Leistungsgruppen',
      tabelle: {
        kopf: ['Für den Zuschlag vorgesehen', 'Leistungsgruppen', 'Summe netto', 'Nachlass', 'Gesamtpreis netto'],
        zeilen: [
          ...teil.auftraege.map((a) => [a.name, a.lgs.join(', '), eur(a.summe), eur(a.nachlass), eur(a.netto)]),
          ['Summe', teil.offen.length ? `ohne LG ${teil.offen.join(', ')}` : '', '', '', eur(teil.netto)],
        ],
        rechts: [2, 3, 4],
        breiten: [2.6, 1.8, 1.5, 1.2, 1.6],
      },
      text: teil.gesamt ? `Günstigstes Angebot eines einzelnen Bieters über dieselben Leistungsgruppen: ${teil.gesamt.name}, ${eur(teil.gesamt.netto)}.` : undefined,
    });
  }

  abschnitte.push({
    titel: 'Zuschlagsentscheidung',
    felder: [
      ['Für den Zuschlag vorgesehen', teil?.auftraege.length ? `Teilvergabe an ${teil.auftraege.map((a) => a.name).join(', ')} – Gesamtpreis netto ${eur(teil.netto)}` : vorschlag ? `${vorschlag.name} – Gesamtpreis netto ${eur(vorschlag.netto)}` : ''],
      ['Begründung', m.begruendung ?? (teil?.auftraege.length ? '' : vorschlag && bestbieterId === vorschlag.bieterId ? 'Höchste Punktezahl nach den festgelegten Zuschlagskriterien (Bestbieter).' : vorschlag && vorschlag.rang === 1 && m.zuschlagsprinzip !== 'bestbieter' ? 'Billigstes Angebot nach Prüfung.' : '')],
      ['Zuschlagsentscheidung am', datum(m.zuschlagsentscheidungAm)],
      ['Zuschlag erteilt am', datum(m.zuschlagAm)],
    ],
  });

  return {
    titel: 'Vergabevermerk',
    untertitel: [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '),
    abschnitte,
    ort: m.ort,
    verfasser: m.verfasser,
  };
}

export const exportVergabevermerkPdf = (lv: Leistungsverzeichnis) => vermerkPdf(vergabevermerkInhalt(lv));
export const exportVergabevermerkDocx = (lv: Leistungsverzeichnis) => vermerkDocx(vergabevermerkInhalt(lv));

/** Niederschrift über die Angebotsöffnung: eingelangte Angebote mit verlesenen Preisen und Nachlässen */
export function oeffnungsprotokollInhalt(lv: Leistungsverzeichnis): VermerkInhalt {
  const v = lv.vergabe ?? leereVergabe();
  const m = v.vermerk ?? {};
  const k = lv.kenndaten;
  const angebotVon = (bid: string) => v.angebote.find((a) => a.bieterId === bid);
  const zeilen = v.bieter.map((b, i) => {
    const a = angebotVon(b.id);
    const nl = a ? [a.nachlassProzent && a.nachlassProzent !== '0' ? `${formatDecimal(a.nachlassProzent, 2)} %` : '', a.lgNachlaesse && Object.keys(a.lgNachlaesse).length ? 'je LG' : ''].filter(Boolean).join(', ') : '';
    return [String(i + 1), [b.name, b.ort].filter(Boolean).join(', '), a ? datum(a.eingelangtAm) || 'eingelangt' : 'kein Angebot', a ? eur(a.summeBieter) : '', nl, a?.teilangebotLgs?.length ? `Teilangebot LG ${a.teilangebotLgs.join(', ')}` : ''];
  });
  const vs = k.vergebendeStelle ? beteiligterKurz(beteiligterLesen(k.vergebendeStelle)) : '';
  return {
    titel: 'Niederschrift über die Angebotsöffnung',
    untertitel: [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '),
    abschnitte: [
      { titel: 'Öffnung', felder: [['Vergebende Stelle', vs], ['Ende der Angebotsfrist', datum(m.angebotsfristBis)], ['Beginn der Öffnung', datum(m.oeffnungAm)], ['Anwesend', m.oeffnungTeilnehmer ?? ''], ['Verfahrensart', m.verfahren ?? '']] },
      {
        titel: 'Eingelangte Angebote',
        tabelle: { kopf: ['Nr.', 'Bieter', 'Eingang', 'Gesamtpreis laut Angebot', 'Nachlass', 'Anmerkung'], zeilen, rechts: [3, 4], breiten: [0.4, 3, 1.4, 1.6, 1, 1.6] },
        text: 'Die Preise sind die vom Bieter angegebenen Gesamtpreise ohne Umsatzsteuer, vor der Prüfung der Angebote.',
      },
      { titel: 'Feststellungen', text: ' ' },
    ],
    ort: m.ort,
    verfasser: m.verfasser,
  };
}

export const exportOeffnungsprotokollPdf = (lv: Leistungsverzeichnis) => vermerkPdf(oeffnungsprotokollInhalt(lv));
export const exportOeffnungsprotokollDocx = (lv: Leistungsverzeichnis) => vermerkDocx(oeffnungsprotokollInhalt(lv));

export async function vermerkPdf(inh: VermerkInhalt): Promise<Buffer> {
  const content: unknown[] = [
    { text: inh.titel, fontSize: 18, bold: true, margin: [0, 0, 0, 4] },
    { text: inh.untertitel, fontSize: 11, margin: [0, 0, 0, 14] },
  ];
  const linien = { hLineWidth: () => 0.3, vLineWidth: () => 0, hLineColor: () => '#d1d5db', paddingTop: () => 3, paddingBottom: () => 3 };
  inh.abschnitte.forEach((a, n) => {
    content.push({ text: `${n + 1}. ${a.titel}`, fontSize: 12, bold: true, margin: [0, 12, 0, 6], keepWithNext: true });
    if (a.felder?.length) {
      content.push({ table: { widths: [150, '*'], body: a.felder.map(([l, w]) => [{ text: l, color: '#4b5563' }, w || { text: '—', color: '#9ca3af' }]) }, layout: 'noBorders', margin: [0, 0, 0, 6] });
    }
    if (a.tabelle) {
      const t = a.tabelle;
      const summe = t.breiten.reduce((x, y) => x + y, 0);
      content.push({
        table: {
          headerRows: 1,
          widths: t.breiten.map((b) => `${((b / summe) * 100).toFixed(1)}%`),
          body: [
            t.kopf.map((h, i) => ({ text: h, bold: true, fillColor: '#f3f4f6', alignment: t.rechts.includes(i) ? 'right' : 'left' })),
            ...(t.zeilen.length ? t.zeilen.map((z) => z.map((c, i) => ({ text: c, alignment: t.rechts.includes(i) ? 'right' : 'left' }))) : [[{ text: 'keine Einträge', italics: true, colSpan: t.kopf.length }, ...Array(t.kopf.length - 1).fill({})]]),
          ],
        },
        layout: linien,
      });
    }
    if (a.text) content.push({ text: a.text, fontSize: 8, color: '#4b5563', margin: [0, 4, 0, 0] });
  });
  content.push({
    margin: [0, 40, 0, 0],
    unbreakable: true,
    columns: [
      { width: '*', stack: [{ text: [inh.ort, datum(new Date().toISOString().slice(0, 10))].filter(Boolean).join(', '), margin: [0, 0, 0, 2] }, { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.5 }] }, { text: 'Ort, Datum', fontSize: 8 }] },
      { width: '*', stack: [{ text: inh.verfasser ?? ' ', margin: [0, 0, 0, 2] }, { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.5 }] }, { text: 'Verfasser / Unterschrift', fontSize: 8 }] },
    ],
  });
  return pdfAusDefinition({
    pageSize: 'A4',
    pageMargins: [50, 50, 50, 50],
    footer: (current: number, total: number) => ({ text: `${inh.titel} – Seite ${current} von ${total}`, alignment: 'right', fontSize: 8, margin: [50, 15, 50, 0] }),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}

const LINIE = { style: BorderStyle.SINGLE, size: 2, color: 'D1D5DB' };
const KEINE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };

function zelle(text: string, breite: number, o: { fett?: boolean; rechts?: boolean; grau?: boolean; rahmen?: boolean; fuellung?: string } = {}) {
  const r = o.rahmen ? LINIE : KEINE;
  return new TableCell({
    width: { size: breite, type: WidthType.DXA },
    borders: { top: r, bottom: r, left: KEINE, right: KEINE },
    shading: o.fuellung ? { fill: o.fuellung } : undefined,
    children: [new Paragraph({ alignment: o.rechts ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: text, bold: o.fett, size: 18, color: o.grau ? '4B5563' : undefined })] })],
  });
}

export async function vermerkDocx(inh: VermerkInhalt): Promise<Buffer> {
  const BREITE = 9000;
  const teile: FileChild[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: inh.titel, bold: true, size: 36 })] }),
    new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: inh.untertitel, size: 22 })] }),
  ];
  inh.abschnitte.forEach((a, n) => {
    teile.push(new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 240, after: 120 }, children: [new TextRun(`${n + 1}. ${a.titel}`)] }));
    if (a.felder?.length) {
      teile.push(new Table({
        width: { size: BREITE, type: WidthType.DXA },
        rows: a.felder.map(([l, w]) => new TableRow({ children: [zelle(l, 3000, { grau: true }), zelle(w, 6000)] })),
      }));
    }
    if (a.tabelle) {
      const t = a.tabelle;
      const summe = t.breiten.reduce((x, y) => x + y, 0);
      const br = t.breiten.map((b) => Math.round((b / summe) * BREITE));
      if (a.felder?.length) teile.push(new Paragraph({ children: [] }));
      teile.push(new Table({
        width: { size: BREITE, type: WidthType.DXA },
        rows: [
          new TableRow({ tableHeader: true, children: t.kopf.map((h, i) => zelle(h, br[i]!, { fett: true, rechts: t.rechts.includes(i), rahmen: true, fuellung: 'F3F4F6' })) }),
          ...(t.zeilen.length ? t.zeilen : [['keine Einträge', ...Array(t.kopf.length - 1).fill('')]]).map((z) => new TableRow({ children: z.map((c, i) => zelle(c, br[i]!, { rechts: t.rechts.includes(i), rahmen: true })) })),
        ],
      }));
    }
    if (a.text) teile.push(new Paragraph({ spacing: { before: 80 }, children: [new TextRun({ text: a.text, size: 16, color: '4B5563' })] }));
  });
  teile.push(new Paragraph({ spacing: { before: 900 }, keepNext: true, tabStops: [{ type: TabStopType.LEFT, position: 4800 }], children: [new TextRun(`${[inh.ort, datum(new Date().toISOString().slice(0, 10))].filter(Boolean).join(', ')}\t${inh.verfasser ?? ''}`)] }));
  teile.push(new Paragraph({
    tabStops: [{ type: TabStopType.LEFT, position: 4800 }],
    children: [new TextRun('______________________________\t______________________________'), new TextRun({ break: 1, text: 'Ort, Datum\tVerfasser / Unterschrift', size: 16 })],
  }));
  const doc = new Document({
    creator: 'Ausschreibung',
    title: `${inh.titel} ${inh.untertitel}`,
    styles: { default: { document: { run: { font: 'Arial', size: 19 } } } },
    sections: [{
      properties: { page: { margin: { top: 1100, bottom: 1100, left: 1300, right: 1300 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${inh.titel} – Seite `, size: 16 }), new TextRun({ children: [PageNumber.CURRENT], size: 16 }), new TextRun({ text: ' von ', size: 16 }), new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16 })] })] }) },
      children: teile,
    }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
