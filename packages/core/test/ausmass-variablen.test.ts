import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, ausmassAuswerten, ausmassSumme, berechne, importOnlv, lvUmgebung, mengenAktualisieren,
  neueAusmassZeile, newAusmassVariable, rechnungAnlegen, rechnungsMenge, variablenWerte, type AusmassZeile,
} from '../src/index.js';
import { exportAusmassPdf } from '../src/export/ausmass.js';

const zeile = (formel: string, extra: Partial<AusmassZeile> = {}): AusmassZeile => ({ ...neueAusmassZeile(formel), ...extra });

describe('Ausmaß mit Variablen', () => {
  it('rechnet Zeilenvariablen in beliebiger Reihenfolge, Hilfsansätze zählen nicht', () => {
    const z = [
      zeile('L*H', { text: 'Wand' }),
      zeile('12,40', { variable: 'L', hilfe: true }),
      zeile('2,75', { variable: 'H', hilfe: true }),
      zeile('-1,01*2,10', { text: 'Tür' }),
    ];
    const a = ausmassAuswerten(z);
    expect(a.zeilen[z[0]!.id]).toEqual({ wert: '34.100' });
    expect(a.zeilen[z[1]!.id]).toEqual({ wert: '12.400' });
    expect(a.summe).toBe('31.979');
    expect(a.fehlerhaft).toBe(false);
  });

  it('erkennt Zirkelbezüge, doppelte und unbekannte Variablen', () => {
    const z = [zeile('B+1', { variable: 'A' }), zeile('A*2', { variable: 'B' }), zeile('C'), zeile('1', { variable: 'D' }), zeile('2', { variable: 'd' })];
    const a = ausmassAuswerten(z);
    expect(a.zeilen[z[0]!.id]!.fehler).toContain('Zirkelbezug');
    expect(a.zeilen[z[2]!.id]!.fehler).toContain('Unbekannte Variable');
    expect(a.zeilen[z[3]!.id]!.fehler).toContain('mehrfach');
    expect(a.fehlerhaft).toBe(true);
    expect(ausmassAuswerten([zeile('1', { variable: 'wurzel' })]).fehlerhaft).toBe(true);
  });

  it('bleibt mit einfachen Ansätzen kompatibel', () => {
    expect(berechne('4 x 2,5')).toBe('10.000');
    expect(berechne('4×(2+1)')).toBe('12.000');
    expect(() => berechne('[011202A]')).toThrow('nicht möglich');
    expect(ausmassSumme([zeile('Lx2', { variable: 'Lx' }), zeile('3')])).toBe('3.000');
  });
});

describe('Mengenverweise im LV', () => {
  const lv = () => importOnlv(readFileSync(new URL('./fixtures/beispiel.onlv', import.meta.url), 'utf8'));

  it('verweist auf Mengen anderer Positionen und LV-Variablen und aktualisiert verkettete Mengen', () => {
    const x = lv();
    const pos = [...allePositionen(x)].filter((k) => k.pos.einheit !== undefined);
    const [a, b, c] = pos;
    const key = (k: typeof a) => k!.nr + (k!.pos.mfv ?? '');
    x.ausmassVariablen = [newAusmassVariable('RH', '2,80', 'Raumhöhe'), newAusmassVariable('Fl', '10*12')];
    a!.pos.mengenermittlung = [neueAusmassZeile('Fl')];
    b!.pos.mengenermittlung = [neueAusmassZeile(`[${key(a)}]*RH`)];
    c!.pos.mengenermittlung = [neueAusmassZeile(`[${key(b)}] + 1`)];
    expect(mengenAktualisieren(x)).toEqual([key(a), key(b), key(c)]);
    expect(a!.pos.menge).toBe('120.000');
    expect(b!.pos.menge).toBe('336.000');
    expect(c!.pos.menge).toBe('337.000');
    // Variable ändern → verkettete Mengen ändern sich mit
    x.ausmassVariablen[1]!.formel = '10*10';
    mengenAktualisieren(x);
    expect(c!.pos.menge).toBe('281.000');
    expect(variablenWerte(lvUmgebung(x))[x.ausmassVariablen[0]!.id]).toEqual({ wert: '2.800' });
    // Zirkelbezug über Positionen
    a!.pos.mengenermittlung = [neueAusmassZeile(`[${key(c)}]`)];
    const r = ausmassAuswerten(a!.pos.mengenermittlung, lvUmgebung(x));
    expect(r.fehlerhaft).toBe(true);
    expect(Object.values(ausmassAuswerten([neueAusmassZeile('[99.99.99Z]')], lvUmgebung(x)).zeilen)[0]!.fehler).toContain('gibt es');
  });

  it('nutzt Verweise im Ausmaß einer Rechnung und im Ausmaß-PDF', async () => {
    const x = lv();
    x.art = 'angebots-lv';
    x.ausmassVariablen = [newAusmassVariable('k', '0,5')];
    const [a, b] = [...allePositionen(x)].filter((k) => k.pos.einheit !== undefined);
    const ka = a!.nr + (a!.pos.mfv ?? ''), kb = b!.nr + (b!.pos.mfv ?? '');
    x.abrechnung = { rechnungen: [], regie: [], nachtraege: [] };
    const r = rechnungAnlegen(x);
    r.mengen[ka] = { ausmass: [neueAusmassZeile('40')] };
    r.mengen[kb] = { ausmass: [neueAusmassZeile(`[${ka}]*k`)] };
    expect(rechnungsMenge(r, kb, x)).toBe('20.000');
    const pdf = await exportAusmassPdf(x, r.nr);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});
