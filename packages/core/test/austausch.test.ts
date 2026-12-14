import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, datentraegerPruefen, exportOnlv, importOnlv, positionsSchluessel, preiseAusLv, teilLv, type Leistungsverzeichnis } from '../src/index.js';
import { lvAusCsv, lvAusXlsx } from '../src/tabelle-import.js';
import { exportXlsx } from '../src/export/xlsx.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const keys = (lv: Leistungsverzeichnis) => [...allePositionen(lv)].map((k) => positionsSchluessel(k.nr, k.pos.mfv));
const pos = (lv: Leistungsverzeichnis, key: string) => [...allePositionen(lv)].find((k) => positionsSchluessel(k.nr, k.pos.mfv) === key)!.pos;

describe('Tabellen-Import', () => {
  it('liest CSV mit ÖNORM-Nummern, Langtextzeilen und österreichischen Zahlen', () => {
    const csv = 'Pos.-Nr.;Kurztext;Menge;EH;EP\n01;Baustellengemeinkosten;;;\n01.01;Einrichtung;;;\n01.01.01;Baustelle einrichten;;;\n01.01.01A;Baustelle einrichten Pauschale;1;PA;"1.234,50"\n;inkl. Container und WC;;;\n010101B;Räumen;2,5;PA;\n';
    const { lv, positionen } = lvAusCsv(csv, 'test.csv');
    expect(positionen).toBe(2);
    expect(keys(lv)).toEqual(['010101A', '010101B']);
    expect(lv.leistungsgruppen[0]!.ueberschrift).toBe('Baustellengemeinkosten');
    expect(pos(lv, '010101A')).toMatchObject({ einheit: 'PA', menge: '1', einheitspreis: '1234.50' });
    expect(pos(lv, '010101B')).toMatchObject({ menge: '2.5', nichtAngeboten: true });
    expect(JSON.stringify(pos(lv, '010101A').langtext)).toContain('Container');
    // Ergebnis lässt sich als ONLV schreiben
    expect(exportOnlv(lv)).toContain('Baustelle einrichten Pauschale');
  });

  it('liest hierarchische Ordnungszahlen und das eigene Excel', async () => {
    const { lv } = lvAusCsv('OZ,Bezeichnung,Einheit,Menge\n1,Erdarbeiten,,\n1.1,Aushub,,\n1.1.10,Oberboden abtragen,m2,500\n1.1.20,Baugrube ausheben,m3,"1200,5"\n2.1,Sonstiges,psch,1\n', 'gaeb.csv');
    expect(keys(lv)).toEqual(['010101A', '010102A', '020101A']);
    expect(pos(lv, '010102A').menge).toBe('1200.5');
    const orig = importOnlv(fixture);
    const { lv: zurueck } = await lvAusXlsx(new Uint8Array(await exportXlsx(orig)), 'export.xlsx');
    expect(keys(zurueck)).toEqual(keys(orig).filter((k) => pos(orig, k).einheit !== undefined));
    expect(() => lvAusCsv('a;b\n1;2', 'x.csv')).toThrow('Kopfzeile');
  });
});

describe('Teil-LV, Preise und Datenträgerprüfung', () => {
  it('erstellt ein Teil-LV und holt die Preise zurück', () => {
    const lv = importOnlv(fixture);
    for (const k of allePositionen(lv)) if (k.pos.einheit) k.pos.einheitspreis = '50';
    const t = teilLv(lv, { lgs: ['03'] });
    expect(keys(t).every((k) => k.startsWith('03'))).toBe(true);
    expect([...allePositionen(t)].every((k) => k.pos.einheitspreis === undefined)).toBe(true);
    for (const k of allePositionen(t)) if (k.pos.einheit) k.pos.einheitspreis = '42.10';
    const e = preiseAusLv(lv, t, { aufschlagProzent: '10' });
    expect(e.uebernommen).toBe(keys(t).length);
    expect(pos(lv, '033301A1').einheitspreis).toBe('46.31');
    expect(pos(lv, '011202B').einheitspreis).toBe('50');
    expect(() => teilLv(lv, { lgs: ['99'] })).toThrow();
  });

  it('prüft einen Datenträger', () => {
    const lv = importOnlv(fixture);
    lv.art = 'angebots-lv';
    const p = pos(lv, '011202B');
    p.einheitspreis = '10'; p.pospreis = '99';
    p.preisanteilLohn = '4'; p.preisanteilSonstiges = '5';
    const b = datentraegerPruefen(lv);
    expect(b.meldungen.filter((m) => m.stufe === 'fehler').map((m) => m.text)).toEqual(expect.arrayContaining([expect.stringContaining('Positionspreis 99'), 'Lohn + Sonstiges ergibt nicht den Einheitspreis']));
    expect(b.meldungen.some((m) => m.text === 'Einheitspreis fehlt')).toBe(true);
    expect(b.summen.positionen).toBeGreaterThan(0);
  });
});
