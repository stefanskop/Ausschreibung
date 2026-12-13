/**
 * Export als ONLB (ÖNORM A 2063, Leistungsbeschreibung) – für eigene
 * Leistungsbücher und Textbausteinsammlungen. Ein Leistungsbuch, das aus
 * einer ONLB importiert wurde, wird verlustfrei wieder ausgegeben
 * (Vorversion, Parameterlisten, Kommentare, Änderungskennzeichnungen …).
 *
 * Ein normales LV kann ebenfalls als ONLB exportiert werden; Mengen,
 * Positionsarten und Preise entfallen dabei.
 */
import { el, serializeXml, textEl, type XmlElement } from '../xml/tree.js';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDateTime, ONLV_NAMESPACE_2015, PROGRAMMNAME, PROGRAMMVERSION, writeLg } from '../onlv/export.js';

export interface OnlbExportOptions {
  dateiname?: string;
  erstelltAm?: Date;
}

export function exportOnlb(lv: Leistungsverzeichnis, opts: OnlbExportOptions = {}): string {
  const namespace = lv.quelle?.namespace || ONLV_NAMESPACE_2015;
  // Original-Deklarationen nur übernehmen, wenn die Quelle bereits eine ONLB war
  const rootDeclarations = lv.quelle?.format === 'ONLB' && lv.quelle.rootDeclarations
    ? lv.quelle.rootDeclarations
    : { xmlns: namespace };
  // Präfixlos wie die Dateien des Ministeriums, sofern dort kein Präfix deklariert ist
  const prefix = Object.keys(rootDeclarations).find((k) => k.startsWith('xmlns:'))?.slice(6) ?? '';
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
  const lbkenndaten: XmlElement = kopf
    ? { ...kopf, name: 'lbkenndaten' }
    : el('lbkenndaten', {}, [
        textEl('bezeichnung', lv.kenndaten.lvBezeichnung ?? 'Leistungsbeschreibung')!,
        textEl('lbkennung', (lv.kenndaten.lvCode ?? 'XX').replace(/^LB-/, ''))!,
        textEl('versionsnummer', '1')!,
        textEl('versionsdatum', new Date().toISOString().slice(0, 10))!,
        textEl('status', 'entwurf')!,
      ]);

  // Kopfbereiche nur aus ONLB-Quellen übernehmen (ONLV-Kopfbereiche wie Nachlässe gehören nicht hierher)
  const kopfbereiche = lv.quelle?.format === 'ONLB' ? lv.kopfbereiche : [];
  const hatSvb = kopfbereiche.some((k) => k.name === 'svb');

  return el('onlb', {}, [
    metadaten,
    lbkenndaten,
    ...kopfbereiche,
    ...(hatSvb ? [] : [el('svb')]),
    el('lg-liste', {}, lv.leistungsgruppen.map((lg) => writeLg(lg, 'lb'))),
  ]);
}
