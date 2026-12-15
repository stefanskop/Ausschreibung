import { describe, expect, it } from 'vitest';
import { maszText, zeichenFlaeche, zeichnungSvg, type Zeichnung } from '../src/index.js';

describe('Skizzen zeichnen', () => {
  const z: Zeichnung = { breite: 400, hoehe: 300, massstab: 2, objekte: [
    { id: 'r', typ: 'rechteck', punkte: [[0, 0], [200, 100]] },
    { id: 'm', typ: 'masz', punkte: [[0, 0], [300, 400]] },
    { id: 'p', typ: 'polylinie', punkte: [[0, 0], [100, 0], [100, 100], [0, 100]] },
    { id: 't', typ: 'text', punkte: [[10, 20]], text: 'Achse <A>' },
  ] };
  it('rechnet Längen und Flächen im Maßstab', () => {
    expect(maszText(z, z.objekte[1]!)).toBe('10,00');
    expect(zeichenFlaeche(z, z.objekte[0]!)).toEqual({ flaeche: 8, umfang: 12 });
    expect(zeichenFlaeche(z, z.objekte[2]!)).toEqual({ flaeche: 4, umfang: 8 });
  });
  it('erzeugt ein gültiges SVG mit maskiertem Text', () => {
    const svg = zeichnungSvg(z);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="400" height="300"/);
    expect(svg).toContain('<rect x="0" y="0" width="200" height="100"');
    expect(svg).toContain('Achse &lt;A&gt;');
    expect(svg).toContain('>10,00</text>');
  });
});

describe('mobile Aufmaßerfassung', () => {
  it('wendet gesammelte Operationen idempotent auf den Serverstand an', async () => {
    const { aufmassOperationenAnwenden, neuesAufmassblatt, createLv } = await import('../src/index.js');
    const lv = createLv();
    neuesAufmassblatt(lv, { bezeichnung: 'vorhanden' }); // Blatt 0001 entstand inzwischen am Server
    const ops = [
      { typ: 'blatt' as const, blatt: { id: 'm1', bezeichnung: 'Fundamente', bauteil: 'EG' } },
      { typ: 'zeile' as const, blattId: 'm1', zeile: { id: 'z1', position: '011202B', formel: '3' } },
      { typ: 'zeile' as const, blattId: 'm1', zeile: { id: 'z2', position: '011202B', formel: '2*2' } },
      { typ: 'zeile-loeschen' as const, blattId: 'm1', zeileId: 'z1' },
      { typ: 'zeile' as const, blattId: 'weg', zeile: { id: 'z3', position: '011202B', formel: '1' } },
    ];
    expect(aufmassOperationenAnwenden(lv, ops)).toEqual({ angewendet: 4, uebersprungen: ['Blatt weg gibt es nicht mehr'] });
    aufmassOperationenAnwenden(lv, ops.slice(0, 3)); // erneut senden: keine Doppelung (z1 kommt wieder, war gelöscht)
    const b = lv.abrechnung!.aufmassblaetter!.find((x) => x.id === 'm1')!;
    expect(b.nr).toBe('0002');
    expect(b.zeilen.map((z) => z.id)).toEqual(['z2', 'z1']);
    expect(lv.abrechnung!.aufmassblaetter).toHaveLength(2);
  });
});
