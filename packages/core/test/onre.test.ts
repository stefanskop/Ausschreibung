import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  abrechnungsstand, allePositionen, blattAuswerten, exportOnre, importOnlv, lvAusOnre, mengenNachZeitraum, onreLesen, onreUebernehmen,
  positionsSchluessel, rechnungAnlegen, type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

const ONRE = `<?xml version="1.0"?>
<onre xmlns="http://www.oenorm.at/schema/A2063/2015-07-15">
  <metadaten><dateiname>Test 2.TR.onre</dateiname><programmsystem>X</programmsystem></metadaten>
  <lvkenndaten><lvcode>1</lvcode><vorhaben>Testbau</vorhaben><lvbezeichnung>Dach</lvbezeichnung>
    <preisanteilmodell><preisanteile><preisanteilbez><preisanteil1bez>Lohn</preisanteil1bez><preisanteil2bez>Sonstiges</preisanteil2bez></preisanteilbez></preisanteile></preisanteilmodell>
    <wkz>EUR</wkz><auftragcode>01</auftragcode></lvkenndaten>
  <abschlagsrechnung nr="2">
    <rechnungsnummer>2</rechnungsnummer><rechnungsdatum>2025-07-31</rechnungsdatum>
    <leistungsteiltabelle><leistungsteil nr="1"><bezeichnung>LT</bezeichnung></leistungsteil></leistungsteiltabelle>
    <mengenberechnung>
      <ambl nr="2.TR-A"><bezeichnung>Aufmaß Dach</bezeichnung>
        <p><posnr><lg>02</lg><ulg>21</ulg><gtnr>55</gtnr><ftnr>O</ftnr></posnr><stichwort>Abbruch</stichwort><eh>m²</eh><lz>2025-07</lz><akz/>
          <berechnung><k>Dach Nord</k><a><rechenansatz>41,04+53,17</rechenansatz><ergebnis>94.210</ergebnis></a>
            <a><rechenansatz>10 'Gaube'</rechenansatz><ergebnis>10.000</ergebnis></a></berechnung><ergebnis>104.210</ergebnis></p>
      </ambl>
    </mengenberechnung>
    <rechnungsbetraege><gliederung-lg><lg-liste>
      <lg nr="02"><lg-eigenschaften><stichwort>Abbruch</stichwort></lg-eigenschaften><ulg-liste>
        <ulg nr="21"><ulg-eigenschaften><stichwort>Dach</stichwort></ulg-eigenschaften><positionen>
          <grundtextnr nr="55">
            <folgeposition ftnr="O" mfv=""><pos-eigenschaften><stichwort>Abbruch</stichwort><einheit>m²</einheit>
              <preis><preisanteil1>32.78</preisanteil1><preisanteil2>10.93</preisanteil2><gesamt>43.71</gesamt></preis><leistungsteil>1</leistungsteil></pos-eigenschaften>
              <positionsergebnis><menge lz="2025-03" akz="">107.880</menge><menge lz="2025-07" akz="">104.210</menge></positionsergebnis></folgeposition>
          </grundtextnr>
          <grundtextnr nr="51">
            <ungeteilteposition mfv=""><pos-eigenschaften><stichwort>Material Regie</stichwort><einheit>VE</einheit>
              <preis><preisanteil1>0.00</preisanteil1><preisanteil2>1.18</preisanteil2><gesamt>1.18</gesamt></preis><leistungsteil>1</leistungsteil></pos-eigenschaften>
              <positionsergebnis><menge lz="2025-07" akz="">2045.000</menge></positionsergebnis></ungeteilteposition>
          </grundtextnr>
        </positionen><ulg-summe/></ulg>
      </ulg-liste><lg-summe/></lg>
    </lg-liste></gliederung-lg>
    <gesamtleistungssumme><summe><gesamt>11683.62</gesamt></summe><nachlass><summe-prozent>-10.00</summe-prozent></nachlass><summe-inkl-na><gesamt>10515.26</gesamt></summe-inkl-na></gesamtleistungssumme>
    </rechnungsbetraege>
  </abschlagsrechnung>
</onre>`;

describe('ONRE', () => {
  it('liest eine Abrechnungsdatei und legt ein LV mit Rechnung an', () => {
    const d = onreLesen(ONRE);
    expect(d).toMatchObject({ art: 'teil', nr: 2, datum: '2025-07-31', nachlassProzent: '10.00', summeInklNachlass: '10515.26' });
    expect(d.positionen.map((p) => [p.key, p.menge])).toEqual([['022155O', '212.090'], ['022151', '2045.000']]);
    const { lv, uebernahme } = lvAusOnre(d);
    expect(uebernahme).toMatchObject({ uebernommen: 2, unbekannt: [], blaetter: 1 });
    expect(lv.leistungsgruppen[0]!.ueberschrift).toBe('Abbruch');
    const r = lv.abrechnung!.rechnungen[0]!;
    expect(r).toMatchObject({ nr: 2, leistungBis: '2025-07-31', status: 'eingereicht' });
    // 212,09 × 43,71 = 9270,45; 2045 × 1,18 = 2413,10 → 11683,55 − 1168,36
    const st = abrechnungsstand(lv);
    expect(st.rechnungen[0]!.gesamtleistung).toBe('10515.19');
    const b = lv.abrechnung!.aufmassblaetter![0]!;
    expect(blattAuswerten(lv, b).positionen['022155O']!.original).toBe('104.210');
    expect(b.zeilen[0]!.text).toBe('Dach Nord');

    const x = exportOnre(lv, 2);
    expect(x).toContain('<menge lz="2025-03" akz="">107.880</menge>');
    expect(x).toContain('<ungeteilteposition mfv="">');
    expect(x).toContain('<summe-prozent>-10.00</summe-prozent>');
    const d2 = onreLesen(x);
    expect(d2.positionen.map((p) => p.menge)).toEqual(['212.090', '2045.000']);
    expect(d2.summeInklNachlass).toBe('10515.19');
    expect(d2.blaetter[0]!.zeilen.map((z) => z.formel)).toEqual(['41,04+53,17', "10 'Gaube'"]);
  });

  it('übernimmt in ein bestehendes LV und teilt Mengen nach Rechnungen auf', () => {
    const lv: Leistungsverzeichnis = importOnlv(fixture);
    const ks = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);
    const key = positionsSchluessel(ks[0]!.nr, ks[0]!.pos.mfv);
    ks[0]!.pos.einheitspreis = '10';
    const r1 = rechnungAnlegen(lv); r1.leistungBis = '2025-01-31'; r1.mengen[key] = { eingereicht: '5' };
    const r2 = rechnungAnlegen(lv); r2.leistungBis = '2025-02-28'; r2.mengen[key] = { eingereicht: '8' };
    expect(mengenNachZeitraum(lv, r2, key)).toEqual([{ lz: '2025-01', menge: '5.000' }, { lz: '2025-02', menge: '3.000' }]);
    const x = exportOnre(lv, 2);
    expect(x).toContain('<abschlagsrechnung nr="2">');
    // Rückimport in eine Kopie ohne Rechnungen
    const kopie = importOnlv(fixture);
    [...allePositionen(kopie)].filter((k) => k.pos.einheit !== undefined)[0]!.pos.einheitspreis = '10';
    const u = onreUebernehmen(kopie, onreLesen(x));
    expect(u.unbekannt).toEqual([]);
    expect(u.rechnung.mengen[key]!.eingereicht).toBe('8.000');
    expect(u.preisabweichungen).toEqual([]);
  });
});
