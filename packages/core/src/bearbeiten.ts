/**
 * Bearbeitungsfunktionen für die Gliederung: Kopieren, Einfügen, Verschieben,
 * Umnummerieren. Arbeiten direkt auf dem (bereits kopierten) LV-Objekt.
 *
 * Grundregel: Positionen aus Standard-Leistungsbüchern behalten ihre Nummer.
 * Frei formulierte Positionen (Herkunftskennzeichen "Z") bzw. Kopien
 * bekommen die nächste freie Grundtextnummer in der Ziel-ULG. Nummern, die in einem
 * Standard-Leistungsbuch (z.B. LB-HB) vergeben sind, sind für Z-Positionen gesperrt.
 */
import {
  newId,
  type Grundtextnummer,
  type Leistungsgruppe,
  type Leistungsverzeichnis,
  type Position,
  type Unterleistungsgruppe,
} from './model.js';
import { allePositionen, findPosition } from './lv-ops.js';

/** Inhalt der Zwischenablage: Grundtexte mit den gewählten Positionen. */
export interface Zwischenablage {
  typ: 'ausschreibung/positionen';
  grundtexte: Grundtextnummer[];
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Kopiert die gewählten Positionen (gruppiert nach Grundtext) in eine Zwischenablage. */
export function kopieren(lv: Leistungsverzeichnis, positionIds: string[]): Zwischenablage {
  const nachGt = new Map<Grundtextnummer, Position[]>();
  for (const id of positionIds) {
    const k = findPosition(lv, id);
    if (!k) continue;
    nachGt.set(k.gt, [...(nachGt.get(k.gt) ?? []), k.pos]);
  }
  return {
    typ: 'ausschreibung/positionen',
    grundtexte: [...nachGt].map(([gt, pos]) => ({
      ...structuredClone(gt),
      positionen: gt.positionen.filter((p) => pos.includes(p)).map((p) => structuredClone(p)),
    })),
  };
}

/**
 * Im Standard-Leistungsbuch vergebene Nummern: Grundtexte (LLUUGG) und Positionen (LLUUGG + Folgetext).
 * Z-Positionen dürfen diese Nummern nicht verwenden.
 */
export type LbNummern = ReadonlySet<string>;

/** Alle Grundtext- und Positionsnummern eines Leistungsbuchs */
export function lbNummernVon(lb: Leistungsverzeichnis): string[] {
  const out = new Set<string>();
  for (const lg of lb.leistungsgruppen) for (const ulg of lg.ulgs) for (const gt of ulg.grundtexte) {
    const g = `${lg.nr}${ulg.nr}${gt.nr}`;
    out.add(g);
    for (const p of gt.positionen) if (p.ftnr) out.add(`${g}${p.ftnr}`);
  }
  return [...out];
}

/** Nächste freie Grundtextnummer in einer ULG (01–99); mit `lb` (Präfix LG+ULG) ohne die im Leistungsbuch vergebenen. */
export function naechsteGrundtextnummer(ulg: Unterleistungsgruppe, belegt = new Set(ulg.grundtexte.map((g) => g.nr)), lb?: { praefix: string; nummern?: LbNummern }, ab = 1): string {
  const frei = (nr: string) => !belegt.has(nr) && !lb?.nummern?.has(`${lb.praefix}${nr}`);
  for (let i = ab; i <= 99; i++) if (frei(pad2(i))) return pad2(i);
  for (let i = 1; i < ab; i++) if (frei(pad2(i))) return pad2(i);
  throw new Error(`In der ULG ${ulg.nr} ist keine Grundtextnummer mehr frei${lb?.nummern?.size ? ' (die übrigen sind im Standard-Leistungsbuch vergeben)' : ''}.`);
}

/**
 * Z-Positionen, deren Nummer im Standard-Leistungsbuch vergeben ist: eine frei formulierte Position mit einer
 * LB-Positionsnummer oder ein frei formulierter Grundtext mit einer LB-Grundtextnummer.
 */
export function zNummernKonflikte(lv: Leistungsverzeichnis, nummern: LbNummern): string[] {
  const out: string[] = [];
  for (const k of allePositionen(lv)) {
    if (k.pos.herkunftskennzeichen !== 'Z') continue;
    const g = `${k.lg.nr}${k.ulg.nr}${k.gt.nr}`;
    if ((k.pos.ftnr && nummern.has(`${g}${k.pos.ftnr}`)) || (istFrei(k.gt) && nummern.has(g))) out.push(`${g}${k.pos.ftnr ?? ''}`);
  }
  return out;
}

/**
 * Fügt die Zwischenablage in eine ULG ein. Jeder Grundtext erhält eine neue,
 * freie Nummer (nicht im Standard-Leistungsbuch vergeben); IDs werden neu vergeben.
 * Gibt die neuen Positions-IDs zurück.
 */
export function einfuegen(ulg: Unterleistungsgruppe, ablage: Zwischenablage, o: { lgNr?: string; lbNummern?: LbNummern } = {}): string[] {
  const neu: string[] = [];
  const lb = o.lgNr !== undefined ? { praefix: `${o.lgNr}${ulg.nr}`, nummern: o.lbNummern } : undefined;
  for (const src of ablage.grundtexte) {
    const gt: Grundtextnummer = {
      ...structuredClone(src),
      id: newId('gt'),
      nr: naechsteGrundtextnummer(ulg, undefined, lb),
      positionen: src.positionen.map((p) => {
        const id = newId('pos');
        neu.push(id);
        // Eine Kopie ist keine unveränderte Standardposition mehr
        return { ...structuredClone(p), id, herkunftskennzeichen: p.herkunftskennzeichen ?? 'Z' };
      }),
    };
    if (gt.grundtext && !gt.grundtext.herkunftskennzeichen) gt.grundtext.herkunftskennzeichen = 'Z';
    ulg.grundtexte.push(gt);
  }
  sortieren(ulg);
  return neu;
}

/** Verschiebt Positionen in eine andere ULG (gleiches LV). */
export function verschieben(lv: Leistungsverzeichnis, positionIds: string[], zielUlgId: string): string[] {
  const ziel = findUlg(lv, zielUlgId);
  if (!ziel) throw new Error('Ziel-ULG nicht gefunden');
  const ablage = kopieren(lv, positionIds);
  loeschen(lv, positionIds);
  return einfuegen(ziel.ulg, ablage);
}

/** Löscht Positionen; leere Grundtexte werden entfernt. */
export function loeschen(lv: Leistungsverzeichnis, positionIds: string[]): number {
  const ids = new Set(positionIds);
  let n = 0;
  for (const lg of lv.leistungsgruppen)
    for (const ulg of lg.ulgs) {
      for (const gt of ulg.grundtexte) {
        const vorher = gt.positionen.length;
        gt.positionen = gt.positionen.filter((p) => !ids.has(p.id));
        n += vorher - gt.positionen.length;
      }
      ulg.grundtexte = ulg.grundtexte.filter((g) => g.positionen.length > 0);
    }
  return n;
}

function istFrei(gt: Grundtextnummer): boolean {
  return gt.positionen.length > 0 && gt.positionen.every((p) => p.herkunftskennzeichen === 'Z');
}

/**
 * Nummeriert die frei formulierten Grundtexte einer ULG fortlaufend und ihre
 * Folgepositionen alphabetisch neu. Standardpositionen behalten ihre Nummern.
 * Gibt die Zuordnung alt → neu zurück.
 */
export function umnummerieren(lg: Leistungsgruppe, ulg: Unterleistungsgruppe, lbNummern?: LbNummern): Record<string, string> {
  const zuordnung: Record<string, string> = {};
  const standard = new Set(ulg.grundtexte.filter((g) => !istFrei(g)).map((g) => g.nr));
  const belegt = new Set(standard);
  for (const gt of ulg.grundtexte) {
    if (!istFrei(gt)) continue;
    const nr = naechsteGrundtextnummer(ulg, belegt, { praefix: `${lg.nr}${ulg.nr}`, nummern: lbNummern });
    belegt.add(nr);
    gt.positionen.forEach((p, i) => {
      if (p.typ !== 'folgeposition') {
        zuordnung[`${lg.nr}${ulg.nr}${gt.nr}`] = `${lg.nr}${ulg.nr}${nr}`;
        return;
      }
      const ftnr = String.fromCharCode(65 + i);
      zuordnung[`${lg.nr}${ulg.nr}${gt.nr}${p.ftnr ?? ''}`] = `${lg.nr}${ulg.nr}${nr}${ftnr}`;
      p.ftnr = ftnr;
    });
    gt.nr = nr;
  }
  sortieren(ulg);
  for (const [alt, neu] of Object.entries(zuordnung)) if (alt === neu) delete zuordnung[alt];
  return zuordnung;
}

function sortieren(ulg: Unterleistungsgruppe) {
  ulg.grundtexte.sort((a, b) => a.nr.localeCompare(b.nr));
}

export function findUlg(lv: Leistungsverzeichnis, ulgId: string) {
  for (const lg of lv.leistungsgruppen) for (const ulg of lg.ulgs) if (ulg.id === ulgId) return { lg, ulg };
  return undefined;
}

/** Ändert Nummer/Überschrift einer LG oder ULG; prüft auf doppelte Nummern. */
export function gruppeAendern(
  lv: Leistungsverzeichnis,
  id: string,
  d: { nr?: string; ueberschrift?: string; vorbemerkung?: Leistungsgruppe['vorbemerkung'] },
): void {
  if (d.nr !== undefined && !/^\d{2}$/.test(d.nr)) throw new Error('Die Nummer muss zweistellig sein (z.B. 07).');
  const lg = lv.leistungsgruppen.find((l) => l.id === id);
  if (lg) {
    if (d.nr && d.nr !== lg.nr && lv.leistungsgruppen.some((l) => l.nr === d.nr)) throw new Error(`LG ${d.nr} gibt es bereits.`);
    Object.assign(lg, d);
    lv.leistungsgruppen.sort((a, b) => a.nr.localeCompare(b.nr));
    return;
  }
  const f = findUlg(lv, id);
  if (!f) throw new Error('Gruppe nicht gefunden');
  if (d.nr && d.nr !== f.ulg.nr && f.lg.ulgs.some((u) => u.nr === d.nr)) throw new Error(`ULG ${f.lg.nr}${d.nr} gibt es bereits.`);
  Object.assign(f.ulg, d);
  f.lg.ulgs.sort((a, b) => a.nr.localeCompare(b.nr));
}

/** Löscht eine LG oder ULG samt Inhalt. */
export function gruppeLoeschen(lv: Leistungsverzeichnis, id: string): boolean {
  const vorher = lv.leistungsgruppen.length;
  lv.leistungsgruppen = lv.leistungsgruppen.filter((l) => l.id !== id);
  if (lv.leistungsgruppen.length !== vorher) return true;
  const f = findUlg(lv, id);
  if (!f) return false;
  f.lg.ulgs = f.lg.ulgs.filter((u) => u.id !== id);
  return true;
}

/** Erstellt aus einem LV ein eigenes Leistungsbuch (ohne Mengen/Preise). */
export function alsLeistungsbuch(lv: Leistungsverzeichnis, d: { kennung: string; bezeichnung: string; version?: string }): Leistungsverzeichnis {
  const lb = structuredClone(lv);
  lb.id = newId('lb');
  lb.art = 'leistungsbuch';
  lb.projektId = undefined;
  lb.quelle = { format: 'NEU' };
  lb.kopfbereiche = [];
  lb.kenndaten = { lvCode: `LB-${d.kennung}`, lvBezeichnung: d.bezeichnung, vorhaben: `LB-${d.kennung} · Version ${d.version ?? '1'}` };
  lb.leistungsbuecher = [{
    name: 'lb', attrs: {}, children: [
      { name: 'bezeichnung', attrs: {}, children: [d.bezeichnung] },
      { name: 'lbkennung', attrs: {}, children: [d.kennung] },
      { name: 'versionsnummer', attrs: {}, children: [d.version ?? '1'] },
      { name: 'versionsdatum', attrs: {}, children: [new Date().toISOString().slice(0, 10)] },
      { name: 'status', attrs: {}, children: ['entwurf'] },
    ],
  }];
  for (const lg of lb.leistungsgruppen) for (const u of lg.ulgs) for (const g of u.grundtexte) for (const p of g.positionen) {
    delete p.menge; delete p.einheitspreis; delete p.preisanteilLohn; delete p.preisanteilSonstiges;
    delete p.positionsart; delete p.leistungsteil; delete p.nichtAngeboten;
    p.extra = p.extra?.filter((e) => e.name !== 'pzzv');
  }
  return lb;
}
