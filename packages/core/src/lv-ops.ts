/**
 * Operationen auf dem LV (Anlegen, Suchen, Iterieren). Rein funktional
 * genug, um im Browser und am Server gleich zu laufen.
 */
import {
  newId,
  positionsnummer,
  type Grundtextnummer,
  type Leistungsgruppe,
  type Leistungsverzeichnis,
  type Position,
  type Unterleistungsgruppe,
} from './model.js';

export function createLv(init: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string } = {}): Leistungsverzeichnis {
  return {
    id: newId('lv'),
    art: 'ausschreibungs-lv',
    quelle: { format: 'NEU' },
    kenndaten: { ...init, waehrung: 'EUR' },
    preiserstellungsverfahren: 'Preisangebotsverfahren',
    leistungsbuecher: [],
    leistungsgruppen: [],
    kopfbereiche: [],
  };
}

export interface PositionsKontext {
  lg: Leistungsgruppe;
  ulg: Unterleistungsgruppe;
  gt: Grundtextnummer;
  pos: Position;
  nr: string;
}

export function* allePositionen(lv: Leistungsverzeichnis): Generator<PositionsKontext> {
  for (const lg of lv.leistungsgruppen)
    for (const ulg of lg.ulgs)
      for (const gt of ulg.grundtexte)
        for (const pos of gt.positionen) yield { lg, ulg, gt, pos, nr: positionsnummer(lg, ulg, gt, pos) };
}

export function findPosition(lv: Leistungsverzeichnis, id: string): PositionsKontext | undefined {
  for (const k of allePositionen(lv)) if (k.pos.id === id) return k;
  return undefined;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function addLeistungsgruppe(lv: Leistungsverzeichnis, ueberschrift: string, nr?: string): Leistungsgruppe {
  const next = nr ?? pad2(Math.max(-1, ...lv.leistungsgruppen.map((l) => Number(l.nr) || 0)) + 1);
  const lg: Leistungsgruppe = { id: newId('lg'), nr: next, ueberschrift, ulgs: [] };
  lv.leistungsgruppen.push(lg);
  lv.leistungsgruppen.sort((a, b) => a.nr.localeCompare(b.nr));
  return lg;
}

export function addUnterleistungsgruppe(lg: Leistungsgruppe, ueberschrift: string, nr?: string): Unterleistungsgruppe {
  const next = nr ?? pad2(Math.max(0, ...lg.ulgs.map((u) => Number(u.nr) || 0)) + 1);
  const ulg: Unterleistungsgruppe = { id: newId('ulg'), nr: next, ueberschrift, grundtexte: [] };
  lg.ulgs.push(ulg);
  lg.ulgs.sort((a, b) => a.nr.localeCompare(b.nr));
  return ulg;
}

/** Legt eine neue frei formulierte Position (Herkunft "Z") in einer ULG an. */
export function addPosition(ulg: Unterleistungsgruppe, data: Partial<Position> = {}, lb?: { lgNr: string; nummern?: ReadonlySet<string> }): { gt: Grundtextnummer; pos: Position } {
  const hoechste = Math.max(0, ...ulg.grundtexte.map((g) => Number(g.nr) || 0));
  // nach der höchsten Nummer; im Standard-Leistungsbuch vergebene Grundtextnummern überspringen
  const belegt = new Set(ulg.grundtexte.map((g) => g.nr));
  const frei = (i: number) => !belegt.has(pad2(i)) && !lb?.nummern?.has(`${lb.lgNr}${ulg.nr}${pad2(i)}`);
  let i = hoechste + 1;
  while (i <= 99 && !frei(i)) i++;
  if (i > 99) { i = 1; while (i <= 99 && !frei(i)) i++; }
  if (i > 99) throw new Error(`In der ULG ${ulg.nr} ist keine Grundtextnummer mehr frei.`);
  const nr = pad2(i);
  const pos: Position = {
    id: newId('pos'),
    typ: 'folgeposition',
    ftnr: 'A',
    mfv: '',
    stichwort: 'Neue Position',
    herkunftskennzeichen: 'Z',
    einheit: 'Stk',
    positionsart: 'normalposition',
    leistungsteil: '1',
    menge: '1.00',
    nichtAngeboten: true,
    ...data,
  };
  const gt: Grundtextnummer = { id: newId('gt'), nr, grundtext: { langtext: [], herkunftskennzeichen: 'Z' }, positionen: [pos] };
  ulg.grundtexte.push(gt);
  return { gt, pos };
}

/** Fügt einer Grundtextnummer eine weitere Folgeposition (nächster Buchstabe) hinzu. */
export function addFolgeposition(gt: Grundtextnummer, data: Partial<Position> = {}, lb?: { praefix: string; nummern?: ReadonlySet<string> }): Position {
  const used = new Set(gt.positionen.map((p) => p.ftnr));
  const alle = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  // im Standard-Leistungsbuch vergebene Folgetexte nicht für Z-Positionen verwenden
  const ftnr = alle.find((c) => !used.has(c) && !lb?.nummern?.has(`${lb.praefix}${c}`)) ?? alle.find((c) => !used.has(c)) ?? 'Z';
  const pos: Position = {
    id: newId('pos'), typ: 'folgeposition', ftnr, mfv: '', stichwort: 'Neue Position', herkunftskennzeichen: 'Z',
    einheit: 'Stk', positionsart: 'normalposition', leistungsteil: '1', menge: '1.00', nichtAngeboten: true, ...data,
  };
  gt.positionen.push(pos);
  gt.positionen.sort((a, b) => (a.ftnr ?? '').localeCompare(b.ftnr ?? ''));
  return pos;
}

export function removePosition(lv: Leistungsverzeichnis, id: string): boolean {
  const k = findPosition(lv, id);
  if (!k) return false;
  k.gt.positionen = k.gt.positionen.filter((p) => p.id !== id);
  if (k.gt.positionen.length === 0) k.ulg.grundtexte = k.ulg.grundtexte.filter((g) => g !== k.gt);
  return true;
}
