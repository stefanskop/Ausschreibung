/**
 * Schemaversionen der ÖNORM A 2063 (Datenaustausch AVA).
 *
 * Aktuell gilt ÖNORM A 2063-1:2021 (Namespace …/A2063/2021-03-01). Alle Exporte
 * schreiben standardmäßig diese Version; 2015-07-15 bleibt als Option für
 * Partner mit älterer Software. Eingelesen werden beide Versionen.
 */
export type A2063Version = '2015' | '2021';

export const A2063_NAMESPACE: Record<A2063Version, string> = {
  '2015': 'http://www.oenorm.at/schema/A2063/2015-07-15',
  '2021': 'http://www.oenorm.at/schema/A2063/2021-03-01',
};

/** Version für alle Exporte, sofern nicht anders gewählt */
export const A2063_AKTUELL: A2063Version = '2021';

export const A2063_VERSIONEN: { version: A2063Version; text: string }[] = [
  { version: '2021', text: 'ÖNORM A 2063-1:2021 (aktuell)' },
  { version: '2015', text: 'ÖNORM A 2063:2015 (für ältere Programme)' },
];

export function istA2063Version(v: unknown): v is A2063Version {
  return v === '2015' || v === '2021';
}

/** Version aus dem Namespace einer eingelesenen Datei */
export function versionAusNamespace(ns?: string): A2063Version | undefined {
  if (!ns) return undefined;
  if (ns.includes('A2063/2021')) return '2021';
  if (ns.includes('A2063/2015')) return '2015';
  return undefined;
}

/**
 * Wurzel-Deklarationen für die Zielversion: Namespace-Werte der A 2063 werden
 * auf die Zielversion umgestellt, alle übrigen Deklarationen bleiben erhalten.
 */
export function deklarationenFuer(decl: Record<string, string> | undefined, namespace: string, datei: string): Record<string, string> {
  if (!decl) return { xmlns: namespace };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(decl)) {
    if (k === 'xsi:schemaLocation') out[k] = `${namespace} ${datei}`;
    else out[k] = /oenorm\.at\/schema\/A2063\//.test(v) ? namespace : v;
  }
  return out;
}

/** Stabile UUID aus einem Schlüssel (für Abrechnungs-IDs, die über alle Phasen gleich bleiben) */
export function stabileUuid(schluessel: string): string {
  // Vier FNV-1a-Hashes mit unterschiedlichem Startwert (läuft auch im Browser)
  let h = '';
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x7f4a7c15]) {
    let x = seed >>> 0;
    for (let i = 0; i < schluessel.length; i++) { x ^= schluessel.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
    h += x.toString(16).padStart(8, '0');
  }
  // Version 5 / Variante RFC 4122
  const v = (parseInt(h[16]!, 16) & 0x3 | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Zulässige Einheiten laut einheit.type (in beiden Schemaversionen gleich) */
export const A2063_EINHEITEN = ['cm', 'm', 'km', 'cm²', 'm²', 'cm³', 'm³', 'l', 'g', 'kg', 't', 'Stk', 'PA', 'h', 'd', 'Wo', 'Mo', 'VE'] as const;

const EINHEIT_SYNONYME: Record<string, string> = {
  m2: 'm²', qm: 'm²', 'm^2': 'm²', cm2: 'cm²', 'cm^2': 'cm²',
  m3: 'm³', cbm: 'm³', 'm^3': 'm³', cm3: 'cm³', 'cm^3': 'cm³',
  lfm: 'm', lm: 'm', mtr: 'm',
  st: 'Stk', stk: 'Stk', stck: 'Stk', 'stück': 'Stk', stueck: 'Stk', pcs: 'Stk', stg: 'Stk',
  pa: 'PA', psch: 'PA', pausch: 'PA', pauschal: 'PA', pauschale: 'PA', ps: 'PA', pschl: 'PA',
  std: 'h', stunde: 'h', stunden: 'h', h: 'h',
  tag: 'd', tage: 'd', d: 'd', at: 'd',
  wo: 'Wo', woche: 'Wo', wochen: 'Wo',
  mo: 'Mo', monat: 'Mo', monate: 'Mo', mon: 'Mo',
  to: 't', t: 't', tonne: 't', tonnen: 't',
  ltr: 'l', liter: 'l', l: 'l',
  kg: 'kg', g: 'g', km: 'km', cm: 'cm', m: 'm', ve: 'VE',
};

/**
 * Einheit für den Datenträger: zulässige Werte bleiben, übliche Schreibweisen
 * (m2, lfm, Stück, Psch …) werden umgesetzt, alles andere wird zu „VE“ (Verrechnungseinheit).
 */
export function einheitA2063(e: string | undefined): string | undefined {
  if (e === undefined) return undefined;
  const t = e.trim();
  if (!t) return undefined;
  if ((A2063_EINHEITEN as readonly string[]).includes(t)) return t;
  const k = t.toLowerCase().replace(/[.\s]/g, '');
  return EINHEIT_SYNONYME[k] ?? 'VE';
}
