/**
 * Export eines LV als ONLV-Datei (ÖNORM A 2063, Ausschreibungs-LV).
 */
import { el, serializeXml, textEl, type XmlChild, type XmlElement } from '../xml/tree.js';
import type {
  GruppenEigenschaften,
  Grundtextnummer,
  Kenndaten,
  Leistungsgruppe,
  Leistungsverzeichnis,
  Position,
  RichText,
  Unterleistungsgruppe,
} from '../model.js';

export const ONLV_NAMESPACE_2015 = 'http://www.oenorm.at/schema/A2063/2015-07-15';
export const PROGRAMMNAME = 'Ausschreibung (Open Source)';
export const PROGRAMMVERSION = '0.1.0';

export interface OnlvExportOptions {
  dateiname?: string;
  /** Erstellungszeitpunkt (Standard: jetzt) */
  erstelltAm?: Date;
}

export function exportOnlv(lv: Leistungsverzeichnis, opts: OnlvExportOptions = {}): string {
  const namespace = lv.quelle?.namespace || ONLV_NAMESPACE_2015;
  const rootDeclarations = lv.quelle?.rootDeclarations ?? {
    xmlns: namespace,
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    'xsi:schemaLocation': `${namespace} onlv.xsd`,
    'xmlns:on': namespace,
  };
  return serializeXml(buildOnlvTree(lv, opts), { prefix: 'on', namespace, rootDeclarations });
}

export function buildOnlvTree(lv: Leistungsverzeichnis, opts: OnlvExportOptions = {}): XmlElement {
  const metadaten = el('metadaten', {}, compact([
    textEl('erstelltam', formatDateTime(opts.erstelltAm ?? new Date())),
    textEl('dateiname', opts.dateiname ?? lv.quelle?.dateiname ?? `${lv.kenndaten.lvCode ?? 'LV'}.onlv`),
    textEl('programmsystem', PROGRAMMNAME),
    textEl('programmversion', PROGRAMMVERSION),
  ]));

  const kopf = lv.kopfbereiche.filter((k) => k.name !== '__lv__');
  const lvExtra = lv.kopfbereiche.find((k) => k.name === '__lv__')?.children ?? [];

  const gliederung = el('gliederung-lg', {}, compact([
    textEl('preiserstellungsverfahren', lv.preiserstellungsverfahren),
    ...lv.leistungsbuecher,
    ...(lv.gliederungExtra ?? []),
    el('lg-liste', {}, lv.leistungsgruppen.map(writeLg)),
  ]));
  // Schema-Reihenfolge: svb liegt zwischen erglb und lg-liste und ist in gliederungExtra

  const lvEl = el(lv.art === 'angebots-lv' ? 'angebots-lv' : 'ausschreibungs-lv', {}, [
    writeKenndaten(lv.kenndaten),
    ...(lvExtra as XmlElement[]),
    gliederung,
  ]);

  // Pflicht-Kopfbereiche bei neu erstellten LVs ergänzen
  const kopfNamen = new Set(kopf.map((k) => k.name));
  const kopfStandard: XmlElement[] = [];
  if (!kopfNamen.has('grafiktabelle')) kopfStandard.push(el('grafiktabelle'));

  return el('onlv', {}, [metadaten, ...kopfStandard, ...kopf, lvEl]);
}

// ---------------------------------------------------------------------------

/**
 * Ordnet bekannte und unbekannte Unterelemente: zuerst in der Reihenfolge der
 * Quelldatei (`order`), danach neu hinzugekommene in Standardreihenfolge.
 */
function ordered(
  known: Record<string, XmlElement | undefined>,
  extra: XmlElement[] | undefined,
  order: string[] | undefined,
  defaultOrder: string[],
): XmlElement[] {
  const pool = new Map<string, XmlElement[]>();
  const add = (e: XmlElement) => pool.set(e.name, [...(pool.get(e.name) ?? []), e]);
  for (const n of defaultOrder) {
    const k = known[n];
    if (k) add(k);
  }
  for (const e of extra ?? []) add(e);

  const out: XmlElement[] = [];
  const take = (n: string) => {
    const list = pool.get(n);
    if (list?.length) out.push(list.shift()!);
  };
  for (const n of order ?? []) take(n);
  for (const n of defaultOrder) while (pool.get(n)?.length) take(n);
  for (const [, list] of pool) out.push(...list);
  return out;
}

function writeKenndaten(k: Kenndaten): XmlElement {
  return el('kenndaten', {}, ordered(
    {
      lvcode: textEl('lvcode', k.lvCode),
      vorhaben: textEl('vorhaben', k.vorhaben),
      lvbezeichnung: textEl('lvbezeichnung', k.lvBezeichnung),
      auftraggeber: k.auftraggeber,
      vergebendestelle: k.vergebendeStelle,
      lversteller: k.lvErsteller,
      bearbeitungsstand: textEl('bearbeitungsstand', k.bearbeitungsstand),
      preisanteilmodell: k.preisanteilmodell ?? el('preisanteilmodell', {}, [el('keinepreisanteile')]),
      wkz: textEl('wkz', k.waehrung ?? 'EUR'),
      preisbasis: textEl('preisbasis', k.preisbasis),
    },
    k.extra,
    k.order,
    ['lvcode', 'vorhaben', 'lvbezeichnung', 'auftraggeber', 'vergebendestelle', 'lversteller',
      'bearbeitungsstand', 'preisanteilmodell', 'wkz', 'preisbasis'],
  ));
}

function writeEigenschaften(name: string, g: GruppenEigenschaften): XmlElement {
  return el(name, {}, ordered(
    {
      ueberschrift: textEl('ueberschrift', g.ueberschrift ?? ''),
      vorbemerkung: g.vorbemerkung ? el('vorbemerkung', {}, fromRich(g.vorbemerkung)) : undefined,
      vorbemerkungskennzeichen: textEl('vorbemerkungskennzeichen', g.vorbemerkungskennzeichen),
      herkunftskennzeichen: textEl('herkunftskennzeichen', g.herkunftskennzeichen),
    },
    g.extra,
    g.order,
    ['ueberschrift', 'vorbemerkung', 'vorbemerkungskennzeichen', 'herkunftskennzeichen'],
  ));
}

function writeLg(lg: Leistungsgruppe): XmlElement {
  return el('lg', { nr: lg.nr }, [
    writeEigenschaften('lg-eigenschaften', lg),
    el('ulg-liste', {}, lg.ulgs.map(writeUlg)),
    ...(lg.extraOuter ?? []),
  ]);
}

function writeUlg(ulg: Unterleistungsgruppe): XmlElement {
  return el('ulg', { nr: ulg.nr }, [
    writeEigenschaften('ulg-eigenschaften', ulg),
    el('positionen', {}, ulg.grundtexte.map(writeGrundtext)),
    ...(ulg.extraOuter ?? []),
  ]);
}

function writeGrundtext(gt: Grundtextnummer): XmlElement {
  const children: XmlElement[] = [];
  if (gt.grundtext) {
    const g = gt.grundtext;
    children.push(el('grundtext', {}, ordered(
      {
        langtext: g.langtext ? el('langtext', {}, fromRich(g.langtext)) : undefined,
        herkunftskennzeichen: textEl('herkunftskennzeichen', g.herkunftskennzeichen),
      },
      g.extra,
      g.order,
      ['langtext', 'herkunftskennzeichen'],
    )));
  }
  children.push(...gt.positionen.map(writePosition));
  children.push(...(gt.extra ?? []));
  return el('grundtextnr', { nr: gt.nr }, children);
}

function writePosition(p: Position): XmlElement {
  const attrs: Record<string, string> = {};
  if (p.typ === 'folgeposition') attrs.ftnr = p.ftnr ?? '';
  attrs.mfv = p.mfv ?? '';
  const hasPzzvExtra = p.extra?.some((e) => e.name === 'pzzv');
  const mengenPos = p.einheit !== undefined || p.menge !== undefined;
  const eig = el('pos-eigenschaften', {}, ordered(
    {
      stichwort: p.stichwortKurz === undefined ? textEl('stichwort', p.stichwort ?? '') : undefined,
      'stichwort-kurz': textEl('stichwort-kurz', p.stichwortKurz),
      'stichwort-luecke': textEl('stichwort-luecke', p.stichwortLuecke),
      langtext: p.langtext && p.langtext.length ? el('langtext', {}, fromRich(p.langtext)) : undefined,
      herkunftskennzeichen: textEl('herkunftskennzeichen', p.herkunftskennzeichen),
      vorbemerkungskennzeichen: textEl('vorbemerkungskennzeichen', p.vorbemerkungskennzeichen),
      einheit: textEl('einheit', p.einheit),
      pzzv: !hasPzzvExtra && mengenPos ? el('pzzv', {}, [el(p.positionsart ?? 'normalposition')]) : undefined,
      leistungsteil: textEl('leistungsteil', p.leistungsteil ?? (mengenPos ? '1' : undefined)),
      lvmenge: textEl('lvmenge', p.menge),
      nichtangeboten: p.nichtAngeboten
        ? textEl('nichtangeboten', typeof p.nichtAngeboten === 'string' ? p.nichtAngeboten : '')
        : undefined,
    },
    p.extra,
    p.order,
    ['stichwort', 'stichwort-kurz', 'stichwort-luecke', 'langtext', 'herkunftskennzeichen', 'vorbemerkungskennzeichen',
      'einheit', 'pzzv', 'leistungsteil', 'lvmenge', 'nichtangeboten'],
  ));
  return el(p.typ, attrs, [eig, ...(p.extraOuter ?? [])]);
}

export function fromRich(rt: RichText): XmlChild[] {
  return rt.map((n) =>
    typeof n === 'string' ? n : el(n.tag, n.attrs ?? {}, fromRich(n.children)),
  );
}

function compact<T>(arr: (T | undefined)[]): T[] {
  return arr.filter((x): x is T => x !== undefined);
}

function formatDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
