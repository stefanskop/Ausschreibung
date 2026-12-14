import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileLvRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-onre-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const bin = { 'content-type': 'application/octet-stream' };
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

describe('ONRE über die API', async () => {
  const app = await buildApp({ repo: new FileLvRepository(dir) });

  it('importiert eine Abrechnungsdatei als LV und exportiert die Rechnung wieder', async () => {
    const imp = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=Test%202.TR.onre', payload: Buffer.from(ONRE), headers: bin });
    expect(imp.statusCode).toBe(201);
    const lv = imp.json().lv;
    expect(lv.abrechnung.rechnungen[0].nr).toBe(2);
    const x = await app.inject(`/api/lvs/${lv.id}/export/onre?nr=2`);
    expect(x.statusCode).toBe(200);
    expect(x.headers['content-disposition']).toContain('.onre');
    expect(x.body).toContain('<mengenberechnung>');
    expect((await app.inject(`/api/lvs/${lv.id}/export/onre?nr=9`)).statusCode).toBe(404);
    const l = await app.inject({ method: 'POST', url: '/api/werkzeuge/onre-lesen', payload: Buffer.from(x.body), headers: bin });
    expect(l.statusCode).toBe(200);
    expect(l.json().positionen).toHaveLength(2);
  });
});
