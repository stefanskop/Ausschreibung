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
