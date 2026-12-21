import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { BenutzerService } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { PgLvRepository } from '../src/pg-repository.js';
import { FileLvRepository } from '../src/repository.js';
import { Bremse, istLokaleAdresse } from '../src/sicherheit.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cookieOf = (res: { headers: Record<string, unknown> }) => String([res.headers['set-cookie']].flat()[0]).split(';')[0]!;
/** Anfrage über den Reverse Proxy der NAS (Docker-Netz) von einer öffentlichen Adresse */
const vonAussen = { remoteAddress: '172.17.0.1', headers: { 'x-forwarded-for': '203.0.113.7', 'x-forwarded-proto': 'https' } };

describe('Sicherheit beim Betrieb über eine öffentliche Adresse', async () => {
  const db = await openDb('memory');
  afterAll(() => db.close());
  const app: FastifyInstance = await buildApp({ repo: new PgLvRepository(db), benutzer: new BenutzerService(db) });

  it('Ersteinrichtung nur aus dem eigenen Netz', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/einrichten', ...vonAussen, payload: { email: 'boese@example.org', name: 'X', passwort: 'geheim123' } });
    expect(r.statusCode).toBe(403);
    const direkt = await app.inject({ method: 'POST', url: '/api/auth/einrichten', remoteAddress: '198.51.100.4', payload: { email: 'boese@example.org', name: 'X', passwort: 'geheim123' } });
    expect(direkt.statusCode).toBe(403);
    // Eine gefälschte Weiterleitung von einer öffentlichen Adresse wird nicht übernommen
    const gefaelscht = await app.inject({ method: 'POST', url: '/api/auth/einrichten', remoteAddress: '198.51.100.4', headers: { 'x-forwarded-for': '192.168.1.5' }, payload: { email: 'boese@example.org', name: 'X', passwort: 'geheim123' } });
    expect(gefaelscht.statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/auth/einrichten', remoteAddress: '192.168.1.20', payload: { email: 'chef@example.org', name: 'Chef', passwort: 'geheim123' } })).statusCode).toBe(200);
  });

  it('sperrt nach 5 Fehlversuchen, auch mit dem richtigen Passwort', async () => {
    const anmelden = (passwort: string, ip = '203.0.113.7', email = 'chef@example.org') =>
      app.inject({ method: 'POST', url: '/api/auth/anmelden', ...vonAussen, headers: { ...vonAussen.headers, 'x-forwarded-for': ip }, payload: { email, passwort } });
    for (let i = 0; i < 5; i++) expect((await anmelden('falsch!!')).statusCode).toBe(401);
    const gesperrt = await anmelden('geheim123');
    expect(gesperrt.statusCode).toBe(429);
    expect(Number(gesperrt.headers['retry-after'])).toBeGreaterThan(800);
    // Auch von einer anderen Adresse ist das Konto vorerst gesperrt
    expect((await anmelden('geheim123', '198.51.100.99')).statusCode).toBe(429);
    // Durchprobieren vieler Konten von einer Adresse wird ebenfalls gebremst
    for (let i = 0; i < 30; i++) await anmelden('falsch!!', '203.0.113.50', `u${i}@example.org`);
    expect((await anmelden('falsch!!', '203.0.113.50', 'neu@example.org')).statusCode).toBe(429);
  });

  it('setzt sichere Cookies und Kopfzeilen hinter HTTPS', async () => {
    const db2 = await openDb('memory');
    const app2 = await buildApp({ repo: new PgLvRepository(db2), benutzer: new BenutzerService(db2) });
    await app2.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'a@example.org', name: 'A', passwort: 'geheim123' } });
    const r = await app2.inject({ method: 'POST', url: '/api/auth/anmelden', ...vonAussen, payload: { email: 'a@example.org', passwort: 'geheim123' } });
    expect(r.statusCode).toBe(200);
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly/);
    expect(String(r.headers['set-cookie'])).toMatch(/Secure/);
    expect(String(r.headers['set-cookie'])).toMatch(/SameSite=Lax/);
    expect(r.headers['strict-transport-security']).toBe('max-age=15552000');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cache-control']).toBe('no-store');
    // Im eigenen Netz über HTTP kein HSTS
    expect((await app2.inject('/api/health')).headers['strict-transport-security']).toBeUndefined();
    expect((await app2.inject({ url: '/api/lvs', headers: { cookie: cookieOf(r) } })).statusCode).toBe(200);
    await db2.close();
  });

  it('ohne Anmeldung keine großen Anfragen und keine API-Beschreibung', async () => {
    const gross = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=x.onlv', ...vonAussen, headers: { ...vonAussen.headers, 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(200_000) });
    expect(gross.statusCode).toBe(413);
    expect((await app.inject({ url: '/api/openapi.json', ...vonAussen })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/docs/', ...vonAussen })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/lvs', ...vonAussen })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/benutzer', ...vonAussen })).statusCode).toBe(401);
  });
});

describe('Ersteinrichtung über die öffentliche Adresse', () => {
  it('ist gesperrt, auch wenn der Proxy die Client-Adresse nicht weitergibt', async () => {
    const db = await openDb('memory');
    const app = await buildApp({ repo: new PgLvRepository(db), benutzer: new BenutzerService(db), oeffentlicheUrl: 'https://firma.synology.me:8444' });
    const payload = { email: 'x@example.org', name: 'X', passwort: 'geheim123' };
    expect((await app.inject({ method: 'POST', url: '/api/auth/einrichten', remoteAddress: '172.17.0.1', headers: { host: 'firma.synology.me:8444' }, payload })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/auth/einrichten', remoteAddress: '172.17.0.1', headers: { host: '192.168.1.10:8090' }, payload })).statusCode).toBe(200);
    await db.close();
  });
});

describe('Einzelplatz', () => {
  it('ist von außen nicht erreichbar', async () => {
    const app = await buildApp({ repo: new FileLvRepository(mkdtempSync(join(tmpdir(), 'asp-'))) });
    expect((await app.inject({ url: '/api/lvs', ...vonAussen })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/lvs', remoteAddress: '198.51.100.4' })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/lvs', remoteAddress: '192.168.1.20' })).statusCode).toBe(200);
    expect((await app.inject('/api/lvs')).statusCode).toBe(200);
  });
});

describe('Bausteine', () => {
  it('erkennt lokale Adressen', () => {
    for (const ip of ['127.0.0.1', '::1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.10', '::ffff:192.168.0.5', 'fd00::1']) expect(istLokaleAdresse(ip)).toBe(true);
    for (const ip of ['203.0.113.7', '172.32.0.1', '8.8.8.8', '::ffff:8.8.8.8', '2001:db8::1', undefined]) expect(istLokaleAdresse(ip)).toBe(false);
  });
  it('verlängert wiederholte Sperren', () => {
    let t = 0;
    const b = new Bremse({ max: 3, fensterMs: 60_000, sperreMs: 10_000, maxSperreMs: 25_000 }, () => t);
    for (let i = 0; i < 3; i++) b.fehlschlag('k');
    expect(b.gesperrt('k')).toBe(10);
    t += 10_001;
    for (let i = 0; i < 3; i++) b.fehlschlag('k');
    expect(b.gesperrt('k')).toBe(20);
    t += 20_001;
    for (let i = 0; i < 3; i++) b.fehlschlag('k');
    expect(b.gesperrt('k')).toBe(25);
    b.erfolg('k');
    expect(b.gesperrt('k')).toBe(0);
  });
});
