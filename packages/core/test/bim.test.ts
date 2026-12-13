import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, bimFiltern, bimMengenarten, bimMengeVorschlag, bimRegelAnwenden, bimRegelZeilenEntfernen, bimZuordnungen,
  ifcLesen, importOnlv, neueBimRegel, rechnungAnlegen, rechnungsMenge,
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
    expect(w1.mengen['Volumen']!.wert).toBeCloseTo(3.5, 6);
    expect(w1.mengen['Länge']!.wert).toBeCloseTo(5, 6);
    expect(w1.mengen['Breite']!.wert).toBeCloseTo(0.25, 6);
    expect(w1.mengen['Höhe']!.wert).toBeCloseTo(2.8, 6);
    expect(w1.mengen['Seitenfläche']!.wert).toBeCloseTo(14, 6);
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

  it('lehnt fremde Dateien ab', () => {
    expect(() => ifcLesen('<xml/>', 'x.ifc')).toThrow('Keine IFC-Datei');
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
    expect(bimRegelAnwenden(lv, m, r)).toEqual({ zeilen: 2, summe: '6.300' });
    expect(p1!.pos.menge).toBe('7.800');
    expect(p1!.pos.mengenermittlung!.map((z) => z.text)).toEqual(['händisch', 'Erdgeschoß (1 Bauteil, BIM)', 'Obergeschoß (1 Bauteil, BIM)']);
    // erneut anwenden ersetzt nur die BIM-Zeilen
    r.faktor = '1,1';
    r.gruppierung = 'element';
    bimRegelAnwenden(lv, m, r);
    expect(p1!.pos.mengenermittlung).toHaveLength(3);
    expect(p1!.pos.menge).toBe('8.430');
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
