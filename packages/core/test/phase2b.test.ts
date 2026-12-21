import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen,
  aufzahlungAnlegen,
  beteiligterLesen,
  beteiligterSetzen,
  exportOnlv,
  findPosition,
  importOnlv,
  toPlainText,
  variantenzusammenstellung,
  wahlpositionAnlegen,
  zusammenfuehren,
  zusammenstellung,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const posBy = (lv: ReturnType<typeof importOnlv>, nr: string) => [...allePositionen(lv)].find((k) => k.nr === nr)!.pos;
const nrs = (lv: ReturnType<typeof importOnlv>) => [...allePositionen(lv)].map((k) => k.nr);
const klon = <T>(x: T): T => structuredClone(x);

describe('Beteiligte', () => {
  it('liest und schreibt Auftraggeber schemagerecht', () => {
    const lv = importOnlv(fixture);
    beteiligterSetzen(lv.kenndaten, 'auftraggeber', {
      art: 'firma', name: 'Gemeinde Musterdorf', strasse: 'Hauptplatz 1', plz: '4020', ort: 'Linz', land: 'aut',
      telefon: '0732 123', nachname: 'Huber', vorname: 'Anna', kontakt: { email: 'a.huber@example.org' },
    });
    const xml = exportOnlv(lv);
    expect(xml).toMatch(/<on:auftraggeber>\s*<on:firma>\s*<on:name>Gemeinde Musterdorf<\/on:name>\s*<on:kommunikation>\s*<on:adresse>\s*<on:strasse>Hauptplatz 1<\/on:strasse>\s*<on:ort>Linz<\/on:ort>\s*<on:plz>4020<\/on:plz>\s*<on:land>AUT<\/on:land>\s*<\/on:adresse>\s*<on:telefon>0732 123<\/on:telefon>/);
    expect(xml).toMatch(/<on:kontaktperson>\s*<on:nachname>Huber<\/on:nachname>\s*<on:vorname>Anna<\/on:vorname>\s*<on:kommunikation>\s*<on:email>a.huber@example.org/);
    const wieder = importOnlv(xml);
    const b = beteiligterLesen(wieder.kenndaten.auftraggeber);
    expect(b).toMatchObject({ art: 'firma', name: 'Gemeinde Musterdorf', ort: 'Linz', land: 'AUT', nachname: 'Huber' });
    expect(b.kontakt?.email).toBe('a.huber@example.org');
  });

  it('entfernt leere Angaben und unterstützt Personen', () => {
    const lv = importOnlv(fixture);
    beteiligterSetzen(lv.kenndaten, 'lvErsteller', { art: 'person', nachname: 'Maier', email: 'm@example.org' });
    expect(beteiligterLesen(lv.kenndaten.lvErsteller)).toMatchObject({ art: 'person', nachname: 'Maier', email: 'm@example.org' });
    beteiligterSetzen(lv.kenndaten, 'lvErsteller', { art: 'person' });
    expect(lv.kenndaten.lvErsteller).toBeUndefined();
  });
});

describe('Wahlpositionen und Aufzahlungen', () => {
  it('legt Wahlposition mit ZZ und Variante an und berechnet Varianten', () => {
    const lv = importOnlv(fixture);
    const b = posBy(lv, '011202B');
    b.einheitspreis = '100.00'; // 3,5 × 100 = 350
    const w = wahlpositionAnlegen(lv, b.id)!;
    expect(b.zz).toBe('01');
    expect(w).toMatchObject({ positionsart: 'wahlposition', zz: '01', variantennummer: '1', ftnr: 'C', herkunftskennzeichen: 'Z' });
    w.einheitspreis = '120.00'; // 420
    const w2 = wahlpositionAnlegen(lv, b.id)!;
    expect(w2.variantennummer).toBe('2');
    expect(() => wahlpositionAnlegen(lv, w.id)).toThrow();

    const ls = zusammenstellung(lv).leistungssumme;
    const v = variantenzusammenstellung(lv);
    expect(v[0]).toMatchObject({ zz: '01', variantennummer: '1', normalSumme: '350.00', wahlSumme: '420.00', differenz: '70.00' });
    expect(Number(v[0]!.leistungssumme)).toBeCloseTo(Number(ls) + 70);

    // Export / Import
    const xml = exportOnlv(lv);
    expect(xml).toMatch(/<on:pzzv>\s*<on:wahlposition>\s*<on:zz>01<\/on:zz>\s*<on:variantennummer>1<\/on:variantennummer>/);
    const wieder = importOnlv(xml);
    expect(posBy(wieder, '011202C')).toMatchObject({ positionsart: 'wahlposition', zz: '01', variantennummer: '1' });
    expect(posBy(wieder, '011202B').zz).toBe('01');
  });

  it('legt eine Aufzahlung zur Bezugsposition an', () => {
    const lv = importOnlv(fixture);
    const a = aufzahlungAnlegen(lv, posBy(lv, '011202A').id)!;
    const k = findPosition(lv, a.id)!;
    expect(k.nr).toBe('011202C');
    expect(a.stichwort).toMatch(/^Az /);
    expect(toPlainText(a.langtext)).toContain('Aufzahlung (Az) auf Position 011202A');
    // ungeteilte Position: neuer Grundtext
    const az2 = aufzahlungAnlegen(lv, posBy(lv, '011240').id)!;
    expect(findPosition(lv, az2.id)!.nr).toBe('011241');
  });
});

describe('Zusammenführen paralleler Änderungen', () => {
  it('übernimmt Änderungen beider Seiten an verschiedenen Positionen', () => {
    const basis = importOnlv(fixture);
    const meins = klon(basis), fremd = klon(basis);
    posBy(meins, '011202A').menge = '12.00';
    meins.kenndaten.vorhaben = 'Mein Vorhaben';
    posBy(fremd, '011202B').einheitspreis = '9.99';
    fremd.leistungsgruppen[1]!.ulgs[0]!.ueberschrift = 'Fremd geändert';
    const r = zusammenfuehren(basis, meins, fremd);
    expect(r.konflikte).toEqual([]);
    expect(r.uebernommen).toBe(2);
    expect(posBy(r.lv, '011202A').menge).toBe('12.00');
    expect(posBy(r.lv, '011202B').einheitspreis).toBe('9.99');
    expect(r.lv.kenndaten.vorhaben).toBe('Mein Vorhaben');
    expect(r.lv.leistungsgruppen[1]!.ulgs[0]!.ueberschrift).toBe('Fremd geändert');
    expect(nrs(r.lv)).toEqual(nrs(basis));
    // Ergebnis ist exportierbar
    expect(() => importOnlv(exportOnlv(r.lv))).not.toThrow();
  });

  it('meldet Konflikte, wenn beide dieselbe Position ändern (fremder Stand gewinnt)', () => {
    const basis = importOnlv(fixture);
    const meins = klon(basis), fremd = klon(basis);
    posBy(meins, '011202A').menge = '1.00';
    posBy(fremd, '011202A').menge = '2.00';
    const r = zusammenfuehren(basis, meins, fremd);
    expect(r.konflikte).toHaveLength(1);
    expect(r.konflikte[0]).toMatchObject({ art: 'pos', grund: 'beide-geaendert', bezeichnung: 'Position 011202A' });
    expect(posBy(r.lv, '011202A').menge).toBe('2.00');
  });

  it('führt neue Positionen und Löschungen zusammen', () => {
    const basis = importOnlv(fixture);
    const meins = klon(basis), fremd = klon(basis);
    wahlpositionAnlegen(meins, posBy(meins, '011202B').id); // ändert B (zz) und fügt C hinzu
    const gt = fremd.leistungsgruppen[1]!.ulgs[0]!;
    gt.grundtexte = []; // fremd löscht alle Positionen in 0333
    const r = zusammenfuehren(basis, meins, fremd);
    expect(r.konflikte).toEqual([]);
    expect(nrs(r.lv)).toEqual(['011202A', '011202B', '011202C', '011240']);
    expect(posBy(r.lv, '011202B').zz).toBe('01');
  });

  it('behält eigene Änderungen an Positionen, deren Gruppe fremd gelöscht wurde', () => {
    const basis = importOnlv(fixture);
    const meins = klon(basis), fremd = klon(basis);
    posBy(meins, '033301A').menge = '77.00';
    fremd.leistungsgruppen.splice(1, 1);
    const r = zusammenfuehren(basis, meins, fremd);
    expect(posBy(r.lv, '033301A').menge).toBe('77.00');
    expect(r.konflikte.map((k) => k.grund)).toContain('fremd-geloescht');
  });
});

describe('Schemaversionen', () => {
  it.each(['2021-03-01', '2009-06-01'])('liest und schreibt ONLV %s ohne Präfix und schreibt sie nach A 2063:2021', (ns) => {
    const v = fixture.replace(/2015-07-15/g, ns).replace(/ xmlns:on="[^"]*"/, '').replace(/<(\/?)on:/g, '<$1');
    const lv = importOnlv(v);
    expect(nrs(lv)).toEqual(['011202A', '011202B', '011240', '033301A']);
    const out = exportOnlv(lv);
    // Ausgabe immer nach der aktuellen ÖNORM A 2063:2021
    expect(out).toContain('<onlv xmlns="http://www.oenorm.at/schema/A2063/2021-03-01"');
    expect(out).not.toContain('<on:');
    expect(nrs(importOnlv(out))).toEqual(nrs(lv));
  });
});
