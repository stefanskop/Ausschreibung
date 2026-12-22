/**
 * Abrechnung im 3D-Modell: ausgewählte Bauteile werden als Zeilen in ein Aufmaßblatt übernommen.
 *
 * Jede Zeile merkt sich das Bauteil (GlobalId) und den abgerechneten Anteil. So zeigt das Modell, was schon
 * abgerechnet ist, und dasselbe Bauteil kann in derselben Position nicht doppelt verrechnet werden.
 */
import { aufmassblaetter, mitFaktor, neueBlattZeile, type Aufmassblatt } from '../aufmassblatt.js';
import { allePositionen } from '../lv-ops.js';
import { ausmassAuswerten } from '../mengenermittlung.js';
import type { Leistungsverzeichnis } from '../model.js';
import { fromScaled, normalizeDecimal, toScaled } from '../util/decimal.js';
import { positionsSchluessel } from '../vergabe.js';
import type { BimElement, BimModell } from './ifc.js';
import { bimFiltern, faktorAnsatz } from './zuordnung.js';

export interface BauteilAufmass {
  position: string;
  blattId: string;
  blattNr: string;
  zeileId: string;
  /** Abgerechneter Anteil in Prozent */
  anteil: string;
  geprueft: boolean;
}

/** Aufgemessene Bauteile (GlobalId → Zeilen der Aufmaßblätter); gestrichene Zeilen zählen nicht */
export function bimAufgemessen(lv: Leistungsverzeichnis): Map<string, BauteilAufmass[]> {
  const out = new Map<string, BauteilAufmass[]>();
  for (const b of aufmassblaetter(lv)) for (const z of b.zeilen) {
    if (!z.bimBauteil || z.gestrichen) continue;
    out.set(z.bimBauteil, [...(out.get(z.bimBauteil) ?? []), { position: z.position, blattId: b.id, blattNr: b.nr, zeileId: z.id, anteil: z.bimAnteil ?? '100', geprueft: b.status === 'geprueft' || !!z.geprueft }]);
  }
  return out;
}

/** Noch nicht abgerechneter Anteil eines Bauteils in einer Position (Hundertstelprozent) */
const restAnteil = (a: BauteilAufmass[] | undefined, position: string) => 10000n - (a ?? []).filter((x) => x.position === position).reduce((s, x) => s + toScaled(normalizeDecimal(x.anteil) ?? '100', 2), 0n);

export interface BauteilUebernahme {
  /** Übernommene Zeilen */
  zeilen: number;
  summe: string;
  /** In dieser Position bereits vollständig aufgemessene Bauteile */
  bereits: string[];
  /** Bauteile ohne diese Menge */
  ohneMenge: string[];
  /** Bauteile, bei denen nur der restliche Anteil übernommen wurde */
  gekuerzt: string[];
}

export interface BauteilAuswahl {
  gids: Iterable<string>;
  position: string;
  menge: string;
  /** Faktor als Ansatz, z.B. „2“ m² Schalung je m² Wand */
  faktor?: string;
  /** Anteil in Prozent (Standard 100) */
  anteil?: string;
}

const zahlText = (x: number) => (Math.round(x * 1000) / 1000).toFixed(3).replace('.', ',');
const kommaText = (s: string) => s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
export const bauteilText = (e: BimElement) => [e.name, e.typ, e.geschoss].filter(Boolean).join(' · ') || e.gid;

/** Zeilen für die Übernahme samt Prüfung auf doppelte Verrechnung, ohne das LV zu ändern */
export function bauteilZeilen(lv: Leistungsverzeichnis, modell: BimModell, a: BauteilAuswahl): BauteilUebernahme & { liste: Aufmassblatt['zeilen'] } {
  const anteil = toScaled(normalizeDecimal(a.anteil?.trim() || '100') ?? '0', 2);
  if (anteil <= 0n || anteil > 10000n) throw new Error('Der Anteil muss zwischen 0 und 100 % liegen.');
  const auf = bimAufgemessen(lv);
  const fa = faktorAnsatz(a.faktor);
  const je = new Map(modell.elemente.map((e) => [e.gid, e]));
  const u: BauteilUebernahme & { liste: Aufmassblatt['zeilen'] } = { zeilen: 0, summe: '0.000', bereits: [], ohneMenge: [], gekuerzt: [], liste: [] };
  for (const gid of new Set(a.gids)) {
    const e = je.get(gid);
    const q = e?.mengen[a.menge];
    if (!e || !q) { u.ohneMenge.push(gid); continue; }
    const rest = restAnteil(auf.get(gid), a.position);
    if (rest <= 0n) { u.bereits.push(gid); continue; }
    const teil = anteil > rest ? rest : anteil;
    if (teil < anteil) u.gekuerzt.push(gid);
    const prozent = fromScaled(teil, 2);
    u.liste.push({
      ...neueBlattZeile(a.position, `${zahlText(q.wert)}${fa ? `*${fa}` : ''}`, `${bauteilText(e)}${teil < 10000n ? ` (${kommaText(prozent)} %)` : ''}`),
      ...(teil < 10000n ? { faktor: kommaText(fromScaled(teil, 4)), bimAnteil: prozent } : {}),
      bimBauteil: gid,
    });
  }
  u.zeilen = u.liste.length;
  u.summe = ausmassAuswerten(u.liste.map((z) => ({ ...z, formel: mitFaktor(z.formel, z.faktor) }))).summe;
  return u;
}

/** Übernimmt Bauteile als Zeilen in ein Aufmaßblatt */
export function bauteileInsAufmassblatt(lv: Leistungsverzeichnis, blattId: string, modell: BimModell, a: BauteilAuswahl): BauteilUebernahme {
  const blatt = aufmassblaetter(lv).find((b) => b.id === blattId);
  if (!blatt) throw new Error('Aufmaßblatt nicht gefunden.');
  if (blatt.status === 'geprueft') throw new Error(`Das Aufmaßblatt ${blatt.nr} ist bereits geprüft und kann nicht mehr ergänzt werden.`);
  const k = [...allePositionen(lv)].find((x) => positionsSchluessel(x.nr, x.pos.mfv) === a.position);
  if (!k || k.pos.einheit === undefined) throw new Error(`Position ${a.position} gibt es in diesem LV nicht.`);
  const { liste, ...u } = bauteilZeilen(lv, modell, a);
  blatt.zeilen.push(...liste);
  return u;
}

/** Vorschlag für Position, Menge und Faktor aus den Zuordnungsregeln, die alle gewählten Bauteile abdecken */
export function abrechnungsVorschlaege(lv: Leistungsverzeichnis, modell: BimModell, gids: ReadonlySet<string>): { position: string; menge: string; faktor?: string }[] {
  if (!gids.size) return [];
  const gewaehlt = modell.elemente.filter((e) => gids.has(e.gid));
  const out = new Map<string, { position: string; menge: string; faktor?: string }>();
  for (const r of lv.bim?.regeln ?? []) {
    if (r.modellId !== modell.id || out.has(r.position)) continue;
    if (bimFiltern(gewaehlt, r.filter).length === gewaehlt.length) out.set(r.position, { position: r.position, menge: r.menge, ...(r.faktor?.trim() ? { faktor: r.faktor.trim() } : {}) });
  }
  return [...out.values()];
}

/** Abgerechneter Anteil je Bauteil in Prozent (0–100): in einer Position bzw. ohne Angabe der höchste Wert aller Positionen */
export function bimAbrechnungsgrad(auf: Map<string, BauteilAufmass[]>, position?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [gid, l] of auf) {
    const je = new Map<string, bigint>();
    for (const x of l) if (!position || x.position === position) je.set(x.position, (je.get(x.position) ?? 0n) + toScaled(normalizeDecimal(x.anteil) ?? '100', 2));
    const max = [...je.values()].reduce((m, v) => (v > m ? v : m), 0n);
    if (max > 0n) out.set(gid, Math.min(100, Number(max) / 100));
  }
  return out;
}
