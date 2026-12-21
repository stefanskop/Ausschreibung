import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addLeistungsgruppe,
  addUnterleistungsgruppe,
  allePositionen,
  alsLeistungsbuch,
  einfuegen,
  exportOnlb,
  exportOnlv,
  gruppeAendern,
  gruppeLoeschen,
  importFile,
  importOnlv,
  kopieren,
  loeschen,
  umnummerieren,
  verschieben,
} from '../src/index.js';
import { parseXml, type XmlElement } from '../src/xml/tree.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const onlb = readFileSync(join(__dirname, 'fixtures/beispiel.onlb'), 'utf8');
const nrs = (lv: ReturnType<typeof importOnlv>) => [...allePositionen(lv)].map((k) => k.nr);
const posId = (lv: ReturnType<typeof importOnlv>, nr: string) => [...allePositionen(lv)].find((k) => k.nr === nr)!.pos.id;

describe('Kopieren und Einfügen', () => {
  it('fügt Kopien mit neuer Grundtextnummer ein, auch in ein anderes LV', () => {
    const lv = importOnlv(fixture);
    const ablage = kopieren(lv, [posId(lv, '011202B'), posId(lv, '011202A')]);
    expect(ablage.grundtexte).toHaveLength(1);
    expect(ablage.grundtexte[0]!.positionen.map((p) => p.ftnr)).toEqual(['A', 'B']);

    const ziel = importOnlv(fixture);
    const ulg = ziel.leistungsgruppen[0]!.ulgs[0]!;
    const neu = einfuegen(ulg, JSON.parse(JSON.stringify(ablage)));
    expect(neu).toHaveLength(2);
    expect(nrs(ziel)).toEqual(['011201A', '011201B', '011202A', '011202B', '011240', '033301A']);
    const kopie = [...allePositionen(ziel)].find((k) => k.nr === '011201A')!;
    expect(kopie.pos.stichwort).toBe('Bewachung ständig');
    expect(kopie.pos.herkunftskennzeichen).toBe('Z');
    expect(kopie.pos.id).not.toBe(posId(lv, '011202A'));
  });
});

describe('Verschieben und Löschen', () => {
  it('verschiebt in eine andere ULG und entfernt leere Grundtexte', () => {
    const lv = importOnlv(fixture);
    const ziel = lv.leistungsgruppen[1]!.ulgs[0]!;
    verschieben(lv, [posId(lv, '011240')], ziel.id);
    expect(nrs(lv)).toEqual(['011202A', '011202B', '033301A', '033302']);
    expect(loeschen(lv, [posId(lv, '011202A'), posId(lv, '011202B')])).toBe(2);
    expect(lv.leistungsgruppen[0]!.ulgs[0]!.grundtexte).toHaveLength(0);
  });
});

describe('Umnummerieren', () => {
  it('nummeriert nur frei formulierte Grundtexte und Folgepositionen neu', () => {
    const lv = importOnlv(fixture);
    const lg = lv.leistungsgruppen[0]!;
    const ulg = lg.ulgs[0]!;
    // 011202 ist gemischt (A ohne Z) → Standard, behält Nummer; 011240 ist frei → wird 01
    const z = umnummerieren(lg, ulg);
    expect(z).toEqual({ '011240': '011201' });
    expect(nrs(lv).slice(0, 3)).toEqual(['011201', '011202A', '011202B']);
  });

  it('vergibt Folgetext-Buchstaben lückenlos', () => {
    const lv = importOnlv(fixture);
    const lg = addLeistungsgruppe(lv, 'Neu', '90');
    const ulg = addUnterleistungsgruppe(lg, 'Neu');
    const ablage = kopieren(lv, [posId(lv, '011202A'), posId(lv, '011202B')]);
    einfuegen(ulg, ablage);
    einfuegen(ulg, ablage);
    ulg.grundtexte[0]!.positionen[0]!.ftnr = 'C';
    ulg.grundtexte[0]!.nr = '07';
    expect(umnummerieren(lg, ulg)).toEqual({ '900107C': '900101A', '900107B': '900101B' });
    expect(nrs(lv).filter((n) => n.startsWith('90'))).toEqual(['900101A', '900101B', '900102A', '900102B']);
  });
});

describe('Gruppen bearbeiten', () => {
  it('ändert Nummer und Überschrift, verhindert doppelte Nummern', () => {
    const lv = importOnlv(fixture);
    const [lg01, lg03] = lv.leistungsgruppen;
    expect(() => gruppeAendern(lv, lg01!.id, { nr: '03' })).toThrow(/gibt es bereits/);
    expect(() => gruppeAendern(lv, lg01!.id, { nr: '3' })).toThrow(/zweistellig/);
    gruppeAendern(lv, lg03!.id, { nr: '00', ueberschrift: 'Vorweg' });
    expect(lv.leistungsgruppen.map((l) => `${l.nr} ${l.ueberschrift}`)).toEqual(['00 Vorweg', '01 Baustellengemeinkosten']);
    expect(gruppeLoeschen(lv, lv.leistungsgruppen[1]!.ulgs[0]!.id)).toBe(true);
    expect(lv.leistungsgruppen[1]!.ulgs).toHaveLength(0);
  });
});

function ohneMetadaten(xml: string): unknown {
  const { root } = parseXml(xml);
  return { ...root, children: root.children.filter((c) => typeof c === 'string' || (c as XmlElement).name !== 'metadaten') };
}

describe('ONLB-Export', () => {
  it('gibt ein importiertes Leistungsbuch verlustfrei wieder aus', () => {
    const lb = importFile('t.onlb', onlb);
    const out = exportOnlb(lb, { version: '2015' });
    expect(ohneMetadaten(out)).toEqual(ohneMetadaten(onlb));
  });

  it('erstellt aus einem LV ein eigenes Leistungsbuch ohne Mengen', () => {
    const lv = importOnlv(fixture);
    const lb = alsLeistungsbuch(lv, { kennung: 'SKB', bezeichnung: 'Eigene Texte' });
    expect(lb.art).toBe('leistungsbuch');
    const xml = exportOnlb(lb);
    expect(xml).toContain('<lbkennung>SKB</lbkennung>');
    expect(xml).not.toMatch(/lvmenge|pzzv|nichtangeboten|leistungsteil/);
    const zurueck = importFile('eigen.onlb', xml);
    expect([...allePositionen(zurueck)].map((k) => k.nr)).toEqual(nrs(lv));
    expect(zurueck.kenndaten.lvCode).toBe('LB-SKB');
    // Original-LV unverändert
    expect([...allePositionen(lv)][0]!.pos.menge).toBe('10.00');
    expect(exportOnlv(lv)).toContain('lvmenge');
  });
});

describe('Z-Positionen und Standard-Leistungsbuch', () => {
  it('vergibt keine Nummern, die im Leistungsbuch belegt sind', async () => {
    const { addFolgeposition, addPosition, einfuegen, kopieren, lbNummernVon, umnummerieren, zNummernKonflikte } = await import('../src/index.js');
    const lv = { leistungsgruppen: [{ id: 'lg', nr: '10', ulgs: [{ id: 'u', nr: '01', grundtexte: [] as never[] }] }] } as never as import('../src/index.js').Leistungsverzeichnis;
    const ulg = lv.leistungsgruppen[0]!.ulgs[0]!;
    const lbNr = new Set(['100101', '100101A', '100101B', '100102', '100102A', '100103']);
    // Standardposition aus dem LB
    ulg.grundtexte.push({ id: 'g1', nr: '01', positionen: [{ id: 'p1', typ: 'folgeposition', ftnr: 'A', stichwort: 'Putz' }] } as never);
    // Kopie: 02 und 03 sind im LB vergeben → 04
    const neu = einfuegen(ulg, kopieren(lv, ['p1']), { lgNr: '10', lbNummern: lbNr });
    const kopie = ulg.grundtexte.find((g) => g.positionen.some((p) => p.id === neu[0]))!;
    expect(kopie.nr).toBe('04');
    expect(kopie.positionen[0]!.herkunftskennzeichen).toBe('Z');
    // neue Position nach der höchsten Nummer
    expect(addPosition(ulg, {}, { lgNr: '10', nummern: lbNr }).gt.nr).toBe('05');
    // Z-Folgeposition im Standard-Grundtext: A und B sind im LB vergeben → C
    expect(addFolgeposition(ulg.grundtexte[0]!, {}, { praefix: '100101', nummern: lbNr }).ftnr).toBe('C');
    // Konflikt erkennen und per Umnummerieren lösen
    ulg.grundtexte.push({ id: 'gz', nr: '03', grundtext: { langtext: [], herkunftskennzeichen: 'Z' }, positionen: [{ id: 'pz', typ: 'folgeposition', ftnr: 'A', herkunftskennzeichen: 'Z', stichwort: 'Z' }] } as never);
    expect(zNummernKonflikte(lv, lbNr)).toEqual(['100103A']);
    umnummerieren(lv.leistungsgruppen[0]!, ulg, lbNr);
    expect(zNummernKonflikte(lv, lbNr)).toEqual([]);
    expect(ulg.grundtexte.map((g) => g.nr).every((nr) => nr === '01' || !lbNr.has(`1001${nr}`))).toBe(true);
    expect(lbNummernVon(lv)).toContain('100101A');
  });
});
