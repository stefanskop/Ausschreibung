import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blaetterAuswaehlen, importOnlv, neueBlattZeile, neuesAufmassblatt, summenblatt } from '../src/index.js';
import { leereAbrechnung } from '../src/index.js';

describe('Summenblatt: Auswahlkriterien', () => {
  it('grenzt nach Bauteil, Firma, Blattnummer, Abgrenzung und Positionsbereich ein', () => {
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    const a = neuesAufmassblatt(lv, { bauteil: 'EG', firma: '01' }); a.zeilen.push(neueBlattZeile('011202B', '2'), neueBlattZeile('033301A1', '5'));
    const b = neuesAufmassblatt(lv, { bauteil: 'OG', firma: '02' }); b.zeilen.push(neueBlattZeile('011202B', '3'));
    const c = neuesAufmassblatt(lv, { bauteil: 'OG', abgrenzung: true }); c.zeilen.push(neueBlattZeile('011202B', '7'));
    expect(blaetterAuswaehlen(lv, { bereiche: { bauteil: { von: 'OG' } } }).map((x) => x.nr)).toEqual(['0002']);
    expect(blaetterAuswaehlen(lv, { bereiche: { firma: { bis: '01' } } }).map((x) => x.nr)).toEqual(['0001']);
    expect(blaetterAuswaehlen(lv, { umfang: 'nur-abgrenzung' }).map((x) => x.nr)).toEqual(['0003']);
    expect(blaetterAuswaehlen(lv, { umfang: 'alle', bereiche: { blatt: { von: '0002', bis: '0003' } } }).map((x) => x.nr)).toEqual(['0002', '0003']);
    const s = summenblatt(lv, { posVon: '0112', posBis: '0112' });
    expect(s.zeilen.map((z) => [z.key, z.geprueft])).toEqual([['011202B', '5.000']]);
  });

  it('zählt Blätter ohne Abrechnungszeitraum zur jüngsten Rechnung', () => {
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    lv.abrechnung = { ...leereAbrechnung(), rechnungen: [{ id: 'r1', nr: 1, art: 'teil', status: 'entwurf', mengen: {} }, { id: 'r2', nr: 2, art: 'teil', status: 'entwurf', mengen: {} }] };
    neuesAufmassblatt(lv, { rechnungNr: 1 }).zeilen.push(neueBlattZeile('011202B', '2'));
    neuesAufmassblatt(lv, {}).zeilen.push(neueBlattZeile('011202B', '3'));
    expect(blaetterAuswaehlen(lv, { bisRechnung: 1 }).map((b) => b.nr)).toEqual(['0001']);
    expect(blaetterAuswaehlen(lv, { bisRechnung: 2 }).map((b) => b.nr)).toEqual(['0001', '0002']);
  });
});
