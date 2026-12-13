import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen,
  angebotAusLv,
  beteiligterLesen,
  decodeGaeb90,
  detectFormat,
  exportGaebXml,
  importFile,
  importGaebXml,
  importOnlv,
  toPlainText,
  zusammenstellung,
} from '../src/index.js';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures', n), 'utf8');

describe('GAEB DA XML Import', () => {
  const lv = importFile('beispiel.x83', fx('beispiel.x83'));

  it('erkennt das Format und liest Kopfdaten', () => {
    expect(detectFormat('a.x83', fx('beispiel.x83'))).toBe('GAEB-XML');
    expect(lv.quelle).toMatchObject({ format: 'GAEB', gaebPhase: '83', gaebVersion: '3.3' });
    expect(lv.art).toBe('ausschreibungs-lv');
    expect(lv.kenndaten).toMatchObject({ lvCode: 'LV 300', lvBezeichnung: 'Rohbauarbeiten', vorhaben: 'Neubau Kindergarten', waehrung: 'EUR', bearbeitungsstand: '2026-10-30' });
    expect(beteiligterLesen(lv.kenndaten.auftraggeber)).toMatchObject({ name: 'Gemeinde Musterort', ort: 'Musterort', plz: '9999', land: 'AUT' });
  });

  it('bildet die Gliederung ab (3 Ebenen → LG + ULG, fehlende Ebene intern)', () => {
    expect(lv.leistungsgruppen.map((l) => [l.nr, l.ueberschrift])).toEqual([['01', 'Erdarbeiten'], ['02', 'Betonarbeiten']]);
    const ulg = lv.leistungsgruppen[0]!.ulgs[0]!;
    expect([ulg.nr, ulg.ueberschrift, ulg.ohneEbene]).toEqual(['10.1', 'Aushub / Baugrube', undefined]);
    expect(toPlainText(ulg.vorbemerkung)).toBe('Bodenklasse laut Gutachten.');
    expect(lv.leistungsgruppen[1]!.ulgs[0]!.ohneEbene).toBe(true);
  });

  it('liest Positionen mit Texten, Positionsarten und Ergänzungen', () => {
    const p = [...allePositionen(lv)];
    expect(p.map((k) => k.nr)).toEqual(['0110.10010', '0110.10020', '0110.10030', '0110.10040', '02000010']);
    const [a, b, c, d, e] = p.map((k) => k.pos);
    expect(a).toMatchObject({ stichwort: 'Baugrube ausheben', menge: '250.000', einheit: 'm3', positionsart: 'normalposition' });
    expect(a!.langtext).toEqual([
      { tag: 'p', children: ['Baugrube ausheben, ', { tag: 'b', children: ['Tiefe bis 2,0 m'] }, '.'] },
      { tag: 'p', children: ['Boden laden und abfahren.'] },
    ]);
    expect(b!.positionsart).toBe('eventualposition');
    expect(b!.langtext).toEqual([{ tag: 'p', children: ['Felsaushub, Fabrikat Meißel: ', { tag: 'bl', children: [] }, ' wie beschrieben.'] }]);
    expect(c).toMatchObject({ positionsart: 'normalposition', zz: '01' });
    expect(d).toMatchObject({ positionsart: 'wahlposition', zz: '01', variantennummer: '1' });
    expect(e).toMatchObject({ einheit: 'psch', menge: '1.000', stichwort: 'BE Beton' });
  });

  it('schreibt das LV wieder als GAEB mit derselben Gliederung', () => {
    const x = exportGaebXml(lv, { phase: '83' });
    expect(x).toContain('<Type>BoQLevel</Type>');
    const zurueck = importGaebXml(x);
    expect([...allePositionen(zurueck)].map((k) => k.nr)).toEqual([...allePositionen(lv)].map((k) => k.nr));
    expect(zurueck.leistungsgruppen[1]!.ulgs[0]!.ohneEbene).toBe(true);
    expect(zurueck.leistungsgruppen[0]!.ulgs[0]!.nr).toBe('10.1');
    expect([...allePositionen(zurueck)][1]!.pos.langtext).toEqual([...allePositionen(lv)][1]!.pos.langtext);
  });

  it('meldet DA XML 2.x und fehlende Leistungsverzeichnisse verständlich', () => {
    expect(() => importGaebXml('<GAEB><Vergabe/></GAEB>')).toThrow(/2\.x/);
    expect(() => importGaebXml('<GAEB><GAEBInfo/></GAEB>')).toThrow(/kein Leistungsverzeichnis/);
  });
});

describe('GAEB DA XML Export aus ÖNORM-LV', () => {
  const onlv = importOnlv(fx('beispiel.onlv'));
  for (const k of allePositionen(onlv)) if (k.pos.einheit) k.pos.einheitspreis = '10';

  it('X83 ohne Preise, X86 mit Preisen und Summen', () => {
    const x83 = exportGaebXml(onlv, { phase: '83' });
    expect(x83).toContain('xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"');
    expect(x83).not.toContain('<UP>');
    expect(x83).toContain('<Provis>WithoutTotal</Provis>');
    const x86 = exportGaebXml(onlv, { phase: '86' });
    expect(x86).toContain('<UP>10.00</UP>');
    expect(x86).toContain(`<Total>${zusammenstellung(onlv).leistungssumme}</Total>`);
    expect(x86).toContain('<CTR>');
  });

  it('X84 enthält nur Preise und Bieterergänzungen und lässt sich als Angebot einlesen', () => {
    const x84 = exportGaebXml(onlv, { phase: '84' });
    expect(x84).not.toContain('<LblTx>');
    expect(x84).not.toContain('Bewachung der Baustelle');
    expect(x84).toContain('Kind="Bidder"');
    const angebot = importGaebXml(x84, 'a.x84');
    expect(angebot.art).toBe('angebots-lv');
    const { bericht } = angebotAusLv(onlv, angebot, 'b');
    expect(bericht.rechenfehler).toEqual([]);
    expect(bericht.anzahlPreise).toBe([...allePositionen(onlv)].filter((k) => k.pos.einheit).length);
  });

  it('Langtexte, Mengen und Positionsarten bleiben beim Weg ÖNORM → GAEB → Programm erhalten', () => {
    const zurueck = importGaebXml(exportGaebXml(onlv, { phase: '86' }));
    const a = [...allePositionen(onlv)].filter((k) => k.pos.einheit);
    const b = [...allePositionen(zurueck)].filter((k) => k.pos.einheit);
    expect(b.map((k) => k.nr)).toEqual(a.map((k) => k.nr));
    a.forEach((k, i) => {
      const z = b[i]!.pos;
      expect(toPlainText(z.langtext)).toBe(toPlainText([...(k.gt.grundtext?.langtext ?? []), ...(k.pos.langtext ?? [])]));
      expect(Number(z.menge)).toBe(Number(k.pos.menge));
      expect(z.positionsart ?? 'normalposition').toBe(k.pos.positionsart ?? 'normalposition');
    });
    expect(zusammenstellung(zurueck).leistungssumme).toBe(zusammenstellung(onlv).leistungssumme);
  });
});

// Optional: echte LVs unter testdata/private/ (nicht im Repository)
const privat = join(__dirname, '../../../testdata/private');
const echte = existsSync(privat) ? readdirSync(privat).filter((f) => f.endsWith('.onlv')) : [];
describe.runIf(echte.length > 0)('GAEB mit echten LVs (testdata/private)', () => {
  for (const f of echte) {
    it(`${f}: ÖNORM → GAEB X86 → Programm ohne Verlust bei Positionen und Summe`, () => {
      const lv = importOnlv(readFileSync(join(privat, f), 'utf8'));
      const zurueck = importGaebXml(exportGaebXml(lv, { phase: '86' }));
      const a = [...allePositionen(lv)].filter((k) => k.pos.einheit);
      const b = [...allePositionen(zurueck)].filter((k) => k.pos.einheit);
      expect(b.map((k) => k.nr)).toEqual(a.map((k) => k.nr));
      for (let i = 0; i < a.length; i++) expect(toPlainText(b[i]!.pos.langtext)).toBe(toPlainText([...(a[i]!.gt.grundtext?.langtext ?? []), ...(a[i]!.pos.langtext ?? [])]));
      expect(zusammenstellung(zurueck).leistungssumme).toBe(zusammenstellung(lv).leistungssumme);
    });
  }
});

describe('GAEB 90 (D83)', () => {
  const bytes = readFileSync(join(__dirname, 'fixtures', 'beispiel.d83'));
  const text = decodeGaeb90(new Uint8Array(bytes));
  const lv = importFile('beispiel.d83', text);

  it('dekodiert IBM 850 und erkennt das Format auch ohne Endung', () => {
    expect(text).toContain('einschließlich');
    expect(text).toContain('Böschungen');
    expect(detectFormat('datei', text)).toBe('GAEB-90');
  });

  it('liest Gliederung, Positionen und Texte', () => {
    expect(lv.quelle).toMatchObject({ format: 'GAEB90', gaebPhase: '83' });
    expect(lv.kenndaten).toMatchObject({ lvBezeichnung: 'Rohbau Kindergarten', vorhaben: 'Neubau Kindergarten Musterort', waehrung: 'EUR' });
    expect(lv.leistungsgruppen.map((l) => [l.nr, l.ueberschrift])).toEqual([['01', 'Erdarbeiten'], ['02', 'Betonarbeiten']]);
    expect(lv.leistungsgruppen[0]!.ulgs[0]).toMatchObject({ nr: '01', ueberschrift: 'Aushub' });
    const p = [...allePositionen(lv)];
    expect(p.map((k) => [k.nr, k.pos.menge, k.pos.einheit, k.pos.positionsart])).toEqual([
      ['0101001', '250.000', 'm3', 'normalposition'],
      ['0101002', '20.000', 'm3', 'eventualposition'],
      ['0200001', '1.000', 'psch', 'normalposition'],
    ]);
    expect(p[0]!.pos.stichwort).toBe('Baugrube ausheben und Boden laden, Tiefe bis 2,0 m');
    expect(toPlainText(p[0]!.pos.langtext)).toBe('Baugrube ausheben, Bodenklasse 3-5, einschließlich Böschungen herstellen und stabil halten.\nAbrechnung nach Aushubprofil.');
  });
});

describe('Word-Export', () => {
  it('erzeugt ein DOCX mit Überschriften, Positionen und Lücken', async () => {
    const { exportDocx } = await import('../src/export/docx.js');
    const { unzipSync, strFromU8 } = await import('fflate');
    const lv = importOnlv(fx('beispiel.onlv'));
    const buf = await exportDocx(lv, { mitPreisen: false });
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    const xml = strFromU8(unzipSync(new Uint8Array(buf))['word/document.xml']!);
    expect(xml).toContain('Baustellengemeinkosten');
    expect(xml).toContain('011202A');
    expect(xml).toContain('Bewachung ständig');
    expect(xml).toContain('Heading1');
    expect(xml).toContain('..............................');
  });
});
