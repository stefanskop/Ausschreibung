/**
 * Zentrale Import-Funktion mit Formaterkennung.
 */
import type { Leistungsverzeichnis } from './model.js';
import { importOnlv } from './onlv/import.js';
import { importOnlb } from './onlb/import.js';
import { importGaebXml } from './gaeb/xml-import.js';
import { importGaeb90, istGaeb90 } from './gaeb/gaeb90.js';

export type DateiFormat = 'ONLV' | 'ONLB' | 'GAEB-XML' | 'GAEB-90' | 'XLSX' | 'XLS' | 'unbekannt';

export function detectFormat(dateiname: string, head: string): DateiFormat {
  const ext = dateiname.toLowerCase().split('.').pop() ?? '';
  const h = head.slice(0, 4000).replace(/^﻿/, '');
  if (/<(\w+:)?onlv[\s>]/.test(h)) return 'ONLV';
  if (/<(\w+:)?onlb[\s>]/.test(h)) return 'ONLB';
  if (/<GAEB[\s>]/.test(h)) return 'GAEB-XML';
  if (ext === 'onlv') return 'ONLV';
  if (ext === 'onlb') return 'ONLB';
  if (/^x\d\d$/.test(ext)) return 'GAEB-XML';
  if (istGaeb90(h)) return 'GAEB-90';
  if (/^d\d\d$/.test(ext) || /^p\d\d$/.test(ext)) return 'GAEB-90';
  if (ext === 'xlsx') return 'XLSX';
  if (ext === 'xls') return 'XLS';
  return 'unbekannt';
}

export class FormatNichtUnterstuetzt extends Error {
  constructor(public format: DateiFormat) {
    super(`Das Format ${format} wird noch nicht unterstützt (siehe Roadmap).`);
  }
}

/** Importiert eine Datei. `content` ist bei XML-Formaten der Text (UTF-8). */
export function importFile(dateiname: string, content: string): Leistungsverzeichnis {
  const format = detectFormat(dateiname, content);
  switch (format) {
    case 'ONLV':
      return importOnlv(content, dateiname);
    case 'ONLB':
      return importOnlb(content, dateiname);
    case 'GAEB-XML':
      return importGaebXml(content, dateiname);
    case 'GAEB-90':
      return importGaeb90(content, dateiname);
    default:
      throw new FormatNichtUnterstuetzt(format);
  }
}
