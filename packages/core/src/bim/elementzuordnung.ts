/**
 * LV aus dem BIM-Modell: Bauteile einem Bauelement zuordnen.
 *
 * Ein Bauelement fasst mehrere Positionen mit Mengenfaktor zusammen (z.B. Wandaufbau je m²). Die Zuordnung
 * legt die Positionen in ihrer Leistungsgruppe an (oder verwendet die vorhandenen) und erzeugt je Position
 * eine Mengenregel. Damit entsteht aus dem Modell ein Roh-LV mit Mengen, das bei einem neuen Modellstand
 * mit einem Klick neu gerechnet wird.
 */
import { addLeistungsgruppe, addUnterleistungsgruppe, allePositionen, removePosition, type PositionsKontext } from '../lv-ops.js';
import { ausmassAuswerten } from '../mengenermittlung.js';
import { newId, type Grundtextnummer, type Leistungsgruppe, type Leistungsverzeichnis, type Position, type Unterleistungsgruppe } from '../model.js';
import type { Bauelement, BauelementTeil } from '../stammdaten.js';
import { betrag, fromScaled, normalizeDecimal, toScaled } from '../util/decimal.js';
import { positionsSchluessel } from '../vergabe.js';
import type { BimModell } from './ifc.js';
import { faktorAnsatz, bimFiltern, bimRegelAnwenden, bimRegelZeilen, bimRegelZeilenEntfernen, neueBimRegel, type BimFilter, type BimGruppierung, type BimRegel } from './zuordnung.js';

const FTNR = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const pad2 = (n: number) => String(n).padStart(2, '0');
const stichwort = (p: Position) => (p.stichwort ?? [p.stichwortKurz, p.stichwortLuecke].filter(Boolean).join(' ')).trim();
const gleichePosition = (a: Position, b: Position) => stichwort(a) === stichwort(b) && a.einheit === b.einheit && JSON.stringify(a.langtext ?? []) === JSON.stringify(b.langtext ?? []);
const grundtextGleich = (a: Grundtextnummer['grundtext'], b: Grundtextnummer['grundtext']) => JSON.stringify(a?.langtext ?? []) === JSON.stringify(b?.langtext ?? []);

function freieNummer(belegt: string[], von: number, was: string): string {
  const s = new Set(belegt);
  for (let i = von; i <= 99; i++) if (!s.has(pad2(i))) return pad2(i);
  for (let i = 1; i < von; i++) if (!s.has(pad2(i))) return pad2(i);
  throw new Error(`Es ist keine ${was} mehr frei.`);
}

function gruppeFinden(lv: Leistungsverzeichnis, e: Bauelement, t: BauelementTeil): Unterleistungsgruppe {
  const h = t.herkunft;
  if (!h) {
    // Ältere Bauelemente kennen ihre Leistungsgruppe nicht: Sammelgruppe je Bauelement
    const lg: Leistungsgruppe = lv.leistungsgruppen.find((l) => l.ueberschrift === 'Bauelemente') ?? addLeistungsgruppe(lv, 'Bauelemente', freieNummer(lv.leistungsgruppen.map((l) => l.nr), 90, 'Leistungsgruppennummer'));
    return lg.ulgs.find((u) => u.ueberschrift === e.name) ?? addUnterleistungsgruppe(lg, e.name, freieNummer(lg.ulgs.map((u) => u.nr), 1, 'Unterleistungsgruppennummer'));
  }
  const lg = lv.leistungsgruppen.find((l) => l.nr === h.lg) ?? addLeistungsgruppe(lv, h.lgUeberschrift ?? '', h.lg);
  return lg.ulgs.find((u) => u.nr === h.ulg) ?? addUnterleistungsgruppe(lg, h.ulgUeberschrift ?? '', h.ulg);
}

/** Sucht die Position des Bauelementteils im LV oder legt sie in ihrer Gruppe an */
function positionFinden(lv: Leistungsverzeichnis, e: Bauelement, t: BauelementTeil): { k: PositionsKontext; neu: boolean } {
  const kontext = (id: string) => [...allePositionen(lv)].find((x) => x.pos.id === id)!;
  const ulg = gruppeFinden(lv, e, t);
  const h = t.herkunft;
  const da = ulg.grundtexte.flatMap((g) => g.positionen.map((p) => ({ g, p })))
    .filter((x) => gleichePosition(x.p, t.position) && (!h?.grundtext || grundtextGleich(x.g.grundtext, h.grundtext)));
  const treffer = da.find((x) => x.g.nr === h?.gt && x.p.ftnr === t.position.ftnr) ?? da[0];
  if (treffer) return { k: kontext(treffer.p.id), neu: false };

  const p: Position = { ...structuredClone(t.position), id: newId('pos'), menge: '0.000' };
  const vorhanden = h && ulg.grundtexte.find((g) => g.nr === h.gt);
  // Freie Positionen ohne gemeinsamen Grundtext bekommen eine eigene Grundtextnummer
  if (vorhanden && h.grundtext?.langtext?.length && p.ftnr && vorhanden.positionen.every((x) => x.ftnr) && grundtextGleich(vorhanden.grundtext, h.grundtext)) {
    const belegt = new Set(vorhanden.positionen.map((x) => x.ftnr));
    if (belegt.has(p.ftnr)) p.ftnr = FTNR.find((c) => !belegt.has(c));
    if (!p.ftnr) throw new Error(`In der Grundtextnummer ${h.lg}${h.ulg}${h.gt} ist kein Folgetext mehr frei.`);
    vorhanden.positionen.push(p);
    vorhanden.positionen.sort((a, b) => (a.ftnr ?? '').localeCompare(b.ftnr ?? ''));
  } else {
    const nummern = ulg.grundtexte.map((g) => g.nr);
    const nr = h && !vorhanden ? h.gt : freieNummer(nummern, Math.max(0, ...nummern.map((n) => Number(n) || 0)) + 1, 'Grundtextnummer');
    if (!h) { p.ftnr = 'A'; p.mfv = ''; }
    ulg.grundtexte.push({ id: newId('gt'), nr, grundtext: h?.grundtext ? structuredClone(h.grundtext) : { langtext: [], herkunftskennzeichen: p.herkunftskennzeichen ?? 'Z' }, positionen: [p] });
    ulg.grundtexte.sort((a, b) => a.nr.localeCompare(b.nr));
  }
  if (t.kalkulation && lv.kalkulation) lv.kalkulation.positionen[p.id] = { ...structuredClone(t.kalkulation), komponenten: t.kalkulation.komponenten.map((c) => ({ ...c, id: newId('ko') })) };
  return { k: kontext(p.id), neu: true };
}

/** Faktor des Elementteils mit dem Faktor der Zuordnung, als Rechenansatz („0,25“ bzw. „1,05*0,25“) */
function regelFaktor(teil: string, faktor?: string): string | undefined {
  const t = (normalizeDecimal(teil) ?? '1').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
  return [faktorAnsatz(faktor), t === '1' ? undefined : t].filter(Boolean).join('*') || undefined;
}

export interface ElementZuordnungErgebnis {
  zuordnungId: string;
  /** Positionsschlüssel der neu angelegten Positionen */
  neu: string[];
  /** Verwendete vorhandene Positionen */
  vorhanden: string[];
  /** Vorhandene Positionen, deren händisch eingetragene Menge durch die Menge aus dem Modell ersetzt wurde */
  ersetzt: string[];
}

/** Ordnet die gefilterten Bauteile einem Bauelement zu: Positionen, Mengenregeln und Mengen entstehen in einem Schritt */
export function bimElementZuordnen(
  lv: Leistungsverzeichnis, modell: BimModell, e: Bauelement,
  o: { filter: BimFilter; menge: string; faktor?: string; gruppierung?: BimGruppierung },
): ElementZuordnungErgebnis {
  if (!e.teile.length) throw new Error(`Das Bauelement „${e.name}“ enthält keine Positionen.`);
  if (!bimFiltern(modell.elemente, o.filter).some((x) => x.mengen[o.menge])) throw new Error(`Kein ausgewähltes Bauteil hat die Menge „${o.menge}“.`);
  const erg: ElementZuordnungErgebnis = { zuordnungId: newId('bz'), neu: [], vorhanden: [], ersetzt: [] };
  lv.bim ??= { modelle: [], regeln: [] };
  for (const t of e.teile) {
    const { k, neu } = positionFinden(lv, e, t);
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (neu) erg.neu.push(key);
    else if (!erg.neu.includes(key) && !erg.vorhanden.includes(key)) {
      erg.vorhanden.push(key);
      if (!k.pos.mengenermittlung?.length && toScaled(normalizeDecimal(k.pos.menge) ?? '0', 3) !== 0n) erg.ersetzt.push(key);
    }
    const r: BimRegel = {
      ...neueBimRegel(modell.id, key, structuredClone(o.filter), o.menge, o.gruppierung ?? 'geschoss'),
      faktor: regelFaktor(t.faktor, o.faktor),
      element: { zuordnungId: erg.zuordnungId, bauelementId: e.id, name: e.name, einheit: e.einheit, ...(o.faktor?.trim() ? { faktor: o.faktor.trim() } : {}), ...(neu ? { angelegt: true } : {}) },
    };
    lv.bim.regeln.push(r);
    bimRegelAnwenden(lv, modell, r);
  }
  return erg;
}

/** Entfernt eine Elementzuordnung samt Mengen; von ihr angelegte und sonst nicht verwendete Positionen entfallen */
export function bimElementEntfernen(lv: Leistungsverzeichnis, zuordnungId: string): { positionenEntfernt: string[] } {
  const alle = lv.bim?.regeln ?? [];
  const weg = alle.filter((r) => r.element?.zuordnungId === zuordnungId);
  const rest = alle.filter((r) => r.element?.zuordnungId !== zuordnungId);
  const entfernt: string[] = [];
  for (const r of weg) bimRegelZeilenEntfernen(lv, r.id);
  for (const key of new Set(weg.map((r) => r.position))) {
    const k = [...allePositionen(lv)].find((x) => positionsSchluessel(x.nr, x.pos.mfv) === key);
    if (!k || k.pos.mengenermittlung?.length) {
      // Die Position gehört nun der nächsten Elementzuordnung, die sie verwendet
      const erbe = rest.find((r) => r.position === key && r.element);
      if (k && erbe && weg.some((r) => r.position === key && r.element!.angelegt)) erbe.element = { ...erbe.element!, angelegt: true };
      continue;
    }
    if (weg.some((r) => r.position === key && r.element!.angelegt) && !rest.some((r) => r.position === key)) {
      if (lv.kalkulation) delete lv.kalkulation.positionen[k.pos.id];
      removePosition(lv, k.pos.id);
      entfernt.push(key);
    } else k.pos.menge = '0.000';
  }
  if (lv.bim) lv.bim.regeln = rest;
  return { positionenEntfernt: entfernt };
}

export interface BimElementStand {
  zuordnungId: string;
  name: string;
  einheit: string;
  filter: BimFilter;
  menge: string;
  modellId: string;
  positionen: string[];
  /** Menge des Bauelements aus dem Modell (fehlt, wenn ein anderes Modell geladen ist) */
  elementmenge?: string;
  bauteile?: number;
  /** Summe der Positionen dieses Elements (Menge × Einheitspreis); nur bepreiste Positionen */
  kosten?: string;
  ohnePreis: number;
}

/** Übersicht der Elementzuordnungen mit Menge und Kosten */
export function bimElementStand(lv: Leistungsverzeichnis, modell?: BimModell): BimElementStand[] {
  const pos = new Map([...allePositionen(lv)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos]));
  const gruppen = new Map<string, BimRegel[]>();
  for (const r of lv.bim?.regeln ?? []) if (r.element) gruppen.set(r.element.zuordnungId, [...(gruppen.get(r.element.zuordnungId) ?? []), r]);
  return [...gruppen].map(([zuordnungId, regeln]): BimElementStand => {
    const r = regeln[0]!, el = r.element!;
    const s: BimElementStand = { zuordnungId, name: el.name, einheit: el.einheit, filter: r.filter, menge: r.menge, modellId: r.modellId, positionen: regeln.map((x) => x.position), ohnePreis: 0 };
    s.ohnePreis = regeln.filter((x) => !normalizeDecimal(pos.get(x.position)?.einheitspreis)).length;
    if (!modell || modell.id !== r.modellId) return s;
    const summe = (x: BimRegel) => ausmassAuswerten(bimRegelZeilen(modell, x)).summe;
    s.bauteile = bimFiltern(modell.elemente, r.filter).filter((x) => x.mengen[r.menge]).length;
    s.elementmenge = summe({ ...r, faktor: el.faktor });
    s.kosten = fromScaled(regeln.reduce((a, x) => {
      const ep = normalizeDecimal(pos.get(x.position)?.einheitspreis);
      return ep ? a + toScaled(betrag(summe(x), ep), 2) : a;
    }, 0n), 2);
    return s;
  });
}

/** Bauteile der Auswahl, die demselben Bauelement schon zugeordnet sind (würden doppelt zählen) */
export function bimElementDoppelt(lv: Leistungsverzeichnis, modell: BimModell, bauelementId: string, gids: ReadonlySet<string>): number {
  const schon = new Set<string>();
  for (const r of lv.bim?.regeln ?? []) {
    if (r.modellId !== modell.id || r.element?.bauelementId !== bauelementId) continue;
    for (const e of bimFiltern(modell.elemente, r.filter)) if (e.mengen[r.menge] && gids.has(e.gid)) schon.add(e.gid);
  }
  return schon.size;
}

/** Bauteile des Modells ohne Zuordnung zu einer Position (Vollständigkeitskontrolle) */
export function bimOhneZuordnung(modell: BimModell, zugeordnet: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of modell.elemente) if (!zugeordnet.has(e.gid)) out.set(e.klasse, (out.get(e.klasse) ?? 0) + 1);
  return out;
}
