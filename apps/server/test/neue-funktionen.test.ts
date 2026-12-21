import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Leistungsverzeichnis } from '@ausschreibung/core';
import { buildApp } from '../src/app.js';
import { FileBimRepository, PgBimRepository } from '../src/bim-repository.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-neu-'));
const db = await openDb('memory');
afterAll(() => { rmSync(dir, { recursive: true, force: true }); return db.close(); });
const fixtures = join(__dirname, '../../../packages/core/test/fixtures');
const onlv = readFileSync(join(fixtures, 'beispiel.onlv'), 'utf8');
const ifc = readFileSync(join(fixtures, 'beispiel.ifc'));
const oct = { 'content-type': 'application/octet-stream' };

const post = async (app: FastifyInstance, url: string, payload: object) => { const r = await app.inject({ method: 'POST', url, payload }); return { status: r.statusCode, ...r.json() }; };
const put = async (app: FastifyInstance, lv: Leistungsverzeichnis, version: number) => { const r = await app.inject({ method: 'PUT', url: `/api/lvs/${lv.id}`, payload: { lv, version } }); expect(r.statusCode).toBe(200); return r.json(); };
const einlesen = async (app: FastifyInstance, projekt: string) => (await app.inject({ method: 'POST', url: `/api/lvs/import?dateiname=lv.onlv&projekt=${projekt}`, payload: onlv, headers: oct })).json() as { lv: Leistungsverzeichnis; version: number };
const projekt = async (app: FastifyInstance, name: string) => (await post(app, '/api/projekte', { name })).id as string;

const vergabe = (): NonNullable<Leistungsverzeichnis['vergabe']> => ({
  bieter: [{ id: 'a', name: 'Alpha', angebotsdatum: '2024-01-15' }, { id: 'b', name: 'Beta', angebotsdatum: '2024-01-15' }],
  angebote: [
    { id: 'x', bieterId: 'a', preise: { '011202B': { ep: '100.00' }, '033301A1': { ep: '80.00' } } },
    { id: 'y', bieterId: 'b', preise: { '011202B': { ep: '120.00' }, '033301A1': { ep: '60.00' } } },
  ],
}) as NonNullable<Leistungsverzeichnis['vergabe']>;

describe.each([
  ['Dateiablage', () => { const r = new FileLvRepository(join(dir, 'lvs')); return { repo: r, projekte: new FileProjektRepository(join(dir, 'p.json'), r), bim: new FileBimRepository(join(dir, 'bim')) }; }],
  ['Datenbank', () => ({ repo: new PgLvRepository(db), projekte: new PgProjektRepository(db), bim: new PgBimRepository(db) })],
])('Teilvergabe, Vergabeeinheiten, Preisspeicher und Modellabrechnung (%s)', (_, mk) => {
  it('erteilt Teilaufträge je Leistungsgruppe und nimmt das BIM-Modell in den Auftrag mit', async () => {
    const app = await buildApp(mk());
    const { lv, version } = await einlesen(app, await projekt(app, 'Teilvergabe'));
    const info = (await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=haus.ifc`, payload: ifc, headers: oct })).json();
    lv.vergabe = vergabe();
    lv.bim = { modelle: [info], regeln: [{ id: 'r1', modellId: info.id, position: '011202B', filter: {}, menge: 'Volumen', gruppierung: 'summe' }] };
    await put(app, lv, version);
    const a = await post(app, `/api/lvs/${lv.id}/auftrag`, { bieterId: 'a', lgs: ['01'] });
    expect(a.status).toBe(201);
    expect(a.lv.auftragLgs).toEqual(['01']);
    expect(a.lv.leistungsgruppen.map((l: { nr: string }) => l.nr)).not.toContain('03');
    // eigenes Modell im Auftrag: auch nach dem Entfernen aus der Ausschreibung noch da
    const mid = a.lv.bim.modelle[0].id;
    expect(mid).not.toBe(info.id);
    expect(a.lv.bim.regeln[0].modellId).toBe(mid);
    await app.inject({ method: 'DELETE', url: `/api/lvs/${lv.id}/bim/${info.id}` });
    expect((await app.inject(`/api/lvs/${a.lv.id}/bim/${mid}`)).json().elemente).toHaveLength(4);
    expect((await app.inject(`/api/lvs/${a.lv.id}/bim/${mid}/netz`)).json().teile).toHaveLength(3);
    const liste = (await app.inject('/api/lvs')).json() as { id: string; auftragLgs?: string[]; auftragBieterId?: string }[];
    expect(liste.find((l) => l.id === a.lv.id)).toMatchObject({ auftragLgs: ['01'], auftragBieterId: 'a' });
    const falsch = await post(app, `/api/lvs/${lv.id}/auftrag`, { bieterId: 'a', lgs: ['77'] });
    expect(falsch.status).toBe(400);
  });

  it('erstellt je Vergabeeinheit genau ein Ausschreibungs-LV', async () => {
    const app = await buildApp(mk());
    const { lv, version } = await einlesen(app, await projekt(app, 'Vergabeeinheiten'));
    lv.vergabeeinheiten = [{ id: 've1', nr: 'VE 01', bezeichnung: 'Baumeister', lgs: ['03'], budget: '10000' }];
    await put(app, lv, version);
    const r = await post(app, `/api/lvs/${lv.id}/vergabeeinheiten/ve1/lv`, {});
    expect(r.status).toBe(201);
    expect(r.lv.vergabeeinheit).toMatchObject({ gesamtLvId: lv.id, einheitId: 've1' });
    expect((await post(app, `/api/lvs/${lv.id}/vergabeeinheiten/ve1/lv`, {})).status).toBe(409);
    expect((await post(app, `/api/lvs/${lv.id}/vergabeeinheiten/gibtsnicht/lv`, {})).status).toBe(400);
    const stand = (await app.inject(`/api/lvs/${lv.id}/vergabeeinheiten`)).json();
    expect(JSON.stringify(stand)).toContain('VE 01');
  });

  it('gibt Aufklärungsschreiben und Kostensplit aus', async () => {
    const app = await buildApp(mk());
    const { lv, version } = await einlesen(app, await projekt(app, 'Ausgaben'));
    lv.vergabe = { ...vergabe(), vertiefte: { a: { punkte: [{ schluessel: '033301A1', grund: 'hoch', frage: 'Bitte erläutern Sie den Preis.' }] } } };
    await put(app, lv, version);
    const pdf = await app.inject(`/api/lvs/${lv.id}/export/aufklaerung-pdf?bieter=a`);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect((await app.inject(`/api/lvs/${lv.id}/export/aufklaerung-docx?bieter=a`)).rawPayload.subarray(0, 2).toString()).toBe('PK');
    expect((await app.inject(`/api/lvs/${lv.id}/export/aufklaerung-pdf?bieter=b`)).statusCode).toBe(400);

    const a = await post(app, `/api/lvs/${lv.id}/auftrag`, { bieterId: 'a' });
    a.lv.abrechnung = {
      rechnungen: [{ id: 'r1', nr: 1, art: 'teil', status: 'geprueft', mengen: { '033301A1': { eingereicht: '50', geprueft: '40' } } }], regie: [], nachtraege: [],
      kostensplit: { traeger: [{ id: 't1', nr: '1', bezeichnung: 'Gemeinde', prozent: '60' }, { id: 't2', nr: '2', bezeichnung: 'Verband', prozent: '40' }] },
    };
    await put(app, a.lv, a.version);
    expect((await app.inject(`/api/lvs/${a.lv.id}/export/kostensplit-pdf?nr=1`)).rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect((await app.inject(`/api/lvs/${a.lv.id}/export/kostensplit-xlsx`)).rawPayload.subarray(0, 2).toString()).toBe('PK');
  });
});

describe('Preisspeicher mit Preisstand', () => {
  it('rechnet Preise anderer Projekte mit einem Index um', async () => {
    const repo = new FileLvRepository(join(dir, 'preise'));
    const app = await buildApp({ repo, projekte: new FileProjektRepository(join(dir, 'pp.json'), repo) });
    const idx = await app.inject({ method: 'PUT', url: '/api/stammdaten/preisindex/pix1', payload: { id: 'pix1', name: 'Test (2020 = 100)', werte: { '2024-01': '100', '2025-01': '110' } } });
    expect(idx.statusCode).toBeLessThan(300);
    const alt = await einlesen(app, await projekt(app, 'Alt'));
    alt.lv.vergabe = vergabe();
    await put(app, alt.lv, alt.version);
    const neu = await einlesen(app, await projekt(app, 'Neu'));
    const abfrage = async (e: object) => (await app.inject(`/api/lvs/${neu.lv.id}/preise?einstellung=${encodeURIComponent(JSON.stringify(e))}`)).json();
    const ohne = JSON.stringify(await abfrage({ stichtag: '2025-02-01' }));
    const mit = JSON.stringify(await abfrage({ indexId: 'pix1', stichtag: '2025-02-01' }));
    expect(ohne).toContain('"100.00"');
    expect(mit).toContain('"110.00"');
    expect((await app.inject(`/api/lvs/${neu.lv.id}/preise?einstellung=kaputt`)).statusCode).toBe(400);
  });
});
