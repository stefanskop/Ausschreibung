import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';

const onlv = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'));
const db = await openDb('memory');
afterAll(() => db.close());
const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-p-'));
const fileRepo = new FileLvRepository(join(dir, 'lvs'));

for (const [name, mk] of [
  ['PostgreSQL/PGlite', async () => buildApp({ repo: new PgLvRepository(db), projekte: new PgProjektRepository(db) })],
  ['Dateiablage', async () => buildApp({ repo: fileRepo, projekte: new FileProjektRepository(join(dir, 'projekte.json'), fileRepo) })],
] as const) {
  describe(`Projekte (${name})`, async () => {
    const app: FastifyInstance = await mk();
    let pid = '';
    let lvId = '';

    it('legt Projekte an und prüft Pflichtfelder', async () => {
      expect((await app.inject({ method: 'POST', url: '/api/projekte', payload: { name: ' ' } })).statusCode).toBe(400);
      const r = await app.inject({ method: 'POST', url: '/api/projekte', payload: { nummer: '2026-01', name: 'Wohnanlage Musterstraße', ort: 'Linz' } });
      expect(r.statusCode).toBe(201);
      pid = r.json().id;
      const patch = await app.inject({ method: 'PATCH', url: `/api/projekte/${pid}`, payload: { bauherr: 'Muster GmbH' } });
      expect(patch.json()).toMatchObject({ name: 'Wohnanlage Musterstraße', bauherr: 'Muster GmbH', ort: 'Linz' });
    });

    it('ordnet importierte und neue LVs dem Projekt zu und filtert', async () => {
      const imp = await app.inject({ method: 'POST', url: `/api/lvs/import?dateiname=a.onlv&projekt=${pid}`, payload: onlv, headers: { 'content-type': 'application/octet-stream' } });
      lvId = imp.json().lv.id;
      await app.inject({ method: 'POST', url: '/api/lvs', payload: { lvBezeichnung: 'ohne Projekt' } });
      const unbekannt = await app.inject({ method: 'POST', url: '/api/lvs', payload: { lvBezeichnung: 'x', projektId: 'gibtsnicht' } });
      expect(unbekannt.json().lv.projektId).toBeUndefined();
      const imProjekt = (await app.inject(`/api/lvs?projekt=${pid}`)).json();
      expect(imProjekt.map((l: { id: string }) => l.id)).toEqual([lvId]);
      expect((await app.inject('/api/lvs?projekt=')).json()).toHaveLength(2);
      expect((await app.inject('/api/lvs')).json()).toHaveLength(3);
    });

    it('LV bleibt beim Entfernen des Projekts erhalten', async () => {
      expect((await app.inject({ method: 'DELETE', url: `/api/projekte/${pid}` })).statusCode).toBe(204);
      expect((await app.inject('/api/projekte')).json()).toHaveLength(0);
      const lv = (await app.inject(`/api/lvs/${lvId}`)).json().lv;
      expect(lv.projektId).toBeUndefined();
      expect((await app.inject('/api/lvs?projekt=')).json()).toHaveLength(3);
    });

    it('exportiert als ONLB und erstellt eigene Leistungsbücher', async () => {
      const onlb = await app.inject(`/api/lvs/${lvId}/export/onlb`);
      expect(onlb.statusCode).toBe(200);
      expect(onlb.body).toContain('<onlb');
      expect(onlb.body).not.toContain('lvmenge');
      expect((await app.inject({ method: 'POST', url: `/api/lvs/${lvId}/als-leistungsbuch`, payload: { kennung: 'zu lang!', bezeichnung: 'x' } })).statusCode).toBe(400);
      const lb = await app.inject({ method: 'POST', url: `/api/lvs/${lvId}/als-leistungsbuch`, payload: { kennung: 'skb', bezeichnung: 'Eigene Texte' } });
      expect(lb.statusCode).toBe(201);
      expect(lb.json().lv).toMatchObject({ art: 'leistungsbuch', kenndaten: { lvCode: 'LB-SKB' } });
      expect((await app.inject('/api/lvs?art=leistungsbuch')).json()).toHaveLength(1);
    });
  });
}
