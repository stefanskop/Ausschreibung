import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';
import { FileStammdatenRepository } from '../src/stammdaten-repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-v-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fixture = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'), 'utf8');

describe('Versionsverwaltung (API)', async () => {
  const repo = new FileLvRepository(join(dir, 'lvs'));
  const app = await buildApp({ repo, projekte: new FileProjektRepository(join(dir, 'projekte.json'), repo), stammdaten: new FileStammdatenRepository(join(dir, 'stamm')) });

  it('Kopieren lässt Stand und Liste unverändert, Wiederherstellen sichert den aktuellen Stand vorher', async () => {
    const imp = (await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.onlv', payload: fixture, headers: { 'content-type': 'application/octet-stream' } })).json();
    const id = imp.lv.id;
    const put = async (bez: string) => {
      const s = (await app.inject({ method: 'GET', url: `/api/lvs/${id}` })).json();
      s.lv.kenndaten.lvBezeichnung = bez;
      return (await app.inject({ method: 'PUT', url: `/api/lvs/${id}`, payload: { lv: s.lv, version: s.version } })).json();
    };
    await put('Stand V1');
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${id}/versionen`, payload: { bezeichnung: 'V1' } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${id}/versionen`, payload: { bezeichnung: 'v1' } })).statusCode).toBe(409);
    await put('Stand V2');
    await app.inject({ method: 'POST', url: `/api/lvs/${id}/versionen`, payload: { bezeichnung: 'V2' } });
    await put('Stand A');
    const liste = (await app.inject({ method: 'GET', url: `/api/lvs/${id}/versionen` })).json() as { id: string; bezeichnung: string }[];
    expect(liste.map((v) => v.bezeichnung)).toEqual(['V1', 'V2']);
    const v1 = liste[0]!.id;

    const kopie = (await app.inject({ method: 'POST', url: `/api/lvs/${id}/versionen/${v1}/kopieren` })).json();
    expect(kopie.lv.id).not.toBe(id);
    expect(kopie.lv.kenndaten.lvBezeichnung).toBe('Stand V1 (Version V1)');
    expect((await app.inject({ method: 'GET', url: `/api/lvs/${id}` })).json().lv.kenndaten.lvBezeichnung).toBe('Stand A');
    expect((await app.inject({ method: 'GET', url: `/api/lvs/${id}/versionen` })).json()).toHaveLength(2);

    const w = await app.inject({ method: 'POST', url: `/api/lvs/${id}/versionen/${v1}/wiederherstellen` });
    expect(w.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/lvs/${id}` })).json().lv.kenndaten.lvBezeichnung).toBe('Stand V1');
    const nachher = (await app.inject({ method: 'GET', url: `/api/lvs/${id}/versionen` })).json() as { bezeichnung: string }[];
    expect(nachher).toHaveLength(3); // 2 + 1
    expect(nachher[2]!.bezeichnung).toMatch(/^Vor Wiederherstellung/);
  });
});

describe('E-Rechnung Übertragungsdialog (API)', async () => {
  const repo = new FileLvRepository(join(dir, 'lvs2'));
  const app = await buildApp({ repo, projekte: new FileProjektRepository(join(dir, 'projekte2.json'), repo) });
  it('übernimmt Änderungen nur für die Ausgabe', async () => {
    const imp = (await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.onlv', payload: fixture, headers: { 'content-type': 'application/octet-stream' } })).json();
    const lv = imp.lv;
    lv.abrechnung = { rechnungen: [{ id: 'r1', nr: 1, art: 'teil', status: 'eingereicht', mengen: { '011202B': { eingereicht: '1' } } }], regie: [], nachtraege: [] };
    await app.inject({ method: 'PUT', url: `/api/lvs/${lv.id}`, payload: { lv, version: imp.version } });
    const r = await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/erechnung`, payload: {
      nr: 1, rechnungsnummer: '2026-03', rechnungsdatum: '2026-11-18',
      steller: { name: 'Firma A', strasse: 'Musterweg 1', plz: '4020', ort: 'Linz', land: 'AT', uid: 'ATU12345678' },
      empfaenger: { name: 'Firma B', plz: '1010', ort: 'Wien', kundennummer: 'ERB01' }, iban: 'AT611904300234573201',
    } });
    expect(r.statusCode).toBe(200);
    const xml = r.body;
    expect(xml).toContain('<InvoiceNumber>2026-03</InvoiceNumber>');
    expect(xml).toContain('<InvoiceDate>2026-11-18</InvoiceDate>');
    expect(xml).toContain('<Name>Firma A</Name>');
    expect(xml).toMatch(/<\/Address><BillersInvoiceRecipientID>ERB01<\/BillersInvoiceRecipientID><\/InvoiceRecipient>/);
    expect(xml).toContain('<IBAN>AT611904300234573201</IBAN>');
    // Projektdaten unverändert
    expect((await app.inject({ method: 'GET', url: `/api/lvs/${lv.id}` })).json().lv.abrechnung.rechnungsangaben).toBeUndefined();
  });
});
