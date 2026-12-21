/**
 * Prüft alle A-2063-Ausgaben gegen die offiziellen XML-Schemas der ÖNORM A 2063
 * (Ausgaben 2021-03-01 und 2015-07-15).
 *
 * Die Schemas sind urheberrechtlich geschützt und liegen deshalb nicht im
 * Repository. Der Test sucht sie im Verzeichnis aus A2063_XSD (Standard:
 * /mnt/project-files/a2063-xsd) mit den Unterordnern 2021-03-01 und 2015-07-15
 * und braucht xmllint. Fehlt eines davon, wird er übersprungen.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, auftragsLv, createLv, exportOnlb, exportOnlv, exportOnpr, exportOnre, importOnlb, importOnlv, nachtragAnlegen, neueBlattZeile, neuesAufmassblatt, onreLesen, onreUebernehmen, type OnlvArt,
  positionsSchluessel, rechnungAnlegen, type A2063Version, type Leistungsverzeichnis,
} from '../src/index.js';
import { readFileSync } from 'node:fs';

const XSD = process.env.A2063_XSD ?? '/mnt/project-files/a2063-xsd';
const ORDNER: Record<A2063Version, string> = { '2015': join(XSD, '2015-07-15'), '2021': join(XSD, '2021-03-01') };
const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();
const vorhanden = xmllint && existsSync(join(ORDNER['2021'], 'onlv.xsd')) && existsSync(join(ORDNER['2015'], 'onlv.xsd'));
const tmp = mkdtempSync(join(tmpdir(), 'a2063-'));
let n = 0;

/** Fehlermeldungen von xmllint (leer = gültig) */
function pruefen(xml: string, schema: string, v: A2063Version): string[] {
  const f = join(tmp, `${++n}-${schema}-${v}.xml`);
  writeFileSync(f, xml);
  try { execFileSync('xmllint', ['--noout', '--schema', join(ORDNER[v], `${schema}.xsd`), f], { stdio: 'pipe' }); return []; }
  catch (e) { return String((e as { stderr?: Buffer }).stderr ?? e).split('\n').filter((l) => l.includes('error')).map((l) => l.replace(/\{http[^}]*\}/g, '').replace(f, schema)); }
}

/** LV wie im Programm neu angelegt: mehrere LG/ULG, Grundtext mit Folgepositionen, ungeteilte Position, Vorbemerkungen */
function neuesLv(): Leistungsverzeichnis {
  const lv = createLv({ lvCode: '01', vorhaben: 'Wohnhausanlage Musterstraße', lvBezeichnung: 'Baumeisterarbeiten' });
  lv.leistungsgruppen = [
    { id: 'lg1', nr: '01', ueberschrift: 'Baustellengemeinkosten', vorbemerkung: [{ tag: 'p', children: ['Allgemeine Vorbemerkung.'] }], ulgs: [
      { id: 'u1', nr: '01', ueberschrift: 'Baustelle einrichten', grundtexte: [
        { id: 'g1', nr: '01', positionen: [{ id: 'p1', typ: 'ungeteilteposition', stichwort: 'Baustelle einrichten', langtext: [{ tag: 'p', children: ['Einrichten der Baustelle.'] }], einheit: 'PA', menge: '1' }] },
      ] },
    ] },
    { id: 'lg2', nr: '02', ueberschrift: 'Erdarbeiten', ulgs: [
      { id: 'u2', nr: '01', ueberschrift: 'Aushub', grundtexte: [
        { id: 'g2', nr: '01', grundtext: { langtext: [{ tag: 'p', children: ['Aushub für Fundamente.'] }] }, positionen: [
          { id: 'p2', typ: 'folgeposition', ftnr: 'A', stichwort: 'Aushub Bodenklasse 3–5', einheit: 'm3', menge: '120' },
          { id: 'p3', typ: 'folgeposition', ftnr: 'B', stichwort: 'Aushub Fels', einheit: 'm3', menge: '15.5' },
        ] },
        { id: 'g3', nr: '02', positionen: [{ id: 'p4', typ: 'ungeteilteposition', stichwort: 'Planum herstellen', einheit: 'm2', menge: '300' }] },
      ] },
    ] },
  ] as Leistungsverzeichnis['leistungsgruppen'];
  return lv;
}

function mitPreisen(lv: Leistungsverzeichnis): Leistungsverzeichnis {
  const eps = ['1500', '18.40', '65', '2.35'];
  [...allePositionen(lv)].forEach((k, i) => { k.pos.einheitspreis = eps[i % eps.length]; });
  return lv;
}

/** Auftrags-LV mit Rechnungen und Aufmaßblättern (Korrektur, Streichung, Hilfsansatz, Variable, Multiplikator) */
function auftragMitAbrechnung(): Leistungsverzeichnis {
  const a = mitPreisen(neuesLv());
  a.art = 'angebots-lv';
  a.kenndaten.bieter = { name: 'bieter_auftragnehmer', attrs: {}, children: [{ name: 'firma', attrs: {}, children: [{ name: 'name', attrs: {}, children: ['Muster Bau GmbH'] }] }] };
  const lv = auftragsLv(a);
  const ks = [...allePositionen(lv)];
  const key = (i: number) => positionsSchluessel(ks[i]!.nr, ks[i]!.pos.mfv);
  const r1 = rechnungAnlegen(lv); r1.datum = '2026-03-31'; r1.leistungBis = '2026-03-31';
  const b = neuesAufmassblatt(lv, { rechnungNr: r1.nr, bezeichnung: 'Fundamente Achse 1–4' });
  b.zeilen = [
    { ...neueBlattZeile(key(1), '2', 'Anzahl Fundamente'), variable: 'N', hilfe: true },
    neueBlattZeile(key(1), 'N*4,50*1,20*0,80', 'Fundament A'),
    { ...neueBlattZeile(key(1), '12,5*3'), korrektur: '12,5*2,8', geprueft: true },
    { ...neueBlattZeile(key(1), '5'), gestrichen: true, geprueft: true },
    { ...neueBlattZeile(key(2), '3,2*2'), faktor: '2' },
    neueBlattZeile(key(3), '20*15', 'Feld A'),
  ];
  r1.mengen[key(0)] = { eingereicht: '0.5' };
  const r2 = rechnungAnlegen(lv, 'schluss'); r2.datum = '2026-06-30'; r2.leistungBis = '2026-06-30';
  r2.mengen[key(0)] = { eingereicht: '1' }; r2.mengen[key(1)] = { eingereicht: '130' };
  return lv;
}

/** Auftrag mit einem Zusatzangebot (eine Position) und Teilschluss- bzw. Regierechnung */
function auftragMitZusatzangebot(): Leistungsverzeichnis {
  const lv = auftragMitAbrechnung();
  const n = nachtragAnlegen(lv, 'Mehraushub Fels');
  n.status = 'beauftragt';
  [...allePositionen(lv)][2]!.pos.nachtrag = n.nr;
  return lv;
}
function mitRechnungsart(lv: Leistungsverzeichnis, art: 'teilschluss' | 'regie'): Leistungsverzeichnis {
  const r = lv.abrechnung!.rechnungen.find((x) => x.nr === 1)!;
  r.rechnungsart = art;
  if (art === 'teilschluss') r.teilschluss = { arnr: 1, vonPos: '010101', bisPos: '020101B', lzVon: '2026-01', lzBis: '2026-03' };
  return lv;
}
const LV_ARTEN: OnlvArt[] = ['vertrags-lv', 'abrechnungs-lv', 'zusatzangebots-lv', 'vertragsanpassungs-lv'];

const fixture = (n: string) => readFileSync(join(__dirname, 'fixtures', n), 'utf8');

describe.skipIf(!vorhanden)('ÖNORM A 2063 – Ausgaben gegen das XML-Schema', () => {
  for (const v of ['2021', '2015'] as A2063Version[]) {
    describe(`Schema ${v}`, () => {
      it('ONLV: neues Ausschreibungs-LV', () => expect(pruefen(exportOnlv(neuesLv(), { version: v }), 'onlv', v)).toEqual([]));
      it('ONLV: Angebots-LV mit Preisen', () => {
        const lv = mitPreisen(neuesLv()); lv.art = 'angebots-lv';
        lv.kenndaten.bieter = { name: 'bieter_auftragnehmer', attrs: {}, children: [{ name: 'firma', attrs: {}, children: [{ name: 'name', attrs: {}, children: ['Muster Bau GmbH'] }] }] };
        expect(pruefen(exportOnlv(lv, { version: v }), 'onlv', v)).toEqual([]);
      });
      it('ONLV: eingelesene Datei wieder ausgeben', () => {
        const lv = importOnlv(fixture('beispiel.onlv'));
        // Das Testelement für unbekannte, künftige Inhalte ist absichtlich nicht schemakonform
        for (const k of allePositionen(lv)) k.pos.extra = k.pos.extra?.filter((e) => e.name !== 'zukuenftigeselement');
        expect(pruefen(exportOnlv(lv, { version: v }), 'onlv', v)).toEqual([]);
      });
      it('ONLV: eigener Export wieder eingelesen und ausgegeben', () => expect(pruefen(exportOnlv(importOnlv(exportOnlv(mitPreisen(neuesLv()), { version: v })), { version: v }), 'onlv', v)).toEqual([]));
      it('ONLB: LV als Leistungsbeschreibung', () => expect(pruefen(exportOnlb(neuesLv(), { version: v }), 'onlb', v)).toEqual([]));
      it('ONLB: eingelesene Leistungsbeschreibung', () => expect(pruefen(exportOnlb(importOnlb(fixture('beispiel.onlb')), { version: v }), 'onlb', v)).toEqual([]));
      it('ONPR: LB-Preise', () => {
        const lb = mitPreisen(importOnlb(fixture('beispiel.onlb')));
        expect(pruefen(exportOnpr(lb, { preisherausgeber: 'Muster Preisdienst', preisdatum: '2026-12-01', version: v }), 'onpr', v)).toEqual([]);
      });
      it('ONRE: Abschlagsrechnung mit Aufmaßblättern', () => expect(pruefen(exportOnre(auftragMitAbrechnung(), 1, { version: v }), 'onre', v)).toEqual([]));
      it('ONRE: Schlussrechnung', () => expect(pruefen(exportOnre(auftragMitAbrechnung(), 2, { version: v }), 'onre', v)).toEqual([]));
      for (const art of LV_ARTEN) {
        it(`ONLV: ${art}`, () => expect(pruefen(exportOnlv(auftragMitZusatzangebot(), { version: v, lvArt: art, lvArtNr: 1 }), 'onlv', v)).toEqual([]));
        it(`ONLV: ${art} eingelesen und wieder ausgegeben`, () => {
          const zurueck = importOnlv(exportOnlv(auftragMitZusatzangebot(), { version: v, lvArt: art, lvArtNr: 1 }));
          const xml = exportOnlv(zurueck, { version: v });
          expect(xml).toContain(`<on:${art}`);
          expect(pruefen(xml, 'onlv', v)).toEqual([]);
          // Als Angebots-LV wieder ausgegeben: ohne die Angaben des Auftrags
          expect(pruefen(exportOnlv(zurueck, { version: v, lvArt: 'angebots-lv' }), 'onlv', v)).toEqual([]);
        });
      }
      it('ONRE: Teilschlussrechnung', () => expect(pruefen(exportOnre(mitRechnungsart(auftragMitAbrechnung(), 'teilschluss'), 1, { version: v }), 'onre', v)).toEqual([]));
      it('ONRE: Teilschlussrechnung ohne Abgrenzungsangaben', () => {
        const lv = auftragMitAbrechnung(); lv.abrechnung!.rechnungen.find((x) => x.nr === 1)!.rechnungsart = 'teilschluss';
        expect(pruefen(exportOnre(lv, 1, { version: v }), 'onre', v)).toEqual([]);
      });
      it('ONRE: Regierechnung', () => expect(pruefen(exportOnre(mitRechnungsart(auftragMitAbrechnung(), 'regie'), 1, { version: v }), 'onre', v)).toEqual([]));
      it('ONRE: Rechnung ohne Aufmaßblätter', () => expect(pruefen(exportOnre(auftragMitAbrechnung(), 1, { version: v, mitBlaettern: false }), 'onre', v)).toEqual([]));
    });
  }
});

// Inhaltsprüfungen ohne XSD (laufen immer, auch in der CI)
describe('ÖNORM A 2063 – Inhalte der Ausgaben', () => {
  it('schreibt standardmäßig nach A 2063:2021', () => {
    for (const xml of [exportOnlv(neuesLv()), exportOnlb(neuesLv()), exportOnre(auftragMitAbrechnung(), 1)]) {
      expect(xml).toContain('http://www.oenorm.at/schema/A2063/2021-03-01');
      expect(xml).not.toContain('2015-07-15');
    }
  });

  it('ONRE 2021: Korrekturen als p-zeile/zeile mit Korrekturart', () => {
    const xml = exportOnre(auftragMitAbrechnung(), 1, { version: '2021' });
    expect(xml).toContain('<p-zeile');
    expect(xml).toMatch(/<zeile[^>]*abrechnungsid=/);
    expect(xml).toContain('korrekturart="Gestrichen"');
    expect(xml).toContain('<a-korrigiert>');
    const d = onreLesen(xml);
    const z = d.blaetter.flatMap((b) => b.zeilen);
    expect(z.some((x) => x.gestrichen)).toBe(true);
    expect(z.find((x) => x.korrektur)?.korrektur).toBe('12,5*2,8');
    expect(z.find((x) => x.variable === 'N')?.hilfe).toBe(true);
    expect(z.every((x) => x.abrechnungsId)).toBe(true);
  });

  it('ONRE 2015: Korrekturen als Gefordert/Korrigiert und wieder eingelesen', () => {
    const xml = exportOnre(auftragMitAbrechnung(), 1, { version: '2015' });
    expect(xml).toContain('<korrektur>Gefordert</korrektur>');
    expect(xml).toContain('<korrektur>Korrigiert</korrektur>');
    const z = onreLesen(xml).blaetter.flatMap((b) => b.zeilen);
    expect(z.find((x) => x.korrektur)?.korrektur).toBe('12,5*2,8');
  });

  it('LV-Arten: Auftragsangaben, Zusatzangebote und Status der Zusatzpositionen', () => {
    const lv = auftragMitZusatzangebot();
    const vertrag = exportOnlv(lv, { lvArt: 'vertrags-lv' });
    expect(vertrag).toMatch(/<(on:)?vertrags-lv>/);
    expect(vertrag).toMatch(/<(on:)?auftragcode>/);
    const abr = exportOnlv(lv, { lvArt: 'abrechnungs-lv' });
    expect(abr).toMatch(/<(on:)?zusatzangebot zusatzangebotslvnummer="1">/);
    expect(abr).toMatch(/<(on:)?status>Genehmigt</);
    expect(exportOnlv(lv, { lvArt: 'zusatzangebots-lv', lvArtNr: 7 })).toMatch(/<(on:)?zusatzangebots-lv zusatzangebotslvnummer="7">/);
    // Ein eingelesenes Zusatzangebots-LV kennt seine Art und wird als Angebots-LV mit Preisen geführt
    const za = importOnlv(exportOnlv(lv, { lvArt: 'zusatzangebots-lv', lvArtNr: 7 }));
    expect(za.art).toBe('angebots-lv');
    expect(za.quelle?.onlvArt).toBe('zusatzangebots-lv');
    expect(exportOnlv(za)).toMatch(/zusatzangebotslvnummer="7"/);
  });

  it('ONRE: Teilschluss- und Regierechnung werden geschrieben und wieder eingelesen', () => {
    const ts = exportOnre(mitRechnungsart(auftragMitAbrechnung(), 'teilschluss'), 1);
    expect(ts).toMatch(/<(on:)?teilschlussrechnung nr="1">/);
    expect(ts).toMatch(/<(on:)?arnr>1</);
    const d = onreLesen(ts);
    expect(d.element).toBe('teilschlussrechnung');
    expect(d.teilschluss).toEqual({ arnr: 1, lzVon: '2026-01', lzBis: '2026-03' });
    const ziel = auftragMitAbrechnung();
    onreUebernehmen(ziel, d);
    expect(ziel.abrechnung!.rechnungen.find((r) => r.nr === 1)!.rechnungsart).toBe('teilschluss');
    expect(exportOnre(mitRechnungsart(auftragMitAbrechnung(), 'regie'), 1)).toMatch(/<(on:)?regierechnung nr="1">/);
  });

  it('Einheiten werden auf die Liste der Norm gebracht', () => {
    const lv = neuesLv();
    for (const k of allePositionen(lv)) k.pos.einheit = 'm2';
    expect(exportOnlv(lv)).toMatch(/<(on:)?einheit>m²<\/(on:)?einheit>/);
  });
});
