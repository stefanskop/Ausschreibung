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
    // Das eigene Passwort nur mit dem bisherigen ändern (nicht über die Benutzerverwaltung)
    expect((await app.inject({ method: 'PATCH', url: `/api/benutzer/${me.id}`, headers: { cookie: leser }, payload: { passwort: 'neuesPasswort' } })).statusCode).toBe(403);
    const zweite = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'passwort1' } }));
    expect((await app.inject({ method: 'POST', url: '/api/ich/passwort', headers: { cookie: leser }, payload: { alt: 'falsch!!', neu: 'neuesPasswort' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/ich/passwort', headers: { cookie: leser }, payload: { alt: 'passwort1', neu: 'kurz' } })).statusCode).toBe(400);
    const r = await app.inject({ method: 'POST', url: '/api/ich/passwort', headers: { cookie: leser }, payload: { alt: 'passwort1', neu: 'neuesPasswort' } });
    expect(r.statusCode).toBe(200);
    // Die eigene Sitzung bleibt, andere Sitzungen werden beendet
    expect((await app.inject({ url: '/api/lvs', headers: { cookie: leser } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/lvs', headers: { cookie: zweite } })).statusCode).toBe(401);
    // Leser darf sich nicht selbst zum Admin machen
    const login = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'neuesPasswort' } }));
    expect((await app.inject({ method: 'PATCH', url: `/api/benutzer/${me.id}`, headers: { cookie: login }, payload: { rolle: 'admin' } })).statusCode).toBe(403);
    await app.inject({ method: 'PATCH', url: `/api/benutzer/${me.id}`, headers: { cookie: admin }, payload: { aktiv: false } });
    expect((await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'leser@example.org', passwort: 'neuesPasswort' } })).statusCode).toBe(401);
  });
});

describe('Passwort selbst festlegen und zurücksetzen', async () => {
  const db2 = await openDb('memory');
  afterAll(() => db2.close());
  const post: { an: string; betreff: string; text: string }[] = [];
  const mailer = { senden: async (an: string, betreff: string, text: string) => { post.push({ an, betreff, text }); } };
  const app: FastifyInstance = await buildApp({ repo: new PgLvRepository(db2), benutzer: new BenutzerService(db2), mailer, oeffentlicheUrl: 'https://ausschreibung.example.org/' });
  const linkAus = (text: string) => /https:\/\/ausschreibung\.example\.org\/\?passwort=([\w-]+)/.exec(text)?.[1] ?? '';
  let admin = '';

  it('Einladung: Benutzer ohne Passwort anlegen, Link per Mail, Passwort selbst festlegen', async () => {
    expect((await app.inject('/api/auth/status')).json()).toMatchObject({ mailAktiv: true });
    admin = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'chef@example.org', name: 'Chef', passwort: 'geheim123' } }));
    const r = await app.inject({ method: 'POST', url: '/api/benutzer', headers: { cookie: admin }, payload: { email: 'ma@example.org', name: 'Max Mitarbeiter', rolle: 'bearbeiter' } });
    expect(r.statusCode).toBe(201);
    expect(r.json().einladung.gesendet).toBe(true);
    expect(post[0]).toMatchObject({ an: 'ma@example.org', betreff: 'Ihr Zugang zum Ausschreibungsprogramm' });
    const token = linkAus(post[0]!.text);
    expect(r.json().einladung.link).toContain(token);
    expect((await app.inject(`/api/auth/passwort-link/${token}`)).json()).toEqual({ name: 'Max Mitarbeiter', email: 'ma@example.org', zweck: 'einladung' });
    expect((await app.inject({ method: 'POST', url: '/api/auth/passwort-link', payload: { token, passwort: 'kurz' } })).statusCode).toBe(400);
    const gesetzt = await app.inject({ method: 'POST', url: '/api/auth/passwort-link', payload: { token, passwort: 'meinPasswort1' } });
    expect(gesetzt.statusCode).toBe(200);
    expect((await app.inject({ url: '/api/lvs', headers: { cookie: cookieOf(gesetzt) } })).statusCode).toBe(200);
    // Der Link gilt nur einmal
    expect((await app.inject(`/api/auth/passwort-link/${token}`)).statusCode).toBe(404);
    // Testmail an die eigene Adresse, nur für Administratoren
    expect((await app.inject({ method: 'POST', url: '/api/mail/test', headers: { cookie: cookieOf(gesetzt) } })).statusCode).toBe(403);
    const test = await app.inject({ method: 'POST', url: '/api/mail/test', headers: { cookie: admin } });
    expect(test.json()).toEqual({ gesendet: true, an: 'chef@example.org' });
    expect(post.at(-1)).toMatchObject({ an: 'chef@example.org', betreff: 'Testmail aus dem Ausschreibungsprogramm' });
    post.pop();
    expect((await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'ma@example.org', passwort: 'meinPasswort1' } })).statusCode).toBe(200);
  });

  it('Passwort vergessen: gleiche Antwort für unbekannte Adressen, Link setzt neues Passwort', async () => {
    post.length = 0;
    expect((await app.inject({ method: 'POST', url: '/api/auth/passwort-vergessen', payload: { email: 'niemand@example.org' } })).json()).toEqual({ ok: true });
    expect(post).toHaveLength(0);
    const alt = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'ma@example.org', passwort: 'meinPasswort1' } }));
    expect((await app.inject({ method: 'POST', url: '/api/auth/passwort-vergessen', payload: { email: 'MA@example.org' } })).json()).toEqual({ ok: true });
    expect(post[0]).toMatchObject({ an: 'ma@example.org', betreff: 'Passwort zurücksetzen' });
    const token = linkAus(post[0]!.text);
    expect((await app.inject(`/api/auth/passwort-link/${token}`)).json().zweck).toBe('zuruecksetzen');
    expect((await app.inject({ method: 'POST', url: '/api/auth/passwort-link', payload: { token, passwort: 'ganzNeu123' } })).statusCode).toBe(200);
    // Alte Sitzungen und das alte Passwort gelten nicht mehr
    expect((await app.inject({ url: '/api/lvs', headers: { cookie: alt } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'ma@example.org', passwort: 'meinPasswort1' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'ma@example.org', passwort: 'ganzNeu123' } })).statusCode).toBe(200);
  });

  it('Admin erzeugt einen neuen Link; ohne Mailversand gibt es kein „Passwort vergessen“', async () => {
    const liste = (await app.inject({ url: '/api/benutzer', headers: { cookie: admin } })).json() as { id: string; email: string }[];
    const ma = liste.find((b) => b.email === 'ma@example.org')!;
    const r = await app.inject({ method: 'POST', url: `/api/benutzer/${ma.id}/passwort-link`, headers: { cookie: admin } });
    expect(r.json()).toMatchObject({ gesendet: true });
    expect(r.json().link).toMatch(/^https:\/\/ausschreibung\.example\.org\/\?passwort=/);
    const ma2 = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/anmelden', payload: { email: 'ma@example.org', passwort: 'ganzNeu123' } }));
    expect((await app.inject({ method: 'POST', url: `/api/benutzer/${ma.id}/passwort-link`, headers: { cookie: ma2 } })).statusCode).toBe(403);

    const db3 = await openDb('memory');
    const ohne = await buildApp({ repo: new PgLvRepository(db3), benutzer: new BenutzerService(db3) });
    expect((await ohne.inject('/api/auth/status')).json().mailAktiv).toBe(false);
    expect((await ohne.inject({ method: 'POST', url: '/api/auth/passwort-vergessen', payload: { email: 'x@y.at' } })).statusCode).toBe(501);
    await db3.close();
  });
});
