import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileBimRepository, PgBimRepository } from '../src/bim-repository.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-bim-'));
const db = await openDb('memory');
afterAll(() => { rmSync(dir, { recursive: true, force: true }); return db.close(); });
const onlv = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'), 'utf8');
const ifc = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.ifc'));

describe.each([
  ['Dateiablage', () => { const r = new FileLvRepository(join(dir, 'lvs')); return { repo: r, projekte: new FileProjektRepository(join(dir, 'p.json'), r), bim: new FileBimRepository(join(dir, 'bim')) }; }],
  ['Datenbank', () => ({ repo: new PgLvRepository(db), projekte: new PgProjektRepository(db), bim: new PgBimRepository(db) })],
])('BIM-Modelle (%s)', (_, mk) => {
  it('liest IFC ein, liefert Bauteile und Excel, löscht mit dem LV', async () => {
    const app = await buildApp(mk());
    const oct = { 'content-type': 'application/octet-stream' };
    const { lv } = (await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.onlv', payload: onlv, headers: oct })).json();
    const r = await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=haus.ifc`, payload: ifc, headers: oct });
    expect(r.statusCode).toBe(200);
    const info = r.json();
    expect(info).toMatchObject({ dateiname: 'haus.ifc', schema: 'IFC4', anzahlElemente: 4 });
    expect(info.elemente).toBeUndefined();
    const m = (await app.inject(`/api/lvs/${lv.id}/bim/${info.id}`)).json();
    expect(m.elemente).toHaveLength(4);
    const netz = (await app.inject(`/api/lvs/${lv.id}/bim/${info.id}/netz`)).json();
    expect(netz.teile).toHaveLength(3);
    expect((await app.inject(`/api/lvs/${lv.id}/bim/unbekannt/netz`)).statusCode).toBe(404);
    const x = await app.inject(`/api/lvs/${lv.id}/bim/${info.id}/xlsx`);
    expect(x.headers['content-disposition']).toContain('BIM-Mengen');
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=x.ifc`, payload: Buffer.from('kein ifc'), headers: oct })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=x.ifczip`, payload: Buffer.from('PK..'), headers: oct })).json().fehler).toContain('ZIP');
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=x.ifcxml`, payload: Buffer.from('<x/>'), headers: oct })).json().fehler).toContain('IFC-XML');
    const zip = Buffer.from(zipSync({ 'leer.txt': new Uint8Array([1]) }));
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=y.ifczip`, payload: zip, headers: oct })).json().fehler).toContain('keine IFC-Datei');
    const iz = await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=haus.ifczip`, payload: Buffer.from(zipSync({ 'Modell/haus.ifc': new Uint8Array(ifc) })), headers: oct });
    expect(iz.json()).toMatchObject({ dateiname: 'haus.ifc', anzahlElemente: 4 });
    await app.inject({ method: 'DELETE', url: `/api/lvs/${lv.id}/bim/${iz.json().id}` });
    expect((await app.inject({ method: 'DELETE', url: `/api/lvs/${lv.id}/bim/${info.id}` })).statusCode).toBe(204);
    expect((await app.inject(`/api/lvs/${lv.id}/bim/${info.id}`)).statusCode).toBe(404);
    const zweit = (await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/bim?dateiname=haus.ifc`, payload: ifc, headers: oct })).json();
    await app.inject({ method: 'DELETE', url: `/api/lvs/${lv.id}` });
    expect((await app.inject(`/api/lvs/${lv.id}/bim/${zweit.id}`)).statusCode).toBe(404);
  });
});
