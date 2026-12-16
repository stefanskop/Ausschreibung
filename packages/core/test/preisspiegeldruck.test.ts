import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importOnlv, newId } from '../src/index.js';
import { abzueglich, exportPreisspiegelPdf } from '../src/export/preisspiegel.js';

describe('Preisspiegel drucken: Optionen', () => {
  it('erzeugt PDF mit Bieterauswahl, Hochformat, Positionsauswahl und Zusatzspalten', async () => {
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    const keys: string[] = [];
    for (const lg of lv.leistungsgruppen) for (const u of lg.ulgs) for (const g of u.grundtexte) for (const p of g.positionen) if (p.einheit) keys.push(lg.nr + u.nr + g.nr + (p.ftnr ?? '') + (p.mfv ?? ''));
    const bieter = Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, name: `Bieter ${i + 1}` }));
    lv.vergabe = { bieter, angebote: bieter.map((b, i) => ({ id: newId('a'), bieterId: b.id, preise: Object.fromEntries(keys.map((k) => [k, { ep: String(10 + i), anmerkung: i === 0 ? 'Rückfrage' : undefined }])) })) } as never;
    const pdf = await exportPreisspiegelPdf(lv, { variante: 'hoch4', von: '03', mitMittelwert: true, mitBilligst: true, mitEigenemPreis: true, mitAnmerkungen: true, mitBieterdaten: true, bieter: ['b0', 'b1', 'b2', 'b3', 'b4'] });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeGreaterThan(3000);
  });

  it('ersetzt fehlende Preise, rechnet Nachlässe ein und vergleicht mit gewähltem Bieter', async () => {
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    const keys: string[] = [];
    for (const lg of lv.leistungsgruppen) for (const u of lg.ulgs) for (const g of u.grundtexte) for (const p of g.positionen) if (p.einheit) keys.push(lg.nr + u.nr + g.nr + (p.ftnr ?? '') + (p.mfv ?? ''));
    const bieter = Array.from({ length: 3 }, (_, i) => ({ id: `b${i}`, name: `Bieter ${i + 1}` }));
    lv.vergabe = { bieter, angebote: bieter.map((b, i) => ({ id: newId('a'), bieterId: b.id, nachlassProzent: i === 1 ? '3' : undefined, preise: Object.fromEntries(keys.filter((_, j) => i !== 2 || j > 0).map((k) => [k, { ep: String(10 + i) }])) })) } as never;
    for (const fehlend of ['mittel', 'billigst', 'hoechst'] as const) {
      const pdf = await exportPreisspiegelPdf(lv, { fehlendePreise: fehlend, nachlaesseEinrechnen: true, vergleichsbieter: 'b1', mitEigenenKosten: true, ausfuehrung: 'x|1' });
      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    }
  });

  it('zieht Prozentsätze kaufmännisch gerundet ab', () => {
    expect(abzueglich('100.00', '3')).toBe('97.00');
    expect(abzueglich('10.05', '2.5')).toBe('9.80');
    expect(abzueglich('-10.00', '10')).toBe('-9.00');
  });
});
