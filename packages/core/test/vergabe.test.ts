import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen,
  angebotAusLv,
  angebotAusTabelle,
  auftragsLv,
  exportOnlv,
  importOnlv,
  preisspiegel,
  pruefen,
  type Leistungsverzeichnis,
} from '../src/index.js';
import { exportXlsx } from '../src/export/xlsx.js';
import { tabelleAusXlsx } from '../src/angebot-xlsx.js';
import { exportPreisspiegelPdf, exportPreisspiegelXlsx } from '../src/export/preisspiegel.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

/** Bieterdatei: Angebots-LV mit Preisen */
function angebotsLv(eps: Record<string, string>): Leistungsverzeichnis {
  const lv = importOnlv(fixture);
  lv.art = 'angebots-lv';
  for (const k of allePositionen(lv)) if (eps[k.nr]) k.pos.einheitspreis = eps[k.nr];
  return lv;
}

describe('Angebote und Preisspiegel', () => {
  it('schreibt und liest Preise im Angebots-LV (ONLV)', () => {
    const xml = exportOnlv(angebotsLv({ '011202A': '50', '011202B': '100', '033301A': '80.5' }));
    expect(xml).toContain('<on:angebots-lv>');
    expect(xml).toMatch(/<on:lvmenge>3.50<\/on:lvmenge>\s*<on:preis>\s*<on:gesamt>100.00<\/on:gesamt>\s*<\/on:preis>\s*<on:pospreis>350.00<\/on:pospreis>/);
    expect(xml).not.toMatch(/<on:nichtangeboten[^>]*>\s*<on:preis>/);
    const wieder = importOnlv(xml);
    expect(wieder.art).toBe('angebots-lv');
    const b = [...allePositionen(wieder)].find((k) => k.nr === '011202B')!.pos;
    expect(b).toMatchObject({ einheitspreis: '100.00', pospreis: '350.00' });
  });

  it('liest ein Angebot ein und prüft Mengen, Rechnung und Vollständigkeit', () => {
    const lv = importOnlv(fixture);
    const datei = importOnlv(exportOnlv(angebotsLv({ '011202A': '50', '011202B': '100' })));
    // Bieter hat sich verrechnet und eine Menge geändert
    const b = [...allePositionen(datei)].find((k) => k.nr === '011202B')!.pos;
    b.pospreis = '360.00';
    b.menge = '4.00';
    const { angebot, bericht } = angebotAusLv(lv, datei, 'b1', 'bieter.onlv');
    expect(angebot.preise['011202B']!.ep).toBe('100.00');
    // In der Bieterdatei ohne Preis und als „nicht angeboten“ gekennzeichnet
    expect(bericht.nichtAngeboten).toEqual(['033301A1']);
    expect(bericht.ohnePreis).toEqual([]);
    expect(bericht.mengenAbweichungen).toEqual([{ pos: '011202B', lv: '3.50', bieter: '4.00' }]);
    expect(bericht.rechenfehler).toEqual([{ pos: '011202B', bieter: '360.00', richtig: '350.00' }]);
  });

  it('bildet Preisspiegel mit Rang, Nachlass und Spekulationsprüfung', () => {
    const lv = importOnlv(fixture);
    const a = angebotAusTabelle(lv, [{ nr: '011202A', ep: '50' }, { nr: '011202B', ep: '100' }, { nr: '033301A1', ep: '80' }], 'a').angebot;
    const b = angebotAusTabelle(lv, [{ nr: '011202A', ep: '10' }, { nr: '011202B', ep: '90' }, { nr: '033301A1', ep: '85' }], 'b').angebot;
    const c = angebotAusTabelle(lv, [{ nr: '011202A', ep: '55' }, { nr: '011202B', ep: '200' }, { nr: '033301A1', ep: '0' }], 'c').angebot;
    b.nachlassProzent = '3';
    lv.vergabe = {
      bieter: [{ id: 'a', name: 'Alpha Bau' }, { id: 'b', name: 'Beta Bau' }, { id: 'c', name: 'Gamma Bau' }],
      angebote: [a, b, c],
    };
    const ps = preisspiegel(lv);
    // Eventualposition 011202A zählt nicht: a = 350 + 120,125×80 = 9960; b = 315 + 10210.63 = 10525.63 – 3 %
    expect(ps.bieter.map((x) => x.summe)).toEqual(['9960.00', '10525.63', '700.00']);
    expect(ps.bieter[1]).toMatchObject({ nachlass: '-315.77', netto: '10209.86' });
    expect(ps.bieter.map((x) => x.rang)).toEqual([2, 3, 1]);
    // Gamma: EP 0 und +100 % → auffällig
    const zB = ps.zeilen.find((z) => z.schluessel === '011202B')!;
    expect(zB.median).toBe('100.00');
    expect(zB.zellen[2]).toMatchObject({ auffaellig: 'hoch', abweichung: '100.0' });
    expect(zB.zellen[1]!.billigst).toBe(true);
    const z3 = ps.zeilen.find((z) => z.schluessel === '033301A1')!;
    expect(z3.zellen[2]!.auffaellig).toBe('null');
    expect(ps.bieter[2]!.auffaellig).toBe(2);
    // Ausscheiden ändert den Rang
    c.ausgeschieden = true;
    expect(preisspiegel(lv).bieter.map((x) => x.rang)).toEqual([1, 2, undefined]);
  });

  it('liest ausgefüllte Excel-Angebote (eigener XLSX-Export)', async () => {
    const lv = importOnlv(fixture);
    const bieter = angebotsLv({ '011202B': '123.45', '033301A': '9.99' });
    const zeilen = await tabelleAusXlsx(new Uint8Array(await exportXlsx(bieter)));
    expect(zeilen.find((z) => z.nr === '011202B')).toMatchObject({ ep: '123.45', menge: '3.5' });
    const { angebot, bericht } = angebotAusTabelle(lv, zeilen, 'x');
    expect(angebot.preise['033301A1']!.ep).toBe('9.99');
    expect(bericht.ohnePreis).toEqual(['011202A']);
    expect(bericht.mengenAbweichungen).toEqual([]);
    expect(bericht.unbekannt).toEqual([]);
  });

  it('erstellt Auftrags-LV und Ausdrucke', async () => {
    const lv = importOnlv(fixture);
    const a = angebotAusTabelle(lv, [{ nr: '011202B', ep: '100' }, { nr: '033301A1', ep: '80' }], 'a').angebot;
    a.nachlassProzent = '2';
    lv.vergabe = { bieter: [{ id: 'a', name: 'Alpha Bau GmbH', ort: 'Wels', plz: '4600' }], angebote: [a] };
    const auftrag = auftragsLv(lv, 'a');
    expect(auftrag.id).not.toBe(lv.id);
    expect(auftrag.art).toBe('angebots-lv');
    expect(auftrag.vergabe).toBeUndefined();
    expect(auftrag.nachlassProzent).toBe('2');
    expect([...allePositionen(auftrag)].find((k) => k.nr === '011202B')!.pos.einheitspreis).toBe('100');
    const xml = exportOnlv(auftrag);
    expect(xml).toMatch(/<on:bieter_auftragnehmer>\s*<on:firma>\s*<on:name>Alpha Bau GmbH/);
    expect(pruefen(lv, a).ohnePreis).toEqual(['011202A']);
    expect((await exportPreisspiegelXlsx(lv)).length).toBeGreaterThan(5000);
    expect((await exportPreisspiegelPdf(lv)).subarray(0, 4).toString()).toBe('%PDF');
  });
});

// Optional: echte Angebots-ONLV unter testdata/private/ (nicht im Repository)
import { existsSync, readdirSync } from 'node:fs';
const privat = join(__dirname, '../../../testdata/private');
const angebotsDateien = existsSync(privat) ? readdirSync(privat).filter((f) => /^angebot.*\.onlv$/i.test(f)) : [];
describe.runIf(angebotsDateien.length > 0)('Echte Angebote (testdata/private)', () => {
  for (const f of angebotsDateien) {
    it(`${f}: Summe nach Nachlass stimmt mit der Bieterdatei überein`, () => {
      const src = readFileSync(join(privat, f), 'utf8');
      const datei = importOnlv(src);
      expect(datei.art).toBe('angebots-lv');
      const lv = importOnlv(src);
      lv.art = 'ausschreibungs-lv';
      const { bericht } = angebotAusLv(lv, datei, 'b');
      expect(bericht.anzahlPreise).toBeGreaterThan(50);
      expect(bericht.rechenfehler).toEqual([]);
      expect(bericht.summeBieter).toBeDefined();
      expect(bericht.summeGeprueft).toBe(bericht.summeBieter);
    });
  }
});
