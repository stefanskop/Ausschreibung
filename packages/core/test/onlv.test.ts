import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen,
  bieterluecken,
  exportOnlv,
  importOnlv,
  statistik,
  toPlainText,
  zusammenstellung,
  addLeistungsgruppe,
  addUnterleistungsgruppe,
  addPosition,
  createLv,
  detectFormat,
  importFile,
} from '../src/index.js';
import { parseXml, type XmlElement } from '../src/xml/tree.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

/** Vergleichbare Form: ohne metadaten (wird beim Export neu geschrieben). */
function canonical(xml: string): unknown {
  const { root } = parseXml(xml);
  return { ...root, children: root.children.filter((c) => typeof c === 'string' || (c as XmlElement).name !== 'metadaten') };
}

describe('ONLV-Import', () => {
  const lv = importOnlv(fixture);

  it('liest Kenndaten', () => {
    expect(lv.kenndaten.lvCode).toBe('01');
    expect(lv.kenndaten.vorhaben).toBe('Musterprojekt Wohnhausanlage');
    expect(lv.kenndaten.waehrung).toBe('EUR');
    expect(lv.preiserstellungsverfahren).toBe('Preisangebotsverfahren');
    expect(lv.quelle?.programmsystem).toBe('Testgenerator');
  });

  it('liest die Gliederung LG / ULG / Grundtext / Position', () => {
    expect(statistik(lv)).toEqual({ leistungsgruppen: 2, ulgs: 2, grundtexte: 3, positionen: 4, mitMenge: 3, eventual: 1 });
    const nrs = [...allePositionen(lv)].map((k) => k.nr + (k.pos.mfv ?? ''));
    expect(nrs).toEqual(['011202A', '011202B', '011240', '033301A1']);
  });

  it('liest Positionsdaten', () => {
    const [a, b, ungeteilt, pfahl] = [...allePositionen(lv)].map((k) => k.pos);
    expect(a).toMatchObject({ stichwort: 'Bewachung ständig', einheit: 'Wo', menge: '10.00', positionsart: 'eventualposition', vorbemerkungskennzeichen: 'V' });
    expect(b).toMatchObject({ herkunftskennzeichen: 'Z', positionsart: 'normalposition', menge: '3.50' });
    expect(ungeteilt).toMatchObject({ typ: 'ungeteilteposition', stichwort: 'Änderungswünsche Nutzer & Mieter' });
    expect(ungeteilt!.einheit).toBeUndefined();
    expect(pfahl).toMatchObject({ stichwortKurz: 'Pfahl 0-15m Last', stichwortLuecke: '700KN', menge: '120.125', mfv: '1' });
    expect(pfahl!.extra?.map((e) => e.name)).toEqual(['zukuenftigeselement']);
  });

  it('erhält Langtext-Formatierung und Lücken', () => {
    const lg = lv.leistungsgruppen[0]!;
    expect(toPlainText(lg.vorbemerkung)).toBe('Vorbemerkung: Gilt für alle Positionen.\nZweite Zeile.\n- Punkt eins\n- Punkt zwei mit 3 m2');
    const [a, b] = [...allePositionen(lv)].map((k) => k.pos);
    expect(toPlainText(a!.langtext)).toBe('Anzahl Personen: 2\nName Wachdienst: ..........');
    expect(bieterluecken(a!.langtext)).toEqual([{ optional: false, wert: '' }]);
    expect(bieterluecken(b!.langtext)).toEqual([{ optional: true, wert: '' }]);
  });
});

describe('ONLV-Export', () => {
  it('Round-Trip ist verlustfrei', () => {
    const out = exportOnlv(importOnlv(fixture), { version: '2015' });
    // Einzige Änderung: die LV-Menge hat laut Schema höchstens 2 Nachkommastellen
    expect(canonical(out)).toEqual(canonical(fixture.replace('<on:lvmenge>120.125</on:lvmenge>', '<on:lvmenge>120.13</on:lvmenge>')));
  });

  it('schreibt eigene Metadaten, BOM und Namespace', () => {
    const out = exportOnlv(importOnlv(fixture), { erstelltAm: new Date(2024, 0, 1, 12, 0, 0), version: '2015' });
    expect(out.charCodeAt(0)).toBe(0xfeff);
    expect(out).toContain('<on:erstelltam>2024-01-01T12:00:00</on:erstelltam>');
    expect(out).toContain('xmlns:on="http://www.oenorm.at/schema/A2063/2015-07-15"');
    expect(out).toContain('<on:p>Anzahl Personen: <on:al> 2 </on:al></on:p>');
    expect(out).toContain('Nutzer &amp; Mieter');
    // Standard ist die aktuelle Ausgabe 2021
    expect(exportOnlv(importOnlv(fixture))).toContain('xmlns:on="http://www.oenorm.at/schema/A2063/2021-03-01"');
  });

  it('übernimmt Änderungen', () => {
    const lv = importOnlv(fixture);
    const pos = [...allePositionen(lv)][1]!.pos;
    pos.menge = '7.25';
    pos.stichwort = 'Geändert';
    const again = importOnlv(exportOnlv(lv));
    expect([...allePositionen(again)][1]!.pos).toMatchObject({ menge: '7.25', stichwort: 'Geändert' });
  });

  it('exportiert ein neu angelegtes LV, das wieder importierbar ist', () => {
    const lv = createLv({ lvCode: '02', vorhaben: 'Neubau', lvBezeichnung: 'Zimmermeister' });
    const lg = addLeistungsgruppe(lv, 'Holzbau', '36');
    const ulg = addUnterleistungsgruppe(lg, 'Dachstuhl');
    addPosition(ulg, { stichwort: 'Sparren', einheit: 'm', menge: '250.00' });
    const back = importOnlv(exportOnlv(lv));
    expect([...allePositionen(back)].map((k) => k.nr)).toEqual(['360101A']);
    expect(back.kenndaten.vorhaben).toBe('Neubau');
  });
});

describe('Berechnung', () => {
  it('summiert ohne Eventualpositionen und rechnet centgenau', () => {
    const lv = importOnlv(fixture);
    const pos = [...allePositionen(lv)].map((k) => k.pos);
    pos[0]!.einheitspreis = '1000'; // Eventualposition – zählt nicht
    pos[1]!.einheitspreis = '12.34'; // 3.5 × 12.34 = 43.19
    pos[3]!.einheitspreis = '0.07'; // 120.125 × 0.07 = 8.40875 → 8.41
    const z = zusammenstellung(lv, { nachlassProzent: '3' });
    expect(z.leistungsgruppen.map((l) => l.summe)).toEqual(['43.19', '8.41']);
    expect(z.leistungssumme).toBe('51.60');
    expect(z.nachlassBetrag).toBe('-1.55');
    expect(z.gesamtpreisNetto).toBe('50.05');
    expect(z.ust).toBe('10.01');
    expect(z.angebotspreisBrutto).toBe('60.06');
  });
});

describe('Formaterkennung', () => {
  it('erkennt Formate', () => {
    expect(detectFormat('x.onlv', fixture)).toBe('ONLV');
    expect(detectFormat('lb.onlb', '')).toBe('ONLB');
    expect(detectFormat('lv.x83', '<?xml?><GAEB xmlns="x">')).toBe('GAEB-XML');
    expect(detectFormat('lv.d83', '')).toBe('GAEB-90');
    expect(() => importFile('lv.d83', '')).toThrow(/Keine GAEB-90-Datei/);
    expect(() => importFile('lv.xls', '')).toThrow(/noch nicht unterstützt/);
  });
});

// Optional: echte Projektdateien (nicht im Repository) unter testdata/private/
const privateDir = join(__dirname, '../../../testdata/private');
const privateFiles = existsSync(privateDir) ? readdirSync(privateDir).filter((f) => /\.onlv$/i.test(f)) : [];
describe.runIf(privateFiles.length > 0)('Echte ONLV-Dateien (testdata/private)', () => {
  for (const f of privateFiles) {
    it(`Round-Trip ${f}`, () => {
      const src = readFileSync(join(privateDir, f), 'utf8');
      expect(canonical(exportOnlv(importOnlv(src)))).toEqual(canonical(src));
    });
  }
});
