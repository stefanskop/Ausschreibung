import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportVergabevermerkDocx, exportVergabevermerkPdf, vergabevermerkInhalt } from '../src/export/vergabevermerk.js';
import { ausmassBlaetter, exportAusmassPdf } from '../src/export/ausmass.js';
import { unzipSync, strFromU8 } from 'fflate';
import { addFolgeposition, neueAusmassZeile, positionsSchluessel, rechnungAnlegen, allePositionen, angebotAusTabelle, importOnlv, preisspiegel, type Leistungsverzeichnis } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

/** LV: 011202B (3,5 Stk, ZZ 01) mit Wahlposition 011202C (3,5 Stk, ZZ 01 Variante 1); 033301A1 120,125 m in LG 03 */
function lvMitVariante(): Leistungsverzeichnis {
  const lv = importOnlv(fixture);
  const b = [...allePositionen(lv)].find((k) => k.nr === '011202B')!;
  b.pos.zz = '01';
  addFolgeposition(b.gt, { stichwort: 'Lastplattenversuch dynamisch', einheit: 'Stk', menge: '3.5', positionsart: 'wahlposition', zz: '01', variantennummer: '1' });
  return lv;
}

function angebot(lv: Leistungsverzeichnis, id: string, eps: Record<string, string>) {
  return angebotAusTabelle(lv, Object.entries(eps).map(([nr, ep]) => ({ nr, ep })), id).angebot;
}

describe('Preisspiegel: Teilangebote, LG-Wertung, Varianten', () => {
  it('wertet Teilangebote je Leistungsgruppe, ohne Gesamtrang', () => {
    const lv = lvMitVariante();
    const a = angebot(lv, 'a', { '011202B': '100', '011202C': '120', '033301A1': '80' });
    const b = angebot(lv, 'b', { '011202B': '90', '011202C': '80', '033301A1': '85' });
    const c = angebot(lv, 'c', { '033301A1': '70' });
    c.teilangebotLgs = ['03'];
    lv.vergabe = { bieter: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], angebote: [a, b, c] };
    const ps = preisspiegel(lv);
    const [pa, pb, pc] = ps.bieter;
    // A: 350 + 9610 = 9960; B: 315 + 10210,63 = 10525,63
    expect([pa!.netto, pb!.netto]).toEqual(['9960.00', '10525.63']);
    expect([pa!.rang, pb!.rang, pc!.rang]).toEqual([1, 2, undefined]);
    expect(pc).toMatchObject({ vollstaendig: true, teilangebot: ['03'] });
    const lg01 = ps.lgSummen.find((l) => l.nr === '01')!;
    const lg03 = ps.lgSummen.find((l) => l.nr === '03')!;
    expect(lg01.rang).toEqual([2, 1, undefined]);
    expect(lg03.rang).toEqual([2, 3, 1]);
    expect(lg03.summen[2]).toBe('8408.75');
  });

  it('berechnet Varianten je Bieter mit anteiligem Nachlass', () => {
    const lv = lvMitVariante();
    const a = angebot(lv, 'a', { '011202B': '100', '011202C': '120', '033301A1': '80' });
    const b = angebot(lv, 'b', { '011202B': '90', '011202C': '80', '033301A1': '85' });
    b.nachlassProzent = '10';
    lv.vergabe = { bieter: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], angebote: [a, b] };
    const ps = preisspiegel(lv);
    expect(ps.varianten).toHaveLength(1);
    const v = ps.varianten[0]!;
    expect(v).toMatchObject({ zz: '01', variantennummer: '1', positionen: ['011202C'] });
    // A: +3,5×20 = +70 → 10030; B: −3,5×10 = −35 → netto 9473,07 − 31,50 = 9441,57
    expect(v.differenz).toEqual(['70.00', '-35.00']);
    expect(ps.bieter[1]!.netto).toBe('9473.07');
    expect(v.netto).toEqual(['10030.00', '9441.57']);
    expect(v.rang).toEqual([2, 1]);
  });

  it('erstellt den Vergabevermerk als PDF und Word', async () => {
    const lv = lvMitVariante();
    const a = angebot(lv, 'a', { '011202B': '100', '011202C': '120', '033301A1': '80' });
    const b = angebot(lv, 'b', { '011202B': '90', '011202C': '80', '033301A1': '85' });
    b.ausgeschieden = true;
    b.anmerkung = 'Fehlende Unterschrift';
    lv.vergabe = {
      bieter: [{ id: 'a', name: 'Bau A GmbH', versendetAm: '2026-11-02' }, { id: 'b', name: 'Bau B GmbH' }, { id: 'x', name: 'Bau X GmbH' }],
      angebote: [a, b],
      vermerk: { verfahren: 'Nicht offenes Verfahren ohne vorherige Bekanntmachung', oeffnungAm: '2026-11-20T10:00', zuschlagsprinzip: 'billigst', verfasser: 'DI Muster', ort: 'Graz' },
    };
    const inh = vergabevermerkInhalt(lv);
    const titel = inh.abschnitte.map((x) => x.titel);
    expect(titel).toContain('Angebotsöffnung');
    expect(titel).toContain('Wertung der Varianten (Wahlpositionen)');
    const oeff = inh.abschnitte.find((x) => x.titel === 'Angebotsöffnung')!;
    expect(oeff.felder![0]).toEqual(['Zeitpunkt', '20.11.2026, 10:00 Uhr']);
    const einl = inh.abschnitte.find((x) => x.titel.startsWith('Eingeladene'))!;
    expect(einl.tabelle!.zeilen[2]).toEqual(['Bau X GmbH', '', '', 'kein Angebot']);
    const pr = inh.abschnitte.find((x) => x.titel === 'Angebotsprüfung')!;
    expect(pr.tabelle!.zeilen[1]![1]).toContain('ausgeschieden; Fehlende Unterschrift');
    const zu = inh.abschnitte.find((x) => x.titel === 'Zuschlagsentscheidung')!;
    expect(zu.felder![0]![1]).toBe('Bau A GmbH – Gesamtpreis netto 9.960,00 €');
    expect(zu.felder![1]![1]).toBe('Billigstes Angebot nach Prüfung.');

    const pdf = await exportVergabevermerkPdf(lv);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const docx = await exportVergabevermerkDocx(lv);
    const xml = strFromU8(unzipSync(new Uint8Array(docx))['word/document.xml']!);
    expect(xml).toContain('Vergabevermerk');
    expect(xml).toContain('Bau X GmbH');
    expect(xml).toContain('DI Muster');
  });

  it('erstellt Ausmaßblätter aus Mengenermittlung und Rechnungsausmaß', async () => {
    const lv = importOnlv(fixture);
    const k = [...allePositionen(lv)].find((x) => positionsSchluessel(x.nr, x.pos.mfv) === '033301A1')!;
    k.pos.mengenermittlung = [neueAusmassZeile('2*50,5', 'Achse A'), neueAusmassZeile('19,125', 'Rest')];
    const lvBlatt = ausmassBlaetter(lv);
    expect(lvBlatt.titel).toBe('Mengenermittlung');
    expect(lvBlatt.blaetter).toHaveLength(1);
    expect(lvBlatt.blaetter[0]).toMatchObject({ schluessel: '033301A1', summe: '120.125', vergleich: k.pos.menge });
    expect(lvBlatt.blaetter[0]!.zeilen[0]).toMatchObject({ nr: 1, text: 'Achse A', ergebnis: '101.000' });

    const r = rechnungAnlegen(lv);
    r.mengen['033301A1'] = { ausmass: [neueAusmassZeile('40')], geprueft: '38' };
    const rb = ausmassBlaetter(lv, r.nr);
    expect(rb.titel).toBe('Ausmaß zur 1. Teilrechnung');
    expect(rb.blaetter[0]).toMatchObject({ summe: '40.000', vergleich: '38' });
    expect(() => ausmassBlaetter(lv, 99)).toThrow();
    const pdf = await exportAusmassPdf(lv, r.nr);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
