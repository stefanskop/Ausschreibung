import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileLvRepository } from '../src/repository.js';
import { FileStammdatenRepository } from '../src/stammdaten-repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-sd-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const bin = { 'content-type': 'application/octet-stream' };

describe('Stammdaten über die API', async () => {
  const app = await buildApp({ repo: new FileLvRepository(join(dir, 'lv')), stammdaten: new FileStammdatenRepository(join(dir, 'sd')) });

  it('liest DATANORM ein, sucht Artikel und verwaltet Betriebsmittel', async () => {
    const datanorm = Buffer.from('A;N;1001;00;Hochlochziegel;Planziegel;1;2;Stk;12550;R1;WG10;\r\nA;N;1002;00;M\x94rtel;;2;0;Sack;890;R2;WG20;\r\n', 'latin1');
    const imp = await app.inject({ method: 'POST', url: '/api/stammdaten/preisliste/import?dateiname=lief.001', payload: datanorm, headers: bin });
    expect(imp.statusCode).toBe(201);
    const id = imp.json().id as string;
    expect(imp.json().anzahl).toBe(2);
    const liste = (await app.inject('/api/stammdaten/preisliste')).json();
    expect(liste[0].artikel).toBeUndefined();
    const s = (await app.inject(`/api/stammdaten/preisliste/${id}/suche?q=m%C3%B6rtel`)).json();
    expect(s.map((a: { nr: string }) => a.nr)).toEqual(['1002']);
    const bm = { id: 'bm1', art: 'material', bezeichnung: 'Ziegel', preis: '1.20', preislisteId: id, artikelNr: '1001' };
    expect((await app.inject({ method: 'PUT', url: '/api/stammdaten/betriebsmittel/bm1', payload: bm })).statusCode).toBe(200);
    expect((await app.inject('/api/stammdaten/betriebsmittel')).json()).toHaveLength(1);
    expect((await app.inject('/api/stammdaten/unbekannt')).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/stammdaten/betriebsmittel/bm1' })).statusCode).toBe(204);
    expect((await app.inject('/api/stammdaten/betriebsmittel')).json()).toHaveLength(0);
  });

  it('speichert K3-Sätze und gibt sie als Excel aus', async () => {
    const { neuerK3Satz } = await import('@ausschreibung/core');
    const k3 = { ...neuerK3Satz('Hochbau 2027'), id: 'k3a' };
    expect((await app.inject({ method: 'PUT', url: '/api/stammdaten/k3satz/k3a', payload: k3 })).statusCode).toBe(200);
    const x = await app.inject('/api/stammdaten/k3satz/k3a/xlsx');
    expect(x.statusCode).toBe(200);
    expect(x.rawPayload.subarray(0, 2).toString()).toBe('PK');
    expect((await app.inject('/api/stammdaten/k3satz/fehlt/xlsx')).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: '/api/stammdaten/lohntafel/lt1', payload: { name: 'KV', gruppen: [] } })).statusCode).toBe(200);
  });
});

describe('Unternehmerseite über die API', async () => {
  const { readFileSync } = await import('node:fs');
  const app = await buildApp({ repo: new FileLvRepository(join(dir, 'lv2')) });
  it('liefert Angebotsbuch und Auswertungen', async () => {
    const onlv = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'));
    const imp = (await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=a.onlv', payload: onlv, headers: bin })).json();
    const s = imp as { lv: Record<string, unknown>; version: number };
    s.lv.angebot = { status: 'abgegeben', nr: 'A-1', abgabeAm: '2026-12-01' };
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${s.lv.id}`, payload: { lv: s.lv, version: s.version } })).statusCode).toBe(200);
    const buch = (await app.inject('/api/angebotsbuch')).json();
    expect(buch).toHaveLength(1);
    expect(buch[0]).toMatchObject({ nr: 'A-1', status: 'abgegeben' });
    expect((await app.inject('/api/angebotsbuch/xlsx')).statusCode).toBe(200);
    s.lv.angebot = { status: 'abgegeben', nr: 'A-1', abgabeAm: '2026-12-01', bindefrist: '2027-02-01' };
    s.lv.abrechnung = { rechnungen: [], regie: [], nachtraege: [], haftbriefe: [{ id: 'hb1', art: 'haftruecklass', bank: 'Bank A', betrag: '5000', gueltigBis: '2029-01-05' }] };
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${s.lv.id}`, payload: { lv: s.lv, version: s.version + 1 } })).statusCode).toBe(200);
    const kal = await app.inject('/api/angebotsbuch/ics');
    expect((await app.inject(`/api/lvs/${s.lv.id}/export/liste-pdf?art=falsch`)).statusCode).toBe(400);
    expect((await app.inject(`/api/lvs/${s.lv.id}/export/tarifrechnung-pdf?r=fehlt`)).statusCode).toBe(404);
    expect(kal.headers['content-type']).toContain('text/calendar');
    expect(kal.body).toContain('DTSTART;VALUE=DATE:20270201');
    expect((await app.inject('/api/haftbriefe')).json()[0]).toMatchObject({ status: 'aktiv', haftbrief: { id: 'hb1' } });
    expect((await app.inject('/api/haftbriefe/ics?erinnerung=14')).body).toContain('TRIGGER:-P14D');
    for (const f of ['nu-preisspiegel-xlsx', 'stundenvorgabe-xlsx', 'controlling-xlsx', 'vorgabe-lv-pdf', 'vorgabescheine-pdf', 'deckungsbeitrag-xlsx', 'liste-pdf?art=luecken', 'liste-pdf?art=schutt', 'tarifstatistik-xlsx']) expect((await app.inject(`/api/lvs/${s.lv.id}/export/${f}`)).statusCode).toBe(200);
  });
});
