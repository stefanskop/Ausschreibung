import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { BenutzerService } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { PgLvRepository, PgProjektRepository } from '../src/pg-repository.js';
import { PgWebhookRepository, signatur } from '../src/webhooks.js';
import { PmVerbindung } from '../src/pm.js';

const onlv = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'));
const db = await openDb('memory');

const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const c = res.headers['set-cookie'];
  return String(Array.isArray(c) ? c[0] : c).split(';')[0]!;
};

/** Kleiner HTTP-Server als Gegenstelle (Webhook-Empfänger bzw. Projektmanagement) */
async function gegenstelle(handler: (req: IncomingMessage, body: string) => { status?: number; json?: unknown }): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const r = handler(req, body);
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r.json ?? {}));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

const empfangen: { headers: IncomingMessage['headers']; body: string }[] = [];
const empfaenger = await gegenstelle((req, body) => { empfangen.push({ headers: req.headers, body }); return {}; });
const pmServer = await gegenstelle((req) => {
  const t = (req.headers.authorization ?? '').slice(7);
  if (req.url === '/api/me') {
    if (t === 'pm-admin') return { json: { user: { id: '1', email: 'Chef@Firma.at', name: 'Chef', role: 'admin', active: true }, security: { mustSetup: false } } };
    if (t === 'pm-ohne-2fa') return { json: { user: { id: '2', email: 'm@firma.at', name: 'M', role: 'mitarbeiter', active: true }, security: { mustSetup: true } } };
    if (t === 'pm-mitarbeiter') return { json: { user: { id: '3', email: 'ma@firma.at', name: 'Mitarbeiterin', role: 'mitarbeiter', active: true }, security: { mustSetup: false } } };
    return { status: 401, json: { error: 'Sitzung abgelaufen' } };
  }
  if (req.url === '/api/companies' && t.startsWith('pm-')) {
    return { json: { items: [{ id: 'c1', name: 'Alpha Bau GmbH', address: 'Hauptplatz 1, 8010 Graz', uid: 'ATU123', phone: '', email: 'office@alpha.at', contacts: [{ name: 'Ing. Maier', function: 'Bauleiter', phone: '0664', email: '' }] }] } };
  }
  return { status: 404 };
});

afterAll(async () => {
  empfaenger.server.close();
  pmServer.server.close();
  await db.close();
});

describe('Schnittstellen für andere Programme', async () => {
  const app: FastifyInstance = await buildApp({
    repo: new PgLvRepository(db), projekte: new PgProjektRepository(db), benutzer: new BenutzerService(db),
    webhooks: new PgWebhookRepository(db), webhookWartezeiten: [10], pm: new PmVerbindung(pmServer.url, 'https://pm.example.org'),
  });
  const admin = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/einrichten', payload: { email: 'admin@example.org', name: 'Admin', passwort: 'passwort1' } }));
  const mit = (headers: Record<string, string>) => ({
    get: (url: string) => app.inject({ url, headers }),
    send: (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object }),
  });
  const a = mit({ cookie: admin });

  it('API-Schlüssel: anlegen, Rolle begrenzt, widerrufen', async () => {
    const r = await a.send('POST', '/api/schluessel', { name: 'Projektmanagement', rolle: 'bearbeiter' });
    expect(r.statusCode).toBe(201);
    const { token, id, praefix } = r.json();
    expect(token).toMatch(/^asp_/);
    expect(token.startsWith(praefix)).toBe(true);
    const leser = (await a.send('POST', '/api/schluessel', { name: 'Nur lesen', rolle: 'leser' })).json();

    const k = mit({ authorization: `Bearer ${token}` });
    expect((await k.get('/api/auth/status')).json().benutzer).toMatchObject({ email: 'admin@example.org', rolle: 'bearbeiter' });
    expect((await k.get('/api/lvs')).statusCode).toBe(200);
    // Bearbeiter-Schlüssel darf keine Benutzer verwalten und keine weiteren Schlüssel anlegen
    expect((await k.get('/api/benutzer')).statusCode).toBe(403);
    expect((await k.send('POST', '/api/schluessel', { name: 'x' })).statusCode).toBe(403);
    // Leser-Schlüssel über X-API-Key: lesen ja, schreiben nein
    const l = mit({ 'x-api-key': leser.token });
    expect((await l.get('/api/projekte')).statusCode).toBe(200);
    expect((await l.send('POST', '/api/projekte', { name: 'X' })).statusCode).toBe(403);

    const liste = (await a.get('/api/schluessel')).json();
    expect(liste).toHaveLength(2);
    expect(liste.find((x: { id: string }) => x.id === id).zuletztGenutzt).toBeTruthy();
    expect(JSON.stringify(liste)).not.toContain(token);
    expect((await a.send('DELETE', `/api/schluessel/${id}`)).statusCode).toBe(204);
    expect((await k.get('/api/lvs')).statusCode).toBe(401);
    expect((await mit({ authorization: 'Bearer asp_falsch' }).get('/api/lvs')).statusCode).toBe(401);
  });

  it('externe Kennungen und Webhooks mit Signatur', async () => {
    const w = await a.send('POST', '/api/webhooks', { url: `${empfaenger.url}/hook`, ereignisse: ['projekt.angelegt', 'lv.angelegt', 'lv.geaendert', 'auftrag.erteilt'] });
    expect(w.statusCode).toBe(201);
    const { geheimnis, id: hookId } = w.json();
    expect(geheimnis).toBeTruthy();
    expect((await a.get('/api/webhooks')).json()[0].geheimnis).toBeUndefined();
    expect((await a.send('POST', '/api/webhooks', { url: 'ftp://x' })).statusCode).toBe(400);
    expect((await a.send('POST', '/api/webhooks', { url: 'https://x.at', ereignisse: ['gibtsnicht'] })).statusCode).toBe(400);

    // Projekt über externe Kennung: idempotent
    const p1 = await a.send('PUT', '/api/projekte/extern/PM-25031', { nummer: '25031', name: 'Sparkasse Promenade' });
    expect(p1.statusCode).toBe(201);
    const p2 = await a.send('PUT', '/api/projekte/extern/PM-25031', { name: 'Sparkasse Promenade' });
    expect(p2.statusCode).toBe(200);
    expect(p2.json().id).toBe(p1.json().id);
    expect(p2.json().nummer).toBe('25031');
    expect((await a.get('/api/projekte?externeId=PM-25031')).json()).toHaveLength(1);
    expect((await a.get('/api/projekte?externeId=gibtsnicht')).json()).toHaveLength(0);

    const imp = await app.inject({ method: 'POST', url: `/api/lvs/import?dateiname=lv.onlv&projekt=${p1.json().id}&externeId=LV-7`, payload: onlv, headers: { cookie: admin, 'content-type': 'application/octet-stream' } });
    const { lv, version } = imp.json();
    expect(lv.externeId).toBe('LV-7');
    expect((await a.get('/api/lvs?externeId=LV-7')).json().map((x: { id: string }) => x.id)).toEqual([lv.id]);
    lv.vergabe = { bieter: [{ id: 'b1', name: 'Alpha Bau GmbH', ort: 'Graz' }], angebote: [{ id: 'a1', bieterId: 'b1', preise: { '011202B': { ep: '100' } } }] };
    await a.send('PUT', `/api/lvs/${lv.id}`, { lv, version });
    expect((await a.send('POST', `/api/lvs/${lv.id}/auftrag`, { bieterId: 'b1' })).statusCode).toBe(201);
    await app.webhookVersand!.fertig();

    const ereignisse = empfangen.map((e) => e.headers['x-ausschreibung-ereignis']);
    expect(ereignisse).toEqual(['projekt.angelegt', 'lv.angelegt', 'lv.geaendert', 'lv.angelegt', 'auftrag.erteilt']);
    for (const e of empfangen) expect(e.headers['x-ausschreibung-signatur']).toBe(signatur(geheimnis, e.body));
    const auftrag = JSON.parse(empfangen.at(-1)!.body);
    expect(auftrag.daten).toMatchObject({ ausschreibungId: lv.id, projektId: p1.json().id, projektExterneId: 'PM-25031', externeId: 'LV-7', auftragnehmer: { name: 'Alpha Bau GmbH' } });
    expect(Number(auftrag.daten.auftragssumme)).toBeGreaterThan(0);

    const t = await a.send('POST', `/api/webhooks/${hookId}/test`);
    expect(t.json()).toEqual({ status: '200', ok: true });
    expect((await a.get('/api/webhooks')).json()[0].letzterStatus).toBe('200');
    expect((await a.send('PATCH', `/api/webhooks/${hookId}`, { aktiv: false })).json().aktiv).toBe(false);
    expect((await a.send('DELETE', `/api/webhooks/${hookId}`)).statusCode).toBe(204);
  });

  it('Anmeldung über das Projektmanagement und Firmen von dort', async () => {
    expect((await app.inject('/api/auth/status')).json().pm).toEqual({ origin: 'https://pm.example.org', origins: ['https://pm.example.org'] });
    expect((await app.inject({ method: 'POST', url: '/api/auth/pm', payload: { token: 'falsch' } })).statusCode).toBe(401);
    const ohne2fa = await app.inject({ method: 'POST', url: '/api/auth/pm', payload: { token: 'pm-ohne-2fa' } });
    expect(ohne2fa.statusCode).toBe(401);
    expect(ohne2fa.json().fehler).toContain('Zwei-Faktor');

    const r = await app.inject({ method: 'POST', url: '/api/auth/pm', payload: { token: 'pm-mitarbeiter' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ email: 'ma@firma.at', name: 'Mitarbeiterin', rolle: 'bearbeiter' });
    const c = cookieOf(r);
    expect((await app.inject({ url: '/api/auth/status', headers: { cookie: c } })).json().benutzer.email).toBe('ma@firma.at');
    const firmen = (await app.inject({ url: '/api/pm/firmen', headers: { cookie: c } })).json();
    expect(firmen).toEqual([{ id: 'c1', name: 'Alpha Bau GmbH', adresse: 'Hauptplatz 1, 8010 Graz', uid: 'ATU123', email: 'office@alpha.at', kontakte: [{ name: 'Ing. Maier', funktion: 'Bauleiter', telefon: '0664' }] }]);
    // ohne Anmeldung über das Projektmanagement keine Firmen
    expect((await app.inject({ url: '/api/pm/firmen', headers: { cookie: admin } })).statusCode).toBe(409);

    // Administrator im Projektmanagement wird auch hier Administrator (E-Mail ohne Groß-/Kleinschreibung)
    const chef = await app.inject({ method: 'POST', url: '/api/auth/pm', payload: { token: 'pm-admin' } });
    expect(chef.json()).toMatchObject({ email: 'chef@firma.at', rolle: 'admin' });
    // deaktivierte Benutzer bleiben gesperrt
    const id = chef.json().id;
    await a.send('PATCH', `/api/benutzer/${id}`, { aktiv: false });
    expect((await app.inject({ method: 'POST', url: '/api/auth/pm', payload: { token: 'pm-admin' } })).statusCode).toBe(403);
  });

  it('beschreibt die Schnittstelle als OpenAPI und erlaubt das Einbetten', async () => {
    // Die API-Beschreibung gibt es nur nach der Anmeldung
    expect((await app.inject('/api/openapi.json')).statusCode).toBe(401);
    expect((await app.inject('/api/docs/')).statusCode).toBe(401);
    const spec = (await app.inject({ url: '/api/openapi.json', headers: { cookie: admin } })).json();
    expect(spec.openapi).toMatch(/^3\./);
    expect(spec.paths['/api/lvs/import'].post.summary).toContain('einlesen');
    expect(spec.paths['/api/projekte/extern/{externeId}'].put.tags).toEqual(['Projekte']);
    expect((await app.inject({ url: '/api/docs/', headers: { cookie: admin } })).statusCode).toBe(200);
    const seite = await app.inject('/');
    expect(seite.headers['content-security-policy']).toBe("frame-ancestors 'self' https://pm.example.org; base-uri 'self'; object-src 'none'");
  });

  it('nimmt mehrere Browser-Adressen des Projektmanagements an', () => {
    const v = new PmVerbindung('http://protokollwesen:8080', 'http://192.168.1.10:8080, https://pm.firma.at/');
    expect(v.origins).toEqual(['http://192.168.1.10:8080', 'https://pm.firma.at']);
    expect(new PmVerbindung('http://protokollwesen:8080/', '').origins).toEqual(['http://protokollwesen:8080']);
    // Adresse ohne „http://“ und unlesbare Einträge brechen den Start nicht ab
    expect(new PmVerbindung('http://protokollwesen:8080', '192.168.178.102:8080, https://pm.firma.at:8443, http://[').origins).toEqual(['http://192.168.178.102:8080', 'https://pm.firma.at:8443']);
  });
});
