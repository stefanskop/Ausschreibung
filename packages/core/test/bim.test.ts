import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, bimFehlendeBauteile, bimFiltern, bimMengenarten, bimMengeVorschlag, bimRegelAnwenden, bimRegelZeilenEntfernen, bimSortieren, bimZuordnungen,
  ifcLesen, ifcLesenMitNetz, importOnlv, neueBimRegel, rechnungAnlegen, rechnungsMenge, type BimElement,
} from '../src/index.js';
import { stepText } from '../src/bim/step.js';
import { exportBimXlsx } from '../src/export/bim.js';

const modell = () => ifcLesen(readFileSync(new URL('./fixtures/beispiel.ifc', import.meta.url), 'utf8'), 'beispiel.ifc');

describe('IFC einlesen', () => {
  it('liest Bauteile, Geschoße, Typen, Material, Eigenschaften und Mengen', () => {
    const m = modell();
    expect(m.schema).toBe('IFC4');
    expect(m.projekt).toBe('Musterhaus Graz');
    expect(m.elemente.map((e) => e.klasse).sort()).toEqual(['IfcSlab', 'IfcWall', 'IfcWall', 'IfcWindow']);
    const w1 = m.elemente.find((e) => e.name === 'Wand-001')!;
    expect(w1).toMatchObject({ typ: 'STB 25', geschoss: 'Erdgeschoß', material: 'STB 25 cm', tag: 'W1' });
    expect(w1.eigenschaften['Pset_WallCommon.IsExternal']).toBe('ja');
    // Exemplarwert hat Vorrang vor dem Typ
    expect(m.elemente.find((e) => e.name === 'Wand-002')!.eigenschaften['Pset_WallCommon.IsExternal']).toBe('nein');
    // Extrusion in mm: 5 × 0,25 × 2,8; gedreht → Länge/Breite trotzdem richtig
    expect(w1.mengen['Volumen brutto']!.wert).toBeCloseTo(3.5, 6);
    // Öffnung 1,20 × 1,30 abgezogen (Tiefe auf die Wanddicke begrenzt)
    expect(w1.mengen['Volumen']!.wert).toBeCloseTo(3.5 - 1.56 * 0.25, 6);
    expect(w1.mengen['Öffnungsfläche']!.wert).toBeCloseTo(1.56, 6);
    expect(w1.mengen['Öffnungen']!.wert).toBe(1);
    expect(w1.mengen['Länge']!.wert).toBeCloseTo(5, 6);
    expect(w1.mengen['Breite']!.wert).toBeCloseTo(0.25, 6);
    expect(w1.mengen['Höhe']!.wert).toBeCloseTo(2.8, 6);
    expect(w1.mengen['Seitenfläche brutto']!.wert).toBeCloseTo(14, 6);
    expect(w1.mengen['Seitenfläche']!.wert).toBeCloseTo(14 - 1.56, 6);
    expect(m.elemente.find((e) => e.name === 'Wand-002')!.mengen['Öffnungen']).toBeUndefined();
    const d = m.elemente.find((e) => e.klasse === 'IfcSlab')!;
    expect(d).toMatchObject({ geschoss: 'Obergeschoß', material: 'Stahlbeton C25/30' });
    expect(d.mengen['Volumen']!.wert).toBeCloseTo(4, 6);
    expect(d.mengen['Grundfläche']!.wert).toBeCloseTo(20, 6);
    // Mengensatz aus dem CAD in Projekteinheit (mm → m)
    const f = m.elemente.find((e) => e.klasse === 'IfcWindow')!;
    expect(f.mengen['Area']).toEqual({ wert: 1.56, art: 'flaeche' });
    expect(f.mengen['Perimeter']).toEqual({ wert: 5, art: 'laenge' });
    expect(stepText("Gr\\X2\\00FC\\X0\\n 'x'' \\S\\d")).toBe("Grün 'x' ä");
  });

  it('liefert ein Dreiecksnetz für die 3D-Ansicht', () => {
    const { modell: m, netz } = ifcLesenMitNetz(readFileSync(new URL('./fixtures/beispiel.ifc', import.meta.url), 'utf8'), 'beispiel.ifc');
    expect(netz!.teile.map((t) => t.klasse).sort()).toEqual(['IfcSlab', 'IfcWall', 'IfcWall']);
    const w = netz!.teile.find((t) => t.gid === m.elemente.find((e) => e.name === 'Wand-001')!.gid)!;
    expect(w.anzahl / 3).toBe(12); // Quader: 6 Seiten × 2 Dreiecke
    expect(Math.max(...netz!.punkte.filter((_, i) => i % 3 === 2))).toBe(580); // OG-Decke bis 3,00 + Wand 2,80 in cm
  });

  it('lehnt fremde Dateien ab', () => {
    expect(() => ifcLesen('<xml/>', 'x.ifc')).toThrow('Keine IFC-Datei');
  });
});

describe('Bauteile wählen und sortieren', () => {
  it('beschränkt eine Regel auf einzeln gewählte Bauteile', () => {
    const m = modell();
    const lv = importOnlv(readFileSync(new URL('./fixtures/beispiel.onlv', import.meta.url), 'utf8'));
    const p = [...allePositionen(lv)].find((k) => k.pos.einheit !== undefined)!;
    const filter = { bauteile: ['2Wall00000000000000002', 'gibt-es-nicht'] };
    const r = neueBimRegel(m.id, p.nr + (p.pos.mfv ?? ''), filter, 'Volumen', 'element');
    expect(bimFiltern(m.elemente, filter).map((e) => e.name)).toEqual(['Wand-002']);
    expect(bimRegelAnwenden(lv, m, r)).toEqual({ zeilen: 1, summe: '2.800' });
    expect([...bimZuordnungen(m, [r]).keys()]).toEqual(['2Wall00000000000000002']);
    expect(bimFehlendeBauteile(m, filter)).toBe(1);
    expect(bimFehlendeBauteile(m, { klassen: ['IfcWall'] })).toBe(0);
  });

  it('sortiert Texte alphabetisch, Zahlen nach Größe und leere Werte ans Ende', () => {
    const el = (name: string | undefined, n?: number): BimElement => ({ gid: `${name}`, klasse: 'IfcWall', name, mengen: n === undefined ? {} : { V: { wert: n, art: 'volumen' as const } }, eigenschaften: {} });
    const l = [el('Wand 10', 2), el(undefined, 1), el('wand 9', 10), el('Überzug'), el('Träger', 3)];
    expect(bimSortieren(l, (e) => e.name).map((e) => e.name)).toEqual(['Träger', 'Überzug', 'wand 9', 'Wand 10', undefined]);
    expect(bimSortieren(l, (e) => e.name, true).map((e) => e.name)).toEqual(['Wand 10', 'wand 9', 'Überzug', 'Träger', undefined]);
    expect(bimSortieren(l, (e) => e.mengen['V']?.wert).map((e) => e.mengen['V']?.wert)).toEqual([1, 2, 3, 10, undefined]);
    expect(l[0]!.name).toBe('Wand 10');
  });
});

describe('Zuordnung zu Positionen', () => {
  it('übernimmt Mengen nach Regeln in Mengenermittlung und Rechnungsausmaß', async () => {
    const m = modell();
    const lv = importOnlv(readFileSync(new URL('./fixtures/beispiel.onlv', import.meta.url), 'utf8'));
    lv.art = 'angebots-lv';
    const [p1, p2] = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);
    const key1 = p1!.nr + (p1!.pos.mfv ?? '');
    const key2 = p2!.nr + (p2!.pos.mfv ?? '');
    const arten = bimMengenarten(m.elemente);
    expect(bimMengeVorschlag(arten, 'm3')).toBe('Volumen');
    expect(bimMengeVorschlag(arten, 'm²')).toBe('Seitenfläche');
    expect(bimFiltern(m.elemente, { klassen: ['IfcWall'], eigenschaft: { name: 'Pset_WallCommon.IsExternal', wert: 'ja' } })).toHaveLength(1);

    const r = neueBimRegel(m.id, key1, { klassen: ['IfcWall'] }, 'Volumen', 'geschoss');
    p1!.pos.mengenermittlung = [{ id: 'hand', formel: '1,5', text: 'händisch' }];
    expect(bimRegelAnwenden(lv, m, r)).toEqual({ zeilen: 2, summe: '5.910' }); // Wand-001 mit abgezogener Öffnung
    expect(p1!.pos.menge).toBe('7.410');
    expect(p1!.pos.mengenermittlung!.map((z) => z.text)).toEqual(['händisch', 'Erdgeschoß (1 Bauteil, BIM)', 'Obergeschoß (1 Bauteil, BIM)']);
    // erneut anwenden ersetzt nur die BIM-Zeilen
    r.faktor = '1,1';
    r.gruppierung = 'element';
    bimRegelAnwenden(lv, m, r);
    expect(p1!.pos.mengenermittlung).toHaveLength(3);
    expect(p1!.pos.menge).toBe('8.001');
    expect(bimZuordnungen(m, [r]).get('2Wall00000000000000001')).toEqual([key1]);

    // Rechnungsausmaß
    lv.abrechnung = { rechnungen: [], regie: [], nachtraege: [] };
    const re = rechnungAnlegen(lv);
    bimRegelAnwenden(lv, m, neueBimRegel(m.id, key2, { klassen: ['IfcSlab'] }, 'Grundfläche', 'summe'), { rechnungId: re.id });
    expect(rechnungsMenge(re, key2, lv)).toBe('20.000');

    bimRegelZeilenEntfernen(lv, r.id);
    expect(p1!.pos.menge).toBe('1.500');
    const x = await exportBimXlsx(m, [r]);
    expect(x.subarray(0, 2).toString()).toBe('PK');
  });
});
