import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { BenutzerService } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { PgLvRepository } from '../src/pg-repository.js';

const fixtures = join(__dirname, '../../../packages/core/test/fixtures');
const onlv = readFileSync(join(fixtures, 'beispiel.onlv'));
const onlb = readFileSync(join(fixtures, 'beispiel.onlb'), 'utf8');

const db = await openDb('memory');
afterAll(() => db.close());

function cookieOf(res: { headers: Record<string, unknown> }): string {
  const c = res.headers['set-cookie'];
  return String(Array.isArray(c) ? c[0] : c).split(';')[0]!;
}

describe('Mehrbenutzerbetrieb (PGlite)', async () => {
  const app: FastifyInstance = await buildApp({ repo: new PgLvRepository(db), benutzer: new BenutzerService(db) });
  let admin = '';
  let leser = '';
  let bearb = '';
  let lvId = '';

  it('verlangt Anmeldung', async () => {
    expect((await app.inject('/api/lvs')).statusCode).toBe(401);
    expect((await app.inject('/api/auth/status')).json()).toMatchObject({ anmeldungAktiv: true, einrichtungNoetig: true });
  });

  it('Ersteinrichtung legt Admin an, danach gesperrt', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'Admin@Example.org', name: 'Anna Admin', passwort: 'geheim123' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ email: 'admin@example.org', rolle: 'admin' });
    admin = cookieOf(res);
    expect(res.headers['set-cookie']).toMatch(/HttpOnly/);
    const again = await app.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'x@y.at', name: 'X', passwort: 'geheim123' } });
    expect(again.statusCode).toBe(409);
  });

  it('Admin legt Benutzer an; Anmeldung prüft Passwort', async () => {
    for (const [email, rolle] of [['leser@example.org', 'leser'], ['bea@example.org', 'bearbeiter']]) {
      const r = await app.inject({ method: 'POST', url: '/api/benutzer', headers: { cookie: admin }, payload: { email, name: rolle, rolle, passwort: 'passwort1' } });
      expect(r.statusCode).toBe(201);
    }
    const dup = await app.inject({ method: 'POST', url: '/api/benutzer', headers: { cookie: admin }, payload: { email: 'bea@example.org', name: 'B', rolle: 'leser', passwort: 'passwort1' } });
    expect(dup.statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'falsch!!' } })).statusCode).toBe(401);
    leser = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'passwort1' } }));
    bearb = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'BEA@example.org', passwort: 'passwort1' } }));
    expect((await app.inject({ url: '/api/benutzer', headers: { cookie: leser } })).statusCode).toBe(403);
  });

  it('Rollen: Leser darf nicht importieren, Bearbeiter schon', async () => {
    const imp = (cookie: string) => app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=b.onlv', payload: onlv, headers: { cookie, 'content-type': 'application/octet-stream' } });
    expect((await imp(leser)).statusCode).toBe(403);
    const ok = await imp(bearb);
    expect(ok.statusCode).toBe(201);
    lvId = ok.json().lv.id;
    const list = (await app.inject({ url: '/api/lvs', headers: { cookie: leser } })).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ geaendertVon: 'bearbeiter', version: 1, art: 'ausschreibungs-lv' });
  });

  it('erkennt Konflikte bei gleichzeitigem Speichern und protokolliert', async () => {
    const { lv, version } = (await app.inject({ url: `/api/lvs/${lvId}`, headers: { cookie: bearb } })).json();
    const a = await app.inject({ method: 'PUT', url: `/api/lvs/${lvId}`, headers: { cookie: bearb }, payload: { lv, version } });
    expect(a.statusCode).toBe(200);
    const b = await app.inject({ method: 'PUT', url: `/api/lvs/${lvId}`, headers: { cookie: admin }, payload: { lv, version } });
    expect(b.statusCode).toBe(409);
    const prot = (await app.inject({ url: `/api/lvs/${lvId}/protokoll`, headers: { cookie: leser } })).json();
    expect(prot.map((p: { aktion: string; name: string }) => `${p.aktion}:${p.name}`)).toEqual(['gespeichert:bearbeiter', 'angelegt:bearbeiter']);
  });

  it('importiert ein Leistungsbuch als ZIP und übernimmt Positionen', async () => {
    const zip = zipSync({ 'LB-TB/teil1.onlb': strToU8(onlb), 'LB-TB/liesmich.txt': strToU8('x') });
    const imp = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=LB-TB.zip', payload: Buffer.from(zip), headers: { cookie: bearb, 'content-type': 'application/octet-stream' } });
    expect(imp.statusCode).toBe(201);
    const lb = imp.json().lv;
    expect(lb.art).toBe('leistungsbuch');
    // LV-Übersicht zeigt keine Leistungsbücher, eigene Liste schon
    expect((await app.inject({ url: '/api/lvs', headers: { cookie: leser } })).json()).toHaveLength(1);
    expect((await app.inject({ url: '/api/lvs?art=leistungsbuch', headers: { cookie: leser } })).json()).toHaveLength(1);

    const gtId = lb.leistungsgruppen[0].ulgs[0].grundtexte[0].id;
    const r = await app.inject({ method: 'POST', url: `/api/lvs/${lvId}/uebernahme`, headers: { cookie: bearb }, payload: { lbId: lb.id, auswahl: [{ grundtextId: gtId }] } });
    expect(r.statusCode).toBe(200);
    expect(r.json().ergebnis.neuePositionen).toEqual(['070101A', '070101B']);
    expect(r.json().version).toBe(3);
  });

  it('Passwortänderung beendet bestehende Sitzungen; deaktivierte Benutzer kommen nicht rein', async () => {
    const me = (await app.inject({ url: '/api/auth/status', headers: { cookie: leser } })).json().benutzer;
    const r = await app.inject({ method: 'PATCH', url: `/api/benutzer/${me.id}`, headers: { cookie: leser }, payload: { passwort: 'neuesPasswort' } });
    expect(r.statusCode).toBe(200);
    expect((await app.inject({ url: '/api/lvs', headers: { cookie: leser } })).statusCode).toBe(401);
    // Leser darf sich nicht selbst zum Admin machen
    const login = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'neuesPasswort' } }));
    expect((await app.inject({ method: 'PATCH', url: `/api/benutzer/${me.id}`, headers: { cookie: login }, payload: { rolle: 'admin' } })).statusCode).toBe(403);
    await app.inject({ method: 'PATCH', url: `/api/benutzer/${me.id}`, headers: { cookie: admin }, payload: { aktiv: false } });
    expect((await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'neuesPasswort' } })).statusCode).toBe(401);
  });
});
