import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blaetterJePosition, blattUmnummerieren, importOnlv, neuesAufmassblatt } from '../src/index.js';

describe('Aufmaßblattverzeichnis', () => {
  it('legt je Position ein Blatt an und nummeriert eindeutig um', () => {
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    expect(blaetterJePosition(lv, { bauteil: 'EG' })).toBe(3);
    const l = lv.abrechnung!.aufmassblaetter!;
    expect(l.map((b) => [b.nr, b.bezeichnung, b.bauteil])).toEqual([
      ['0001', '011202A Bewachung ständig', 'EG'], ['0002', '011202B Lastplattenversuch statisch', 'EG'], ['0003', '033301A1 Pfahl 0-15m Last 700KN', 'EG'],
    ]);
    expect(() => blattUmnummerieren(lv, l[0]!.id, '0002')).toThrow(/bereits vergeben/);
    blattUmnummerieren(lv, l[0]!.id, '0010');
    expect(lv.abrechnung!.aufmassblaetter!.map((b) => b.nr)).toEqual(['0002', '0003', '0010']);
    expect(neuesAufmassblatt(lv).nr).toBe('0011');
  });
});

describe('Abrechnungsmengen übernehmen', () => {
  it('setzt LV-Mengen und auf Wunsch die Mengenberechnung aus den Blättern', async () => {
    const { abrechnungsmengenUebernehmen, neueBlattZeile, allePositionen } = await import('../src/index.js');
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    const b = neuesAufmassblatt(lv);
    b.zeilen.push(neueBlattZeile('011202B', '2*3', 'EG'), { ...neueBlattZeile('011202B', '9'), gestrichen: true }, { ...neueBlattZeile('011202B', '1'), korrektur: '1,5' });
    expect(abrechnungsmengenUebernehmen(structuredClone(lv))).toEqual({ geaendert: 1, ohneAufmass: 2 });
    abrechnungsmengenUebernehmen(lv, { mengenberechnung: true });
    const p = [...allePositionen(lv)].find((k) => k.nr === '011202B')!.pos;
    expect(p.menge).toBe('7.500');
    expect(p.mengenermittlung!.map((z) => [z.formel, z.text])).toEqual([['2*3', 'Blatt 0001: EG'], ['1,5', 'Blatt 0001']]);
  });
});
