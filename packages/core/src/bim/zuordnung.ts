/**
 * Zuordnung von BIM-Bauteilen zu LV-Positionen über Regeln (Filter + Menge)
 * und Übernahme der Mengen in die Mengenermittlung bzw. das Rechnungsausmaß.
 */
import { newId, type Leistungsverzeichnis } from '../model.js';
import { allePositionen } from '../lv-ops.js';
import { mengenAktualisieren } from '../ausmass-lv.js';
import { ausmassAuswerten, type AusmassZeile } from '../mengenermittlung.js';
import { positionsSchluessel } from '../vergabe.js';
import { grundKlasse, MENGEN_EINHEIT, type BimElement, type BimModell, type BimModellInfo, type MengenArt } from './ifc.js';

export interface BimFilter {
  /** IFC-Klassen ohne „StandardCase“, z.B. „IfcWall“ */
  klassen?: string[];
  geschosse?: string[];
  /** Teiltext in Typname (ohne Groß-/Kleinschreibung) */
  typ?: string;
  material?: string;
  name?: string;
  /** Eigenschaft „Pset.Name“ mit Wert (Teiltext) */
  eigenschaft?: { name: string; wert: string };
  /** Einzeln gewählte Bauteile (IFC GlobalIds) */
  bauteile?: string[];
}

export type BimGruppierung = 'element' | 'geschoss' | 'typ' | 'summe';

export interface BimRegel {
  id: string;
  modellId: string;
  /** Positionsschlüssel (Nummer ohne Punkte, z.B. „011202A“) */
  position: string;
  filter: BimFilter;
  /** Name der Menge, z.B. „Volumen Stahlbeton Wand“ oder „NetSideArea“ */
  menge: string;
  /** optionaler Faktor als Ansatz, z.B. „1,05“ */
  faktor?: string;
  gruppierung: BimGruppierung;
  /** Ziel: Ausmaß dieser Rechnung statt Mengenermittlung des LV */
  rechnungId?: string;
  /** Regel aus einer Bauelementzuordnung (alle Regeln mit derselben zuordnungId gehören zusammen) */
  element?: {
    zuordnungId: string; bauelementId: string; name: string; einheit: string;
    /** Faktor der Zuordnung (ohne den Mengenfaktor der Position) */
    faktor?: string;
    /** Die Position wurde von dieser Zuordnung angelegt */
    angelegt?: boolean;
  };
}

/** Im LV gespeicherte BIM-Daten (die Bauteile liegen getrennt am Server) */
export interface LvBim {
  modelle: BimModellInfo[];
  regeln: BimRegel[];
}

const enthaelt = (wert: string | undefined, suche: string | undefined) => !suche?.trim() || (wert ?? '').toLowerCase().includes(suche.trim().toLowerCase());

export function bimFiltern(elemente: BimElement[], f: BimFilter): BimElement[] {
  const gids = f.bauteile?.length ? new Set(f.bauteile) : undefined;
  return elemente.filter((e) =>
    (!gids || gids.has(e.gid))
    && (!f.klassen?.length || f.klassen.includes(grundKlasse(e.klasse)))
    && (!f.geschosse?.length || f.geschosse.includes(e.geschoss ?? ''))
    && enthaelt(e.typ, f.typ) && enthaelt(e.material, f.material) && enthaelt(e.name, f.name)
    && (!f.eigenschaft?.name || enthaelt(e.eigenschaften[f.eigenschaft.name], f.eigenschaft.wert || undefined) && e.eigenschaften[f.eigenschaft.name] !== undefined));
}

/** Einzeln gewählte Bauteile einer Regel, die es im Modell nicht (mehr) gibt, z.B. nach einem neuen Modellstand */
export function bimFehlendeBauteile(modell: BimModell, f: BimFilter): number {
  if (!f.bauteile?.length) return 0;
  const da = new Set(modell.elemente.map((e) => e.gid));
  return f.bauteile.filter((g) => !da.has(g)).length;
}

/**
 * Sortiert Bauteile nach einem Wert: Texte alphabetisch mit Zahlen nach ihrem Wert („Wand 9“ vor „Wand 10“),
 * Zahlen der Größe nach. Bauteile ohne Wert stehen immer am Ende, gleiche behalten ihre Reihenfolge.
 */
export function bimSortieren(elemente: BimElement[], wert: (e: BimElement) => string | number | undefined, absteigend = false): BimElement[] {
  const text = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
  const r = absteigend ? -1 : 1;
  return elemente.map((e) => ({ e, w: wert(e) })).sort((a, b) => {
    const la = a.w === undefined || a.w === '', lb = b.w === undefined || b.w === '';
    if (la || lb) return Number(la) - Number(lb);
    return r * (typeof a.w === 'number' && typeof b.w === 'number' ? a.w - b.w : text.compare(String(a.w), String(b.w)));
  }).map((x) => x.e);
}

export interface MengenInfo { name: string; art: MengenArt; einheit: string; anzahl: number }

/** Verfügbare Mengen der Bauteile (für die Auswahl), häufigste zuerst */
export function bimMengenarten(elemente: BimElement[]): MengenInfo[] {
  const m = new Map<string, MengenInfo>();
  for (const e of elemente) for (const [name, q] of Object.entries(e.mengen)) {
    const x = m.get(name) ?? { name, art: q.art, einheit: MENGEN_EINHEIT[q.art], anzahl: 0 };
    x.anzahl++;
    m.set(name, x);
  }
  return [...m.values()].sort((a, b) => b.anzahl - a.anzahl || a.name.localeCompare(b.name));
}

/** Vorschlag für die Menge passend zur Einheit der Position */
export function bimMengeVorschlag(arten: MengenInfo[], einheit: string | undefined): string | undefined {
  const e = (einheit ?? '').toLowerCase().replace(/[²³]/g, (c) => (c === '²' ? '2' : '3'));
  const art: MengenArt | undefined = /m3/.test(e) ? 'volumen' : /m2/.test(e) ? 'flaeche' : /^(m|lfm|lm)$/.test(e) ? 'laenge' : /^(stk|st|pa|psch|stück)$/.test(e) ? 'anzahl' : /^(kg|t)$/.test(e) ? 'gewicht' : undefined;
  if (!art) return undefined;
  const bevorzugt: Record<MengenArt, string[]> = {
    volumen: ['NetVolume', 'Volumen', 'GrossVolume'],
    flaeche: ['NetSideArea', 'NetArea', 'Seitenfläche', 'Grundfläche', 'NetFloorArea', 'GrossArea'],
    laenge: ['Length', 'Länge', 'Perimeter'],
    anzahl: ['Anzahl'],
    gewicht: ['NetWeight', 'GrossWeight'],
    zeit: [],
  };
  for (const n of bevorzugt[art]) if (arten.some((a) => a.name === n)) return n;
  return arten.find((a) => a.art === art)?.name;
}

/** Faktor für die Verwendung in einem Produkt: zusammengesetzte Ansätze in Klammern */
export function faktorAnsatz(faktor?: string): string | undefined {
  const f = faktor?.trim();
  return f && /[+\-−/]/.test(f) ? `(${f})` : f || undefined;
}

const zahlText = (x: number) => (Math.round(x * 1000) / 1000).toFixed(3).replace('.', ',');

/** Ausmaßzeilen einer Regel */
export function bimRegelZeilen(modell: BimModell, r: BimRegel): AusmassZeile[] {
  const els = bimFiltern(modell.elemente, r.filter).filter((e) => e.mengen[r.menge]);
  const fa = faktorAnsatz(r.faktor);
  const f = fa ? `*${fa}` : '';
  const zeile = (text: string, wert: number): AusmassZeile => ({ id: newId('am'), text, formel: `${zahlText(wert)}${f}`, bim: r.id });
  const wert = (e: BimElement) => e.mengen[r.menge]!.wert;
  if (r.gruppierung === 'element') {
    return els.map((e) => zeile([e.name, e.typ, e.geschoss].filter(Boolean).join(' · ') || e.gid, wert(e)));
  }
  const gruppen = new Map<string, BimElement[]>();
  for (const e of els) {
    const k = r.gruppierung === 'geschoss' ? e.geschoss ?? '(ohne Geschoß)' : r.gruppierung === 'typ' ? e.typ ?? '(ohne Typ)' : 'Summe';
    gruppen.set(k, [...(gruppen.get(k) ?? []), e]);
  }
  return [...gruppen].map(([k, l]) => zeile(`${r.gruppierung === 'summe' ? r.menge : k} (${l.length} ${l.length === 1 ? 'Bauteil' : 'Bauteile'}, BIM)`, l.reduce((s, e) => s + wert(e), 0)));
}

/** Ziel der Übernahme: Mengenermittlung des LV oder Ausmaß einer Rechnung */
export interface BimZiel { rechnungId?: string }

/**
 * Übernimmt die Mengen einer Regel in die Position: ersetzt die Zeilen
 * dieser Regel, händische Zeilen bleiben. Gibt Anzahl Zeilen und Summe zurück.
 */
export function bimRegelAnwenden(lv: Leistungsverzeichnis, modell: BimModell, r: BimRegel, ziel: BimZiel = { rechnungId: r.rechnungId }): { zeilen: number; summe: string } {
  const k = [...allePositionen(lv)].find((x) => positionsSchluessel(x.nr, x.pos.mfv).toUpperCase() === r.position.toUpperCase());
  if (!k) throw new Error(`Position ${r.position} gibt es in diesem LV nicht.`);
  const neu = bimRegelZeilen(modell, r);
  if (ziel.rechnungId) {
    const re = lv.abrechnung?.rechnungen.find((x) => x.id === ziel.rechnungId);
    if (!re) throw new Error('Rechnung nicht gefunden.');
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const m = (re.mengen[key] ??= {});
    const zeilen = [...(m.ausmass ?? []).filter((z) => z.bim !== r.id), ...neu];
    m.ausmass = zeilen.length ? zeilen : undefined;
    if (zeilen.length) delete m.eingereicht;
    return { zeilen: neu.length, summe: ausmassAuswerten(neu).summe };
  }
  const pos = k.pos;
  const zeilen = [...(pos.mengenermittlung ?? []).filter((z) => z.bim !== r.id), ...neu];
  pos.mengenermittlung = zeilen.length ? zeilen : undefined;
  mengenAktualisieren(lv);
  return { zeilen: neu.length, summe: ausmassAuswerten(neu).summe };
}

/** Entfernt die Zeilen einer Regel aus allen Positionen und Rechnungen */
export function bimRegelZeilenEntfernen(lv: Leistungsverzeichnis, regelId: string): void {
  for (const k of allePositionen(lv)) {
    if (k.pos.mengenermittlung?.some((z) => z.bim === regelId)) {
      const z = k.pos.mengenermittlung.filter((x) => x.bim !== regelId);
      k.pos.mengenermittlung = z.length ? z : undefined;
    }
  }
  for (const re of lv.abrechnung?.rechnungen ?? []) for (const m of Object.values(re.mengen)) {
    if (m.ausmass?.some((z) => z.bim === regelId)) { const z = m.ausmass.filter((x) => x.bim !== regelId); m.ausmass = z.length ? z : undefined; }
  }
  mengenAktualisieren(lv);
}

/** Welche Bauteile sind welchen Positionen zugeordnet (GlobalId → Positionsschlüssel) */
export function bimZuordnungen(modell: BimModell, regeln: BimRegel[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of regeln) {
    if (r.modellId !== modell.id) continue;
    for (const e of bimFiltern(modell.elemente, r.filter)) if (e.mengen[r.menge]) out.set(e.gid, [...(out.get(e.gid) ?? []), r.position]);
  }
  return out;
}

export function neueBimRegel(modellId: string, position: string, filter: BimFilter, menge: string, gruppierung: BimGruppierung = 'geschoss'): BimRegel {
  return { id: newId('br'), modellId, position, filter, menge, gruppierung };
}
