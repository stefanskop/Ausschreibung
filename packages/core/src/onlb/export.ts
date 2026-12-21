/**
 * Export als ONLB (ÖNORM A 2063, Leistungsbeschreibung) – für eigene
 * Leistungsbücher und Textbausteinsammlungen. Ein Leistungsbuch, das aus
 * einer ONLB importiert wurde, wird verlustfrei wieder ausgegeben
 * (Vorversion, Parameterlisten, Kommentare, Änderungskennzeichnungen …).
 *
 * Ein normales LV kann ebenfalls als ONLB exportiert werden; Mengen,
 * Positionsarten und Preise entfallen dabei.
 */
import { el, prefixFuer, serializeXml, textEl, textOf, type XmlElement } from '../xml/tree.js';
import type { Leistungsverzeichnis } from '../model.js';
import { aenderungskennzeichnung, formatDateTime, lbKenndatenErgaenzen, lbKenndatenStandard, PROGRAMMNAME, PROGRAMMVERSION, writeLg } from '../onlv/export.js';
import { A2063_AKTUELL, A2063_NAMESPACE, deklarationenFuer, type A2063Version } from '../a2063.js';

export interface OnlbExportOptions {
  dateiname?: string;
  erstelltAm?: Date;
  /** Schemaversion der ÖNORM A 2063 (Standard: aktuelle Ausgabe 2021) */
  version?: A2063Version;
}

export function exportOnlb(lv: Leistungsverzeichnis, opts: OnlbExportOptions = {}): string {
  const namespace = A2063_NAMESPACE[opts.version ?? A2063_AKTUELL];
  // Original-Deklarationen nur übernehmen, wenn die Quelle bereits eine ONLB war
  const rootDeclarations = lv.quelle?.format === 'ONLB' && lv.quelle.rootDeclarations
    ? deklarationenFuer(lv.quelle.rootDeclarations, namespace, 'onlb.xsd')
    : { xmlns: namespace };
  // Präfixlos wie die Dateien des Ministeriums, sofern dort kein Präfix deklariert ist
  const prefix = prefixFuer(rootDeclarations, namespace);
  return serializeXml(buildOnlbTree(lv, opts), { prefix, namespace, rootDeclarations });
}

export function buildOnlbTree(lv: Leistungsverzeichnis, opts: OnlbExportOptions = {}): XmlElement {
  const metadaten = el('metadaten', {}, [
    textEl('erstelltam', formatDateTime(opts.erstelltAm ?? new Date()))!,
    textEl('dateiname', opts.dateiname ?? lv.quelle?.dateiname ?? `${lv.kenndaten.lvCode ?? 'LB'}.onlb`)!,
    textEl('programmsystem', PROGRAMMNAME)!,
    textEl('programmversion', PROGRAMMVERSION)!,
  ]);

  const kopf = lv.leistungsbuecher.find((e) => e.name === 'lb' || e.name === 'lbkenndaten');
  const lbkenndaten = kopf ? lbKenndatenErgaenzen({ ...kopf, name: 'lbkenndaten' }, lv) : lbKenndatenStandard(lv, 'lbkenndaten');
  const lbVersion = textOf(lbkenndaten.children.find((c): c is XmlElement => typeof c !== 'string' && c.name === 'versionsnummer')) || '1';
  const version = opts.version ?? A2063_AKTUELL;

  // Kopfbereiche nur aus ONLB-Quellen übernehmen (ONLV-Kopfbereiche wie Nachlässe gehören nicht hierher),
  // in Schemareihenfolge; Parameterliste (2015) und Parameterlisten (2021) sind nicht austauschbar
  const KOPF = ['erglbkenndaten', 'lbkenndaten-vorversion', 'erglbkenndaten-vorversion', 'grafiktabelle', 'parameterliste', 'parameterlisten', 'svb'];
  const kopfbereiche = (lv.quelle?.format === 'ONLB' ? lv.kopfbereiche : [])
    .filter((k) => KOPF.includes(k.name))
    .filter((k) => !(version === '2021' && k.name === 'parameterliste') && !(version === '2015' && k.name === 'parameterlisten'))
    .map((k) => (k.name === 'svb' ? svbErgaenzen(k, lbVersion) : k));
  // Grafiktabelle ist nur in der Ausgabe 2015 Pflicht
  if (version === '2015' && !kopfbereiche.some((k) => k.name === 'grafiktabelle')) kopfbereiche.push(el('grafiktabelle'));
  if (!kopfbereiche.some((k) => k.name === 'svb')) kopfbereiche.push(el('svb', {}, [aenderungskennzeichnung(lbVersion)]));
  kopfbereiche.sort((a, b) => KOPF.indexOf(a.name) - KOPF.indexOf(b.name));

  return el('onlb', {}, [
    metadaten,
    lbkenndaten,
    ...kopfbereiche,
    el('lg-liste', {}, lv.leistungsgruppen.map((lg) => writeLg(lg, 'lb', lbVersion))),
  ]);
}

/** SVB der Leistungsbeschreibung: Änderungskennzeichnung ist Pflicht */
function svbErgaenzen(svb: XmlElement, lbVersion: string): XmlElement {
  const kinder = svb.children.filter((c): c is XmlElement => typeof c !== 'string');
  if (kinder.some((c) => c.name === 'aenderungskennzeichnungen')) return svb;
  const vb = kinder.filter((c) => c.name === 'vorbemerkung' || c.name === 'grafiklinks' || c.name === 'kommentar');
  return { ...svb, children: [...vb, aenderungskennzeichnung(lbVersion), ...kinder.filter((c) => !vb.includes(c))] };
}
