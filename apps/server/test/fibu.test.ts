import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-fibu-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fixture = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'), 'utf8');

describe('FIBU-Sammeldatei (API)', async () => {
  const repo = new FileLvRepository(join(dir, 'lvs'));
  const datei = join(dir, 'fibu', 'Rechnungen.xml');
  const app = await buildApp({ repo, projekte: new FileProjektRepository(join(dir, 'projekte.json'), repo), fibuDatei: datei });

  it('Nummernvergabe, Export, doppelte Nummer und Ausschluss bereits verwalteter Rechnungen', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/fibu' })).json()).toMatchObject({ aktiv: true, rechnungsnummer: '', offen: [] });
    const st = (await app.inject({ method: 'PUT', url: '/api/fibu/einstellung', payload: { rechnungsnummer: 'AR-0000', maske: '   XXXX' } })).json();
    expect(st).toMatchObject({ rechnungsnummer: 'AR-0000', naechste: 'AR-0001' });

    const imp = (await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.onlv', payload: fixture, headers: { 'content-type': 'application/octet-stream' } })).json();
    const s = (await app.inject({ method: 'GET', url: `/api/lvs/${imp.lv.id}` })).json();
    s.lv.abrechnung = { rechnungen: [{ id: 'r1', nr: 1, art: 'teil', status: 'eingereicht', mengen: { '033301A1': { eingereicht: '10' } } }], regie: [], nachtraege: [], ustProzent: '20', deckungsruecklassProzent: '0' };
    for (const lg of s.lv.leistungsgruppen) for (const p of lg.positionen ?? []) p.einheitspreis = '10';
    await app.inject({ method: 'PUT', url: `/api/lvs/${imp.lv.id}`, payload: { lv: s.lv, version: s.version } });

    const ok = await app.inject({ method: 'POST', url: `/api/lvs/${imp.lv.id}/fibu`, payload: { nr: 1, rechnungsnummer: 'AR-0001' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ rechnungsnummer: 'AR-0001', naechste: 'AR-0002', offen: ['AR-0001'] });
    expect(readFileSync(datei, 'utf8')).toContain('<Rechnungsnummer>AR-0001</Rechnungsnummer>');
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${imp.lv.id}/fibu`, payload: { nr: 1, rechnungsnummer: 'AR-0001' } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${imp.lv.id}/fibu`, payload: { nr: 1 } })).statusCode).toBe(400);

    const s2 = (await app.inject({ method: 'GET', url: `/api/lvs/${imp.lv.id}` })).json();
    s2.lv.abrechnung.rechnungsverwaltung = { gestellt: [{ id: 'g', nr: 'AR-0002', brutto: '1' }], zahlungen: [] };
    await app.inject({ method: 'PUT', url: `/api/lvs/${imp.lv.id}`, payload: { lv: s2.lv, version: s2.version } });
    const verw = await app.inject({ method: 'POST', url: `/api/lvs/${imp.lv.id}/fibu`, payload: { nr: 1, rechnungsnummer: 'AR-0002' } });
    expect(verw.statusCode).toBe(409);
    expect(verw.json().fehler).toMatch(/Rechnungsverwaltung/);
    expect((await app.inject({ method: 'GET', url: '/api/fibu/datei' })).body).toContain('<Rechnungen Version="1.0">');
  });
});
