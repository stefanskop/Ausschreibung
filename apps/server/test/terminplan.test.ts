import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-tp-'));
const db = await openDb('memory');
afterAll(() => { rmSync(dir, { recursive: true, force: true }); return db.close(); });

const tp = { beginn: '2027-03-01', vorgaenge: [{ id: 'a', name: 'Aushub', dauer: 5, abhaengigkeiten: [] }] };

describe.each([
  ['Dateiablage', () => { const r = new FileLvRepository(join(dir, 'lvs')); return { repo: r, projekte: new FileProjektRepository(join(dir, 'p.json'), r) }; }],
  ['Datenbank', () => { const r = new PgLvRepository(db); return { repo: r, projekte: new PgProjektRepository(db) }; }],
])('Projektmodule (%s)', (_, mk) => {
  it('speichert Terminplan getrennt von der Projektliste und gibt ihn als PDF aus', async () => {
    const app = await buildApp(mk());
    const p = (await app.inject({ method: 'POST', url: '/api/projekte', payload: { name: 'Schule' } })).json();
    expect((await app.inject(`/api/projekte/${p.id}/terminplan.pdf`)).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: `/api/projekte/${p.id}/modul/unbekannt`, payload: {} })).statusCode).toBe(404);
    const r = await app.inject({ method: 'PUT', url: `/api/projekte/${p.id}/modul/terminplan`, payload: tp });
    expect(r.statusCode).toBe(200);
    // Projektdaten ändern lässt den Terminplan unberührt
    await app.inject({ method: 'PATCH', url: `/api/projekte/${p.id}`, payload: { ort: 'Graz' } });
    const voll = (await app.inject(`/api/projekte/${p.id}`)).json();
    expect(voll.terminplan).toEqual(tp);
    expect(voll.ort).toBe('Graz');
    const liste = (await app.inject('/api/projekte')).json();
    expect(liste[0].terminplan).toBeUndefined();
    const pdf = await app.inject(`/api/projekte/${p.id}/terminplan.pdf`);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.headers['content-disposition']).toContain('Terminplan');
  });
});
