import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen,
  decodeXml,
  exportOnlv,
  importFile,
  importOnlv,
  mergeLeistungsbuecher,
  statistik,
  uebernehmeAusLeistungsbuch,
} from '../src/index.js';

const onlb = readFileSync(join(__dirname, 'fixtures/beispiel.onlb'), 'utf8');
const onlv = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

describe('ONLB-Import', () => {
  const lb = importFile('test.onlb', onlb);

  it('liest Kopf und Gliederung', () => {
    expect(lb.art).toBe('leistungsbuch');
    expect(lb.kenndaten.lvCode).toBe('LB-TB');
    expect(lb.kenndaten.lvBezeichnung).toBe('Leistungsbeschreibung Test');
    expect(lb.kenndaten.vorhaben).toBe('LB-TB · Version 7 · 2025-12-31');
    expect([...allePositionen(lb)].map((k) => k.nr)).toEqual(['070101A', '070101B']);
    expect([...allePositionen(lb)][0]!.pos.menge).toBeUndefined();
  });

  it('führt Teildateien zusammen', () => {
    const a = importFile('a.onlb', onlb);
    const b = importFile('b.onlb', onlb);
    b.leistungsgruppen[0]!.nr = '08';
    expect(mergeLeistungsbuecher([a, b]).leistungsgruppen.map((l) => l.nr)).toEqual(['07', '08']);
  });
});

describe('Übernahme aus dem Leistungsbuch', () => {
  it('legt LG/ULG an, übernimmt Positionen und vermerkt das LB', () => {
    const lb = importFile('test.onlb', onlb);
    const lv = importOnlv(onlv);
    const gt = lb.leistungsgruppen[0]!.ulgs[0]!.grundtexte[0]!;
    const r = uebernehmeAusLeistungsbuch(lv, lb, [{ grundtextId: gt.id, positionIds: [gt.positionen[0]!.id] }]);
    expect(r).toEqual({ neuePositionen: ['070101A'], bereitsVorhanden: [], neueGruppen: ['LG 07', 'ULG 0701'] });

    const nrs = [...allePositionen(lv)].map((k) => k.nr);
    expect(nrs).toContain('070101A');
    expect(lv.leistungsgruppen.map((l) => l.nr)).toEqual(['01', '03', '07']);
    const neu = [...allePositionen(lv)].find((k) => k.nr === '070101A')!;
    expect(neu.pos).toMatchObject({ einheit: 'm³', menge: '0.00', positionsart: 'normalposition', leistungsteil: '1' });
    expect(neu.lg.vorbemerkung).toBeDefined();

    // zweites Mal: nur B neu, A bereits vorhanden
    const r2 = uebernehmeAusLeistungsbuch(lv, lb, [{ grundtextId: gt.id }]);
    expect(r2).toEqual({ neuePositionen: ['070101B'], bereitsVorhanden: ['070101A'], neueGruppen: [] });

    // LB-Kopf im LV vermerkt (zusätzlich zum vorhandenen LB-HB), ONLV bleibt gültig importierbar
    expect(lv.leistungsbuecher.some((e) => JSON.stringify(e).includes('"TB"'))).toBe(true);
    const back = importOnlv(exportOnlv(lv));
    expect([...allePositionen(back)].map((k) => k.nr)).toEqual(expect.arrayContaining(['070101A', '070101B']));
    expect(back.leistungsbuecher.length).toBe(2);
  });
});

describe('Zeichensatz', () => {
  it('dekodiert ISO-8859-1-Dateien', () => {
    const bytes = new Uint8Array([...Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><x>'), 0xe4, 0xdf, ...Buffer.from('</x>')]);
    expect(decodeXml(bytes)).toContain('<x>äß</x>');
  });
});

describe('LB-spezifische Elemente', () => {
  it('übernimmt Kommentare und Änderungskennzeichnungen nicht ins LV', () => {
    const src = onlb.replace('<on:einheit>m³</on:einheit>', '<on:aenderungskennzeichnungen><on:lbversion>23</on:lbversion></on:aenderungskennzeichnungen><on:einheit>m³</on:einheit>')
      .replace('</on:langtext>\n                </on:grundtext>', '</on:langtext>\n                  <on:kommentar><on:p>Hinweis</on:p></on:kommentar>\n                </on:grundtext>');
    const lb = importFile('x.onlb', src);
    const lv = importOnlv(onlv);
    uebernehmeAusLeistungsbuch(lv, lb, [{ grundtextId: lb.leistungsgruppen[0]!.ulgs[0]!.grundtexte[0]!.id }]);
    const xml = exportOnlv(lv);
    expect(xml).toContain('Fundamentplatte b.25cm');
    expect(xml).not.toContain('aenderungskennzeichnungen');
    expect(xml).not.toContain('kommentar');
  });
});

// Optional: echte Leistungsbücher unter testdata/private/ (nicht im Repository)
const privatDir = join(__dirname, '../../../testdata/private');
const lbDateien = existsSync(privatDir) ? readdirSync(privatDir).filter((f) => /\.onlb$/i.test(f)) : [];
describe.runIf(lbDateien.length > 0)('Echte ONLB-Dateien (testdata/private)', () => {
  for (const f of lbDateien) {
    it(`liest ${f}`, () => {
      const lb = importFile(f, readFileSync(join(privatDir, f), 'utf8'));
      expect(lb.kenndaten.lvCode).toMatch(/^LB-/);
      const s = statistik(lb);
      expect(s.positionen).toBeGreaterThan(100);
      expect([...allePositionen(lb)].every((k) => /^\d{6}[A-Z]?$/.test(k.nr))).toBe(true);
    }, 30000);
  }
});

describe.runIf(lbDateien.length > 0)('ONLB-Round-Trip echter Dateien (testdata/private)', () => {
  for (const f of lbDateien) {
    it(`${f} wird verlustfrei exportiert`, async () => {
      const { exportOnlb } = await import('../src/index.js');
      const { parseXml } = await import('../src/xml/tree.js');
      const src = readFileSync(join(privatDir, f), 'utf8');
      const strip = (x: string) => { const r = parseXml(x).root; return r.children.filter((c) => typeof c === 'string' || c.name !== 'metadaten'); };
      expect(strip(exportOnlb(importFile(f, src)))).toEqual(strip(src));
    }, 60000);
  }
});

describe('Übernahme aus einem Vorlage-LV', async () => {
  const { createLv } = await import('../src/index.js');
  it('nimmt Preise, Mengen und Langtexte nur auf Wunsch mit', () => {
    const vorlage = importOnlv(onlv);
    const gt = vorlage.leistungsgruppen[0]!.ulgs[0]!.grundtexte[0]!;
    const quellePos = gt.positionen.find((p) => p.einheit !== undefined)!;
    quellePos.einheitspreis = '12.50'; quellePos.menge = '40.00';
    const ohne = createLv();
    uebernehmeAusLeistungsbuch(ohne, vorlage, [{ grundtextId: gt.id }]);
    const p1 = [...allePositionen(ohne)].find((k) => k.pos.ftnr === quellePos.ftnr)!.pos;
    expect(p1.einheitspreis).toBeUndefined();
    expect(p1.menge).toBe('0.00');
    expect(p1.langtext).toBeDefined();

    const mit = createLv();
    const r = uebernehmeAusLeistungsbuch(mit, vorlage, [{ grundtextId: gt.id }], { preise: true, mengen: true, langtexte: false, vorbemerkungen: false });
    expect(r.neueGruppen?.length).toBe(2);
    const p2 = [...allePositionen(mit)].find((k) => k.pos.ftnr === quellePos.ftnr)!;
    expect(p2.pos).toMatchObject({ einheitspreis: '12.50', menge: '40.00' });
    expect(p2.pos.langtext).toBeUndefined();
    expect(p2.lg.vorbemerkung).toBeUndefined();
  });
});
