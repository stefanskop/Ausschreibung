import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { BenutzerService } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';

const fixtures = join(__dirname, '../../../packages/core/test/fixtures');
const onlv = readFileSync(join(fixtures, 'beispiel.onlv'));
const onlb = readFileSync(join(fixtures, 'beispiel.onlb'));

const db = await openDb('memory');
afterAll(() => db.close());

const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const c = res.headers['set-cookie'];
  return String(Array.isArray(c) ? c[0] : c).split(';')[0]!;
};

describe('Mandanten (getrennte Datenbereiche)', async () => {
  const app: FastifyInstance = await buildApp({ repo: new PgLvRepository(db), projekte: new PgProjektRepository(db), benutzer: new BenutzerService(db) });
  const get = (url: string, cookie: string) => app.inject({ url, headers: { cookie } });
  const post = (url: string, cookie: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });
  const importieren = (cookie: string, datei: Buffer, name: string, projekt = '') =>
    app.inject({ method: 'POST', url: `/api/lvs/import?dateiname=${name}${projekt ? `&projekt=${projekt}` : ''}`, payload: datei, headers: { cookie, 'content-type': 'application/octet-stream' } });
  const anmelden = async (email: string) => cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email, passwort: 'passwort1' } }));

  let sys = '', a = '', aAdmin = '', b = '';
  let mA = '', mB = '';
  let lbId = '', lvA = '', projA = '';

  it('Systemadministrator legt Mandanten und Benutzer an', async () => {
    sys = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'sys@example.org', name: 'System', passwort: 'passwort1' } }));
    mA = (await post('/api/mandanten', sys, { name: 'Büro A' })).json().id;
    mB = (await post('/api/mandanten', sys, { name: 'Büro B' })).json().id;
    expect((await post('/api/mandanten', sys, { name: 'Büro A' })).statusCode).toBe(400);
    for (const [email, rolle, mandantId] of [['a@example.org', 'bearbeiter', mA], ['aadmin@example.org', 'admin', mA], ['b@example.org', 'bearbeiter', mB]]) {
      const r = await post('/api/benutzer', sys, { email, name: email, rolle, passwort: 'passwort1', mandantId });
      expect(r.statusCode).toBe(201);
      expect(r.json().mandantId).toBe(mandantId);
    }
    a = await anmelden('a@example.org');
    aAdmin = await anmelden('aadmin@example.org');
    b = await anmelden('b@example.org');
    expect((await get('/api/auth/status', a)).json().benutzer.mandantId).toBe(mA);
  });

  it('trennt Projekte und LVs; gemeinsame Leistungsbücher sind nur lesbar', async () => {
    const lb = await importieren(sys, onlb, 'lb.onlb');
    expect(lb.statusCode).toBe(201);
    lbId = lb.json().lv.id;
    projA = (await post('/api/projekte', a, { name: 'Schule A' })).json().id;
    const imp = await importieren(a, onlv, 'a.onlv', projA);
    lvA = imp.json().lv.id;
    expect(imp.json().lv).toMatchObject({ projektId: projA, mandantId: mA });

    expect((await get('/api/lvs', a)).json().map((l: { id: string }) => l.id)).toEqual([lvA]);
    expect((await get('/api/lvs', b)).json()).toEqual([]);
    expect((await get('/api/lvs', sys)).json()).toHaveLength(1);
    expect((await get('/api/projekte', b)).json()).toEqual([]);
    expect((await get(`/api/lvs/${lvA}`, b)).statusCode).toBe(404);
    expect((await get(`/api/lvs/${lvA}/export/pdf`, b)).statusCode).toBe(404);
    expect((await get(`/api/projekte/${projA}/kosten`, b)).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/lvs/${lvA}`, headers: { cookie: b } })).statusCode).toBe(404);
    // B kann das LV nicht in sein Projekt importieren oder unter fremder ID speichern
    const s = (await get(`/api/lvs/${lvA}`, a)).json();
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${lvA}`, headers: { cookie: b }, payload: { lv: s.lv, version: s.version } })).statusCode).toBe(404);
    // Mandant lässt sich vom Client nicht umschreiben
    const umg = await app.inject({ method: 'PUT', url: `/api/lvs/${lvA}`, headers: { cookie: a }, payload: { lv: { ...s.lv, mandantId: mB }, version: s.version } });
    expect(umg.json().lv.mandantId).toBe(mA);

    // Leistungsbuch ohne Mandant: für alle sichtbar, aber nur lesbar
    expect((await get('/api/lvs?art=leistungsbuch', b)).json().map((l: { id: string }) => l.id)).toEqual([lbId]);
    const lbDaten = (await get(`/api/lvs/${lbId}`, b)).json();
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${lbId}`, headers: { cookie: b }, payload: { lv: lbDaten.lv, version: lbDaten.version } })).statusCode).toBe(403);
    // eigenes Leistungsbuch von B ist für A unsichtbar
    const lbB = (await importieren(b, onlb, 'eigen.onlb')).json().lv;
    expect(lbB.mandantId).toBe(mB);
    expect((await get('/api/lvs?art=leistungsbuch', a)).json()).toHaveLength(1);
  });

  it('Mandanten-Administrator verwaltet nur eigene Benutzer', async () => {
    const liste = (await get('/api/benutzer', aAdmin)).json();
    expect(liste.map((x: { email: string }) => x.email).sort()).toEqual(['a@example.org', 'aadmin@example.org']);
    const neu = await post('/api/benutzer', aAdmin, { email: 'a2@example.org', name: 'A2', rolle: 'leser', passwort: 'passwort1', mandantId: mB });
    expect(neu.json().mandantId).toBe(mA);
    const bId = (await get('/api/benutzer', sys)).json().find((x: { email: string }) => x.email === 'b@example.org').id;
    expect((await app.inject({ method: 'PATCH', url: `/api/benutzer/${bId}`, headers: { cookie: aAdmin }, payload: { aktiv: false } })).statusCode).toBe(404);
    expect((await post('/api/mandanten', aAdmin, { name: 'X' })).statusCode).toBe(403);
    expect((await get('/api/mandanten', aAdmin)).json()).toEqual([{ id: mA, name: 'Büro A' }]);
  });

  it('schützt abgeschlossene Bautagebuch-Einträge vor Änderungen durch Bearbeiter', async () => {
    const put = (cookie: string, tb: unknown) => app.inject({ method: 'PUT', url: `/api/projekte/${projA}/modul/bautagebuch`, headers: { cookie }, payload: tb as object });
    const tag = { id: 't1', datum: '2027-03-01', personal: [], leistungen: 'Aushub', abgeschlossenAm: '2027-03-01T18:00:00Z' };
    expect((await put(a, { eintraege: [tag] })).statusCode).toBe(200);
    expect((await put(a, { eintraege: [tag, { id: 't2', datum: '2027-03-02', personal: [] }] })).statusCode).toBe(200);
    expect((await put(a, { eintraege: [{ ...tag, leistungen: 'geändert' }] })).statusCode).toBe(409);
    expect((await put(a, { eintraege: [] })).statusCode).toBe(409);
    expect((await put(b, { eintraege: [] })).statusCode).toBe(404);
    expect((await put(aAdmin, { eintraege: [{ ...tag, leistungen: 'korrigiert' }] })).statusCode).toBe(200);
    const pdf = await app.inject({ url: `/api/projekte/${projA}/bautagebuch.pdf`, headers: { cookie: a } });
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('Systemadministrator verschiebt ein Projekt samt LVs in einen anderen Mandanten', async () => {
    expect((await app.inject({ method: 'PATCH', url: `/api/projekte/${projA}`, headers: { cookie: a }, payload: { mandantId: mB } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'PATCH', url: `/api/projekte/${projA}`, headers: { cookie: sys }, payload: { mandantId: mB } });
    expect(r.statusCode).toBe(200);
    expect(r.json().mandantId).toBe(mB);
    expect((await get(`/api/lvs/${lvA}`, b)).statusCode).toBe(200);
    expect((await get(`/api/lvs/${lvA}`, a)).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/mandanten/${mB}`, headers: { cookie: sys } })).statusCode).toBe(409);
  });
});
