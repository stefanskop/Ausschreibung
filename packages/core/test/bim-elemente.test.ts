import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  abrechnungsVorschlaege, bimAbrechnungsgrad,
  addLeistungsgruppe, addPosition, addUnterleistungsgruppe, allePositionen, bauelementAusLv, bauteileInsAufmassblatt, bimAufgemessen, bimElementDoppelt,
  bimElementEntfernen, bimElementStand, bimElementZuordnen, blattAuswerten, createLv, ifcLesen, neuesAufmassblatt, positionsSchluessel, type Leistungsverzeichnis,
} from '../src/index.js';

const modell = () => ifcLesen(readFileSync(new URL('./fixtures/beispiel.ifc', import.meta.url), 'utf8'), 'beispiel.ifc');
const pos = (lv: Leistungsverzeichnis, key: string) => [...allePositionen(lv)].find((k) => positionsSchluessel(k.nr, k.pos.mfv) === key)?.pos;

/** Wandelement je m²: Schalung 2 m²/m², Beton 0,25 m³/m² */
function wandElement() {
  const lv = createLv();
  const ulg = addUnterleistungsgruppe(addLeistungsgruppe(lv, 'Beton- und Stahlbetonarbeiten', '07'), 'Wände', '04');
  const a = addPosition(ulg, { stichwort: 'Schalung Wand', einheit: 'm2', menge: '200', einheitspreis: '50.00' }).pos;
  const b = addPosition(ulg, { stichwort: 'Beton Wand', einheit: 'm3', menge: '25', einheitspreis: '180.00' }).pos;
  return bauelementAusLv(lv, [a.id, b.id], { name: 'STB-Wand 25', einheit: 'm2', menge: '100' });
}
const waende = { klassen: ['IfcWall'] };

describe('LV aus dem BIM-Modell', () => {
  it('legt aus Bauteilen und Bauelement ein Roh-LV mit Gruppen, Positionen und Mengen an', () => {
    const lv = createLv(), m = modell();
    const e = bimElementZuordnen(lv, m, wandElement(), { filter: waende, menge: 'Seitenfläche' });
    expect(e).toMatchObject({ neu: ['070401A', '070402A'], vorhanden: [], ersetzt: [] });
    expect(lv.leistungsgruppen.map((l) => [l.nr, l.ueberschrift, l.ulgs[0]!.ueberschrift])).toEqual([['07', 'Beton- und Stahlbetonarbeiten', 'Wände']]);
    const flaeche = m.elemente.filter((x) => x.klasse.startsWith('IfcWall')).reduce((s, x) => s + x.mengen['Seitenfläche']!.wert, 0);
    expect(Number(pos(lv, '070401A')!.menge)).toBeCloseTo(flaeche * 2, 2);
    expect(Number(pos(lv, '070402A')!.menge)).toBeCloseTo(flaeche * 0.25, 2);
    const [s] = bimElementStand(lv, m);
    expect(s).toMatchObject({ name: 'STB-Wand 25', bauteile: 2, ohnePreis: 0 });
    expect(Number(s!.elementmenge)).toBeCloseTo(flaeche, 2);
    expect(Number(s!.kosten)).toBeCloseTo(flaeche * (2 * 50 + 0.25 * 180), 0);
  });

  it('verwendet vorhandene Positionen, meldet ersetzte Mengen und nimmt eine Zuordnung sauber zurück', () => {
    const lv = createLv(), m = modell(), el = wandElement();
    const ulg = addUnterleistungsgruppe(addLeistungsgruppe(lv, 'Beton', '07'), 'Wände', '04');
    addPosition(ulg, { stichwort: 'Schalung Wand', einheit: 'm2', menge: '10' });
    addPosition(ulg, { stichwort: 'Etwas anderes', einheit: 'm3', menge: '3' });
    const a = bimElementZuordnen(lv, m, el, { filter: { name: 'Wand-001' }, menge: 'Seitenfläche' });
    expect(a).toMatchObject({ neu: ['070403A'], vorhanden: ['070401A'], ersetzt: ['070401A'] });
    expect(pos(lv, '070402A')!.menge).toBe('3');
    expect(bimElementDoppelt(lv, m, el.id, new Set(m.elemente.map((x) => x.gid)))).toBe(1);
    // zweite Zuordnung summiert in dieselben Positionen
    const einzeln = Number(pos(lv, '070403A')!.menge);
    const b = bimElementZuordnen(lv, m, el, { filter: { name: 'Wand-002' }, menge: 'Seitenfläche', faktor: '1,05' });
    expect(b.neu).toEqual([]);
    expect(Number(pos(lv, '070403A')!.menge)).toBeGreaterThan(einzeln);
    // die erste Zuordnung hat die Position angelegt; sie bleibt, solange die zweite sie braucht
    expect(bimElementEntfernen(lv, a.zuordnungId).positionenEntfernt).toEqual([]);
    expect(pos(lv, '070403A')).toBeDefined();
    expect(bimElementEntfernen(lv, b.zuordnungId).positionenEntfernt).toEqual(['070403A']);
    expect(pos(lv, '070401A')!.menge).toBe('0.000');
    expect(lv.bim!.regeln).toEqual([]);
  });

  it('kommt mit älteren Bauelementen ohne Herkunft zurecht', () => {
    const lv = createLv(), el = wandElement();
    for (const t of el.teile) delete t.herkunft;
    const e = bimElementZuordnen(lv, modell(), el, { filter: waende, menge: 'Seitenfläche' });
    expect(e.neu).toEqual(['900101A', '900102A']);
    expect(lv.leistungsgruppen[0]!.ueberschrift).toBe('Bauelemente');
    expect(() => bimElementZuordnen(lv, modell(), el, { filter: { name: 'gibt es nicht' }, menge: 'Seitenfläche' })).toThrow('Kein ausgewähltes Bauteil');
  });
});

describe('Abrechnung im 3D-Modell', () => {
  it('übernimmt Bauteile ins Aufmaßblatt und verhindert doppelte Verrechnung', () => {
    const lv = createLv(), m = modell();
    bimElementZuordnen(lv, m, wandElement(), { filter: waende, menge: 'Seitenfläche' });
    const [w1, w2] = m.elemente.filter((x) => x.klasse.startsWith('IfcWall')).map((x) => x.gid) as [string, string];
    const fenster = m.elemente.find((x) => x.klasse === 'IfcWindow')!.gid;
    const blatt = neuesAufmassblatt(lv);
    const wahl = { position: '070402A', menge: 'Volumen' };
    const a = bauteileInsAufmassblatt(lv, blatt.id, m, { ...wahl, gids: [w1, fenster], anteil: '60' });
    expect(a).toMatchObject({ zeilen: 1, ohneMenge: [fenster], bereits: [] });
    const v1 = m.elemente.find((x) => x.gid === w1)!.mengen['Volumen']!.wert;
    expect(Number(blattAuswerten(lv, blatt).positionen['070402A']!.original)).toBeCloseTo(v1 * 0.6, 2);
    expect(a.summe).toBe(blattAuswerten(lv, blatt).positionen['070402A']!.original);
    expect(abrechnungsVorschlaege(lv, m, new Set([w1, w2]))).toEqual([{ position: '070401A', menge: 'Seitenfläche', faktor: '2' }, { position: '070402A', menge: 'Seitenfläche', faktor: '0,25' }]);
    expect(abrechnungsVorschlaege(lv, m, new Set([w1, fenster]))).toEqual([]);
    expect(bimAbrechnungsgrad(bimAufgemessen(lv)).get(w1)).toBe(60);
    expect(bimAbrechnungsgrad(bimAufgemessen(lv), '070401A').size).toBe(0);
    // der Rest wird auf 100 % begrenzt, danach ist das Bauteil fertig
    expect(bauteileInsAufmassblatt(lv, blatt.id, m, { ...wahl, gids: [w1, w2] })).toMatchObject({ zeilen: 2, gekuerzt: [w1] });
    expect(bauteileInsAufmassblatt(lv, blatt.id, m, { ...wahl, gids: [w1, w2] })).toMatchObject({ zeilen: 0, bereits: [w1, w2] });
    expect(bimAufgemessen(lv).get(w1)!.map((x) => x.anteil)).toEqual(['60.00', '40.00']);
    // gestrichene Zeilen geben das Bauteil wieder frei
    blatt.zeilen.find((z) => z.bimBauteil === w2)!.gestrichen = true;
    expect(bauteileInsAufmassblatt(lv, blatt.id, m, { ...wahl, gids: [w2] }).zeilen).toBe(1);
    blatt.status = 'geprueft';
    expect(() => bauteileInsAufmassblatt(lv, blatt.id, m, { ...wahl, gids: [w2] })).toThrow('bereits geprüft');
    expect(() => bauteileInsAufmassblatt(lv, neuesAufmassblatt(lv).id, m, { ...wahl, gids: [w2], anteil: '120' })).toThrow('zwischen 0 und 100');
  });
});
