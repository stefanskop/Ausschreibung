import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { BenutzerService } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';

const onlv = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'));
const db = await openDb('memory');
afterAll(() => db.close());

const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const c = res.headers['set-cookie'];
  return String(Array.isArray(c) ? c[0] : c).split(';')[0]!;
};

describe('Rechte je Projekt', async () => {
  const app: FastifyInstance = await buildApp({ repo: new PgLvRepository(db), projekte: new PgProjektRepository(db), benutzer: new BenutzerService(db) });
  let admin = '';
  let ma = '';
  let maId = '';
  let pA = '';
  let pB = '';
  let lvA = '';
  let lvB = '';
  const imp = (cookie: string, projekt?: string) =>
    app.inject({ method: 'POST', url: `/api/lvs/import?dateiname=b.onlv${projekt ? `&projekt=${projekt}` : ''}`, payload: onlv, headers: { cookie, 'content-type': 'application/octet-stream' } });

  it('Vorbereitung: zwei Projekte mit je einem LV, Mitarbeiter als Bearbeiter', async () => {
    admin = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'chef@example.org', name: 'Chef', passwort: 'geheim123' } }));
    pA = (await app.inject({ method: 'POST', url: '/api/projekte', headers: { cookie: admin }, payload: { name: 'Projekt A' } })).json().id;
    pB = (await app.inject({ method: 'POST', url: '/api/projekte', headers: { cookie: admin }, payload: { name: 'Projekt B' } })).json().id;
    lvA = (await imp(admin, pA)).json().lv.id;
    lvB = (await imp(admin, pB)).json().lv.id;
    maId = (await app.inject({ method: 'POST', url: '/api/benutzer', headers: { cookie: admin }, payload: { email: 'ma@example.org', name: 'Mitarbeiter', rolle: 'bearbeiter', passwort: 'passwort1' } })).json().id;
    ma = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'ma@example.org', passwort: 'passwort1' } }));
    // Ohne Beschränkung sieht er alles
    expect((await app.inject({ url: '/api/projekte', headers: { cookie: ma } })).json()).toHaveLength(2);
  });

  it('nur Administratoren vergeben Projektrechte; unbekannte Projekte werden abgelehnt', async () => {
    expect((await app.inject({ method: 'PUT', url: `/api/benutzer/${maId}/projekte`, headers: { cookie: ma }, payload: { beschraenkt: true, rechte: {} } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: `/api/benutzer/${maId}/projekte`, headers: { cookie: admin }, payload: { beschraenkt: true, rechte: { p_gibtsnicht: 'leser' } } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: `/api/benutzer/${maId}/projekte`, headers: { cookie: admin }, payload: { beschraenkt: true, rechte: { [pA]: 'admin' } } })).statusCode).toBe(400);
    const r = await app.inject({ method: 'PUT', url: `/api/benutzer/${maId}/projekte`, headers: { cookie: admin }, payload: { beschraenkt: true, rechte: { [pA]: 'bearbeiter', [pB]: 'leser' } } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ projekteBeschraenkt: true, projektRechte: { [pA]: 'bearbeiter', [pB]: 'leser' } });
    const liste = (await app.inject({ url: '/api/benutzer', headers: { cookie: admin } })).json();
    expect(liste.find((b: { id: string }) => b.id === maId).projektRechte).toEqual({ [pA]: 'bearbeiter', [pB]: 'leser' });
  });

  it('Projekt-Leser: sieht und exportiert, ändert aber nichts', async () => {
    const { lv, version } = (await app.inject({ url: `/api/lvs/${lvB}`, headers: { cookie: ma } })).json();
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${lvB}`, headers: { cookie: ma }, payload: { lv, version } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PATCH', url: `/api/projekte/${pB}`, headers: { cookie: ma }, payload: { name: 'X' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/api/lvs/${lvB}/versionen`, headers: { cookie: ma }, payload: { bezeichnung: 'V1' } })).statusCode).toBe(403);
    expect((await imp(ma, pB)).statusCode).toBe(400);
    expect((await app.inject({ url: `/api/lvs/${lvB}/export/onlv`, headers: { cookie: ma } })).statusCode).toBe(200);
  });

  it('Projekt-Bearbeiter: ändert im freigegebenen Projekt, verschiebt aber nicht in fremde Projekte', async () => {
    const { lv, version } = (await app.inject({ url: `/api/lvs/${lvA}`, headers: { cookie: ma } })).json();
    const ok = await app.inject({ method: 'PUT', url: `/api/lvs/${lvA}`, headers: { cookie: ma }, payload: { lv, version } });
    expect(ok.statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${lvA}`, headers: { cookie: ma }, payload: { lv: { ...lv, projektId: pB }, version: ok.json().version } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${lvA}`, headers: { cookie: ma }, payload: { lv: { ...lv, projektId: undefined }, version: ok.json().version } })).statusCode).toBe(403);
    expect((await imp(ma, pA)).statusCode).toBe(201);
    expect((await imp(ma)).statusCode).toBe(400);
  });

  it('nicht freigegebene Projekte und LVs bleiben unsichtbar', async () => {
    await app.inject({ method: 'PUT', url: `/api/benutzer/${maId}/projekte`, headers: { cookie: admin }, payload: { beschraenkt: true, rechte: { [pA]: 'bearbeiter' } } });
    const projekte = (await app.inject({ url: '/api/projekte', headers: { cookie: ma } })).json();
    expect(projekte.map((p: { id: string }) => p.id)).toEqual([pA]);
    const lvs = (await app.inject({ url: '/api/lvs', headers: { cookie: ma } })).json();
    expect(lvs.every((l: { projektId: string }) => l.projektId === pA)).toBe(true);
    expect((await app.inject({ url: `/api/lvs/${lvB}`, headers: { cookie: ma } })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/projekte/${pB}`, headers: { cookie: ma } })).statusCode).toBe(404);
    // Der Administrator sieht weiterhin alles
    expect((await app.inject({ url: '/api/projekte', headers: { cookie: admin } })).json()).toHaveLength(2);
  });

  it('selbst angelegte Projekte sind freigegeben; Rechte gelöschter Projekte verschwinden', async () => {
    const neu = await app.inject({ method: 'POST', url: '/api/projekte', headers: { cookie: ma }, payload: { name: 'Eigenes Projekt' } });
    expect(neu.statusCode).toBe(201);
    const id = neu.json().id;
    expect((await app.inject({ url: `/api/projekte/${id}`, headers: { cookie: ma } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: `/api/projekte/${id}`, headers: { cookie: ma } })).statusCode).toBe(204);
    const ich = (await app.inject({ url: '/api/benutzer', headers: { cookie: admin } })).json().find((b: { id: string }) => b.id === maId);
    expect(Object.keys(ich.projektRechte)).toEqual([pA]);
  });

  it('Beschränkung aufheben: wieder alle Projekte', async () => {
    await app.inject({ method: 'PUT', url: `/api/benutzer/${maId}/projekte`, headers: { cookie: admin }, payload: { beschraenkt: false, rechte: {} } });
    expect((await app.inject({ url: '/api/projekte', headers: { cookie: ma } })).json()).toHaveLength(2);
  });
});
