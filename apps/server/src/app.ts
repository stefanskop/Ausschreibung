/**
 * REST-API des Ausschreibungsprogramms.
 *
 * Betriebsarten:
 * - mit Benutzerverwaltung (`benutzer` gesetzt): Anmeldung erforderlich, Rollen werden geprüft
 * - ohne (`benutzer` nicht gesetzt): Einzelplatz ohne Anmeldung (z.B. Desktop, Dateiablage)
 */
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import fastifyCompress from '@fastify/compress';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';
import {
  alsLeistungsbuch,
  allePositionen,
  kostenverfolgung,
  leererKostenplan,
  lvKennzahlen,
  preisdatenbank,
  preisSchluessel,
  type Kostenplan,
  type Preisdatenbank,
  type Preisstatistik,
  angebotAusLv,
  angebotAusTabelle,
  auftragsLv,
  createLv,
  decodeXml,
  decodeGaeb90,
  exportGaebXml,
  type GaebPhase,
  exportOnlb,
  newId,
  detectFormat,
  exportOnlv,
  FormatNichtUnterstuetzt,
  importFile,
  isZip,
  mergeLeistungsbuecher,
  statistik,
  uebernehmeAusLeistungsbuch,
  zusammenstellung,
  type LbAuswahl,
  type Leistungsverzeichnis,
} from '@ausschreibung/core';
import { exportXlsx } from '@ausschreibung/core/export/xlsx';
import { exportPdf } from '@ausschreibung/core/export/pdf';
import { exportDocx } from '@ausschreibung/core/export/docx';
import { exportPreisspiegelLgPdf, exportPreisspiegelPdf, exportPreisspiegelXlsx } from '@ausschreibung/core/export/preisspiegel';
import { exportRechnungPdf } from '@ausschreibung/core/export/rechnung';
import { tabelleAusXlsx } from '@ausschreibung/core/angebot-xlsx';
import { VersionConflictError, type Bearbeiter, type LvRepository, type Projekt, type ProjektRepository } from './repository.js';
import { BenutzerService, darf, EingabeFehler, SESSION_COOKIE, SESSION_MAX_AGE, type Benutzer, type Rolle } from './auth.js';
import { EventHub } from './events.js';

export interface AppOptions {
  repo: LvRepository;
  projekte?: ProjektRepository;
  /** Benutzerverwaltung; ohne = Einzelplatzbetrieb ohne Anmeldung */
  benutzer?: BenutzerService;
  /** Verzeichnis mit der gebauten Web-Oberfläche (optional) */
  webDir?: string;
  logger?: boolean;
  /** Cookies nur über HTTPS senden (hinter einem TLS-Proxy einschalten) */
  secureCookies?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    benutzer?: Benutzer;
  }
}

const EINZELPLATZ: Benutzer = { id: 'lokal', email: '', name: 'Lokal', rolle: 'admin', aktiv: true };

export async function buildApp({ repo, projekte, benutzer: users, webDir, logger = false, secureCookies = false }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger, bodyLimit: 100 * 1024 * 1024 });
  await app.register(fastifyCookie);
  // Leistungsbücher sind als JSON >10 MB – komprimiert ca. 1 MB. SSE nicht komprimieren.
  await app.register(fastifyCompress, { global: true, threshold: 2048, customTypes: /^(application\/json|text\/html|application\/javascript|text\/css|application\/xml)/ });
  const hub = new EventHub();

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  // --- Anmeldung -----------------------------------------------------------
  app.addHook('preHandler', async (req) => {
    req.benutzer = users ? await users.ausSitzung(req.cookies[SESSION_COOKIE]) : EINZELPLATZ;
  });

  const bearbeiter = (req: FastifyRequest): Bearbeiter | undefined =>
    users && req.benutzer ? { id: req.benutzer.id, name: req.benutzer.name } : undefined;

  /** Prüft die Rolle; sendet 401/403 und gibt false zurück, wenn nicht erlaubt. */
  const erlaubt = (req: FastifyRequest, reply: FastifyReply, rolle: Rolle): boolean => {
    if (!req.benutzer) { reply.code(401).send({ fehler: 'Bitte anmelden.' }); return false; }
    if (!darf(req.benutzer, rolle)) { reply.code(403).send({ fehler: 'Dafür fehlt Ihnen die Berechtigung.' }); return false; }
    return true;
  };

  const setSession = (reply: FastifyReply, token: string) =>
    reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: SESSION_MAX_AGE, secure: secureCookies });

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/auth/status', async (req) => ({
    anmeldungAktiv: !!users,
    einrichtungNoetig: users ? (await users.anzahl()) === 0 : false,
    benutzer: req.benutzer ?? null,
  }));

  /** Ersteinrichtung: legt den ersten Administrator an (nur solange es keine Benutzer gibt). */
  app.post<{ Body: { email: string; name: string; passwort: string } }>('/api/auth/einrichten', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if ((await users.anzahl()) > 0) return reply.code(409).send({ fehler: 'Die Einrichtung ist bereits abgeschlossen.' });
    try {
      await users.anlegen({ ...req.body, rolle: 'admin' });
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
    const s = await users.anmelden(req.body.email, req.body.passwort);
    setSession(reply, s!.token);
    return s!.benutzer;
  });

  app.post<{ Body: { email: string; passwort: string } }>('/api/auth/anmelden', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    const s = await users.anmelden(req.body?.email, req.body?.passwort);
    if (!s) return reply.code(401).send({ fehler: 'E-Mail oder Passwort ist falsch.' });
    setSession(reply, s.token);
    return s.benutzer;
  });

  app.post('/api/auth/abmelden', async (req, reply) => {
    await users?.abmelden(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // --- Benutzerverwaltung (Admin) -----------------------------------------
  app.get('/api/benutzer', async (req, reply) => {
    if (!users) return [];
    if (!erlaubt(req, reply, 'admin')) return;
    return users.liste();
  });

  app.post<{ Body: { email: string; name: string; rolle: Rolle; passwort: string } }>('/api/benutzer', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    try {
      return reply.code(201).send(await users.anlegen(req.body));
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  app.patch<{ Params: { id: string }; Body: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string }> }>(
    '/api/benutzer/:id',
    async (req, reply) => {
      if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
      const selbst = req.benutzer?.id === req.params.id;
      // Eigenes Passwort darf jeder ändern, alles andere nur Admins
      const nurPasswort = Object.keys(req.body ?? {}).every((k) => k === 'passwort');
      if (!(selbst && nurPasswort) && !erlaubt(req, reply, 'admin')) return;
      if (selbst && (req.body.rolle && req.body.rolle !== 'admin' || req.body.aktiv === false) && req.benutzer?.rolle === 'admin') {
        return reply.code(400).send({ fehler: 'Sie können sich nicht selbst die Administratorrechte entziehen.' });
      }
      try {
        const b = await users.aendern(req.params.id, req.body ?? {});
        return b ?? reply.code(404).send({ fehler: 'Benutzer nicht gefunden' });
      } catch (e) {
        if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
        throw e;
      }
    },
  );

  // --- Leistungsverzeichnisse ---------------------------------------------
  app.get<{ Querystring: { art?: string; projekt?: string } }>('/api/lvs', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return req.query.art === 'leistungsbuch'
      ? repo.list({ art: 'leistungsbuch' })
      : repo.list({ ohneLeistungsbuecher: true, projektId: req.query.projekt });
  });

  // --- Projekte -------------------------------------------------------------
  type ProjektDaten = Partial<Omit<Projekt, 'id' | 'erstelltAm'>>;
  const projektPruefen = (d: ProjektDaten | undefined): string | undefined =>
    !d?.name?.trim() ? 'Bitte einen Projektnamen angeben.' : undefined;
  const sauber = (d: ProjektDaten) => ({
    nummer: d.nummer?.trim() || undefined,
    name: d.name!.trim(),
    bauherr: d.bauherr?.trim() || undefined,
    ort: d.ort?.trim() || undefined,
    beschreibung: d.beschreibung?.trim() || undefined,
  });

  app.get('/api/projekte', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return projekte ? projekte.list() : [];
  });

  app.post<{ Body: ProjektDaten }>('/api/projekte', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const f = projektPruefen(req.body);
    if (f) return reply.code(400).send({ fehler: f });
    return reply.code(201).send(await projekte.save({ id: newId('p'), erstelltAm: new Date().toISOString(), ...sauber(req.body) }));
  });

  app.patch<{ Params: { id: string }; Body: ProjektDaten }>('/api/projekte/:id', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const p = await projekte.get(req.params.id);
    if (!p) return reply.code(404).send({ fehler: 'Projekt nicht gefunden' });
    const merged = { ...p, ...req.body };
    const f = projektPruefen(merged);
    if (f) return reply.code(400).send({ fehler: f });
    return projekte.save({ id: p.id, erstelltAm: p.erstelltAm, kostenplan: p.kostenplan, ...sauber(merged) });
  });

  app.delete<{ Params: { id: string } }>('/api/projekte/:id', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    return reply.code((await projekte.remove(req.params.id)) ? 204 : 404).send();
  });

  /** Alle LVs (ohne Leistungsbücher) vollständig laden, optional eines Projekts */
  const lvsLaden = async (projektId?: string) => {
    const liste = await repo.list({ ohneLeistungsbuecher: true, projektId });
    const out: Leistungsverzeichnis[] = [];
    for (const l of liste) {
      const s = await repo.get(l.id).catch(() => undefined);
      if (s) out.push(s.lv);
    }
    return out;
  };

  app.put<{ Params: { id: string }; Body: Kostenplan }>('/api/projekte/:id/kostenplan', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const p = await projekte.get(req.params.id);
    if (!p) return reply.code(404).send({ fehler: 'Projekt nicht gefunden' });
    const plan = req.body;
    if (!plan || !Array.isArray(plan.eintraege)) return reply.code(400).send({ fehler: 'Ungültiger Kostenplan' });
    return projekte.save({ ...p, kostenplan: plan });
  });

  /** Kostenverfolgung: Kostenplan des Projekts gegen Kostenberechnung, Aufträge und Abrechnung der LVs */
  app.get<{ Params: { id: string } }>('/api/projekte/:id/kosten', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const p = await projekte.get(req.params.id);
    if (!p) return reply.code(404).send({ fehler: 'Projekt nicht gefunden' });
    const plan = p.kostenplan ?? leererKostenplan();
    const lvs = await lvsLaden(p.id);
    return { projekt: p, plan, verfolgung: kostenverfolgung(plan, lvs.map(lvKennzahlen)) };
  });

  // Preisdatenbank aus allen LVs (zwischengespeichert, nach Änderungen neu aufgebaut)
  let preisCache: { zeit: number; db: Preisdatenbank; ohne: Map<string, Leistungsverzeichnis> } | undefined;
  const preisDb = async () => {
    if (preisCache && Date.now() - preisCache.zeit < 60_000) return preisCache;
    const lvs = await lvsLaden();
    preisCache = { zeit: Date.now(), db: preisdatenbank(lvs), ohne: new Map(lvs.map((l) => [l.id, l])) };
    return preisCache;
  };
  app.addHook('onResponse', async (req) => {
    if (req.method !== 'GET' && req.url.startsWith('/api/lvs')) preisCache = undefined;
  });

  /** Preise aus früheren Vergaben zu den Positionen eines LV (ohne die Angebote dieses LV). */
  app.get<{ Params: { id: string } }>('/api/lvs/:id/preise', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const s = await laden(req.params.id, reply);
    if (!s) return;
    const { ohne } = await preisDb();
    const andere = [...ohne.values()].filter((l) => l.id !== s.lv.id && l.ausschreibungId !== s.lv.id && s.lv.ausschreibungId !== l.id);
    const db = preisdatenbank(andere);
    const out: Record<string, Preisstatistik> = {};
    for (const k of allePositionen(s.lv)) {
      if (k.pos.einheit === undefined) continue;
      const st = db.get(preisSchluessel(k.nr, k.pos));
      if (st) out[k.pos.id] = st;
    }
    return out;
  });

  /** Prüft eine Projekt-ID aus der Anfrage; undefined = keine Zuordnung */
  const projektAusAnfrage = async (id: string | undefined): Promise<string | undefined> => {
    if (!id || !projekte) return undefined;
    return (await projekte.get(id)) ? id : undefined;
  };

  app.post<{ Body: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string; projektId?: string } }>('/api/lvs', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const { projektId, ...init } = req.body ?? {};
    const lv = createLv(init);
    lv.projektId = await projektAusAnfrage(projektId);
    return reply.code(201).send(await repo.save(lv, undefined, bearbeiter(req)));
  });

  app.post<{ Querystring: { dateiname?: string; projekt?: string }; Body: Buffer }>('/api/lvs/import', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const dateiname = req.query.dateiname ?? 'import.onlv';
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    try {
      const lv = importBytes(dateiname, new Uint8Array(req.body));
      if (lv.art !== 'leistungsbuch') lv.projektId = await projektAusAnfrage(req.query.projekt);
      const stored = await repo.save(lv, undefined, bearbeiter(req));
      return reply.code(201).send({ ...stored, statistik: statistik(lv) });
    } catch (e) {
      if (e instanceof FormatNichtUnterstuetzt) return reply.code(415).send({ fehler: e.message, format: e.format });
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  const laden = async (id: string, reply: FastifyReply) => {
    const s = await repo.get(id).catch(() => undefined);
    if (!s) reply.code(404).send({ fehler: 'LV nicht gefunden' });
    return s;
  };

  app.get<{ Params: { id: string } }>('/api/lvs/:id', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return laden(req.params.id, reply);
  });

  app.put<{ Params: { id: string }; Body: { lv: Leistungsverzeichnis; version?: number } }>(
    '/api/lvs/:id',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const { lv, version } = req.body ?? ({} as never);
      if (!lv || lv.id !== req.params.id) return reply.code(400).send({ fehler: 'LV-ID passt nicht' });
      try {
        const s = await repo.save(lv, version, bearbeiter(req));
        hub.publish(lv.id, { typ: 'gespeichert', version: s.version, von: req.benutzer?.name, verbindung: verbindungVon(req) });
        return s;
      } catch (e) {
        if (e instanceof VersionConflictError) return reply.code(409).send({ fehler: e.message, version: e.current });
        throw e;
      }
    },
  );

  app.delete<{ Params: { id: string } }>('/api/lvs/:id', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const ok = await repo.delete(req.params.id).catch(() => false);
    if (ok) hub.publish(req.params.id, { typ: 'geloescht', von: req.benutzer?.name });
    return reply.code(ok ? 204 : 404).send();
  });

  app.get<{ Params: { id: string } }>('/api/lvs/:id/protokoll', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const r = repo as LvRepository & { protokoll?: (id: string) => Promise<unknown[]> };
    return r.protokoll ? r.protokoll(req.params.id) : [];
  });

  /** Live-Ereignisse (Server-Sent Events): Anwesenheit und Speichern anderer Benutzer. */
  app.get<{ Params: { id: string }; Querystring: { verbindung?: string } }>('/api/lvs/:id/events', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(': verbunden\n\n');
    const leave = hub.join(
      req.params.id,
      { verbindung: req.query.verbindung ?? randomUUID(), benutzerId: req.benutzer?.id, name: req.benutzer?.name ?? 'Unbekannt' },
      reply,
    );
    req.raw.on('close', leave);
  });

  /** Positionssperren: der Client meldet, welche Positionen er gerade bearbeitet. */
  app.post<{ Params: { id: string }; Body: { positionen?: string[] } }>('/api/lvs/:id/sperre', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const verbindung = verbindungVon(req);
    if (!verbindung) return reply.code(400).send({ fehler: 'Verbindungskennung fehlt' });
    const positionen = Array.isArray(req.body?.positionen) ? req.body.positionen.filter((p) => typeof p === 'string').slice(0, 500) : [];
    const r = hub.sperren(req.params.id, verbindung, positionen);
    if (!r.ok) return reply.code(409).send({ fehler: 'Keine Live-Verbindung zu diesem LV', belegt: {} });
    return { belegt: r.belegt };
  });

  app.get<{ Params: { id: string } }>('/api/lvs/:id/zusammenstellung', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const s = await laden(req.params.id, reply);
    return s && zusammenstellung(s.lv);
  });

  /** Erstellt aus einem LV ein eigenes Leistungsbuch (Textbausteine ohne Mengen). */
  app.post<{ Params: { id: string }; Body: { kennung: string; bezeichnung: string; version?: string } }>(
    '/api/lvs/:id/als-leistungsbuch',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const s = await laden(req.params.id, reply);
      if (!s) return;
      const kennung = req.body?.kennung?.trim().toUpperCase();
      if (!kennung || !/^[A-Z0-9]{1,6}$/.test(kennung)) return reply.code(400).send({ fehler: 'Kennung: 1–6 Buchstaben/Ziffern, z.B. „SKB“.' });
      if (!req.body.bezeichnung?.trim()) return reply.code(400).send({ fehler: 'Bitte eine Bezeichnung angeben.' });
      const lb = alsLeistungsbuch(s.lv, { kennung, bezeichnung: req.body.bezeichnung.trim(), version: req.body.version });
      return reply.code(201).send(await repo.save(lb, undefined, bearbeiter(req)));
    },
  );

  // --- Vergabe ---------------------------------------------------------------
  /**
   * Angebot eines Bieters einlesen (Angebots-ONLV oder ausgefülltes Excel).
   * Das Angebot wird am LV gespeichert; ein vorhandenes Angebot desselben Bieters wird ersetzt.
   */
  app.post<{ Params: { id: string }; Querystring: { bieter?: string; dateiname?: string; version?: string }; Body: Buffer }>(
    '/api/lvs/:id/angebote/import',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const s = await laden(req.params.id, reply);
      if (!s) return;
      const bieterId = req.query.bieter ?? '';
      if (!s.lv.vergabe?.bieter.some((b) => b.id === bieterId)) return reply.code(400).send({ fehler: 'Bitte zuerst den Bieter anlegen und speichern.' });
      if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
      const dateiname = req.query.dateiname ?? 'angebot';
      let ergebnis: ReturnType<typeof angebotAusLv>;
      try {
        const bytes = new Uint8Array(req.body);
        if (/\.xlsx$/i.test(dateiname)) {
          ergebnis = angebotAusTabelle(s.lv, await tabelleAusXlsx(bytes), bieterId, dateiname);
        } else {
          const datei = importBytes(dateiname, bytes);
          if (datei.art === 'leistungsbuch') return reply.code(400).send({ fehler: 'Das ist ein Leistungsbuch, kein Angebot.' });
          ergebnis = angebotAusLv(s.lv, datei, bieterId, dateiname);
        }
      } catch (e) {
        if (e instanceof FormatNichtUnterstuetzt) return reply.code(415).send({ fehler: e.message, format: e.format });
        return reply.code(400).send({ fehler: (e as Error).message });
      }
      if (ergebnis.bericht.anzahlPreise === 0) return reply.code(400).send({ fehler: 'Die Datei enthält keine Einheitspreise zu Positionen dieses LV.', bericht: ergebnis.bericht });
      const lv = structuredClone(s.lv);
      const v = lv.vergabe!;
      const alt = v.angebote.find((a) => a.bieterId === bieterId);
      if (alt) ergebnis.angebot.nachlassProzent = alt.nachlassProzent;
      v.angebote = [...v.angebote.filter((a) => a.bieterId !== bieterId), ergebnis.angebot];
      try {
        const neu = await repo.save(lv, req.query.version ? Number(req.query.version) : s.version, bearbeiter(req));
        hub.publish(lv.id, { typ: 'gespeichert', version: neu.version, von: req.benutzer?.name, verbindung: verbindungVon(req) });
        return { ...neu, bericht: ergebnis.bericht };
      } catch (e) {
        if (e instanceof VersionConflictError) return reply.code(409).send({ fehler: e.message, version: e.current });
        throw e;
      }
    },
  );

  /** Auftrags-LV aus dem Angebot eines Bieters erstellen (neues LV im selben Projekt). */
  app.post<{ Params: { id: string }; Body: { bieterId: string } }>('/api/lvs/:id/auftrag', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const s = await laden(req.params.id, reply);
    if (!s) return;
    try {
      const lv = auftragsLv(s.lv, req.body?.bieterId);
      return reply.code(201).send(await repo.save(lv, undefined, bearbeiter(req)));
    } catch (e) {
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** Positionen aus einem Leistungsbuch in das LV übernehmen. */
  app.post<{ Params: { id: string }; Body: { lbId: string; auswahl: LbAuswahl[]; version?: number } }>(
    '/api/lvs/:id/uebernahme',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const ziel = await laden(req.params.id, reply);
      if (!ziel) return;
      const lb = await repo.get(req.body?.lbId).catch(() => undefined);
      if (!lb || lb.lv.art !== 'leistungsbuch') return reply.code(404).send({ fehler: 'Leistungsbuch nicht gefunden' });
      const ergebnis = uebernehmeAusLeistungsbuch(ziel.lv, lb.lv, req.body.auswahl ?? []);
      try {
        const s = await repo.save(ziel.lv, req.body.version ?? ziel.version, bearbeiter(req));
        hub.publish(ziel.lv.id, { typ: 'gespeichert', version: s.version, von: req.benutzer?.name, verbindung: verbindungVon(req) });
        return { ...s, ergebnis };
      } catch (e) {
        if (e instanceof VersionConflictError) return reply.code(409).send({ fehler: e.message, version: e.current });
        throw e;
      }
    },
  );

  app.get<{ Params: { id: string; format: string }; Querystring: { preise?: string; kurz?: string; nr?: string } }>(
    '/api/lvs/:id/export/:format',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'leser')) return;
      const s = await laden(req.params.id, reply);
      if (!s) return;
      const lv = s.lv;
      const base = safeFilename(`${lv.kenndaten.lvCode ?? 'LV'} ${lv.kenndaten.lvBezeichnung ?? ''}`.trim());
      const send = (data: Buffer | string, type: string, ext: string) =>
        reply
          .header('Content-Type', type)
          .header('Content-Disposition', `attachment; filename="${base.replace(/[^\x20-\x7e]/g, '_')}.${ext}"; filename*=UTF-8''${encodeURIComponent(base)}.${ext}`)
          .send(data);
      switch (req.params.format.toLowerCase()) {
        case 'onlv':
          return send(exportOnlv(lv, { dateiname: `${base}.onlv` }), 'application/xml; charset=utf-8', 'onlv');
        case 'xlsx':
          return send(await exportXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
        case 'pdf':
          return send(await exportPdf(lv, { mitPreisen: req.query.preise === '1', langtext: req.query.kurz !== '1' }), 'application/pdf', 'pdf');
        case 'docx':
          return send(await exportDocx(lv, { mitPreisen: req.query.preise === '1', langtext: req.query.kurz !== '1' }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx');
        case 'onlb':
          return send(exportOnlb(lv, { dateiname: `${base}.onlb` }), 'application/xml; charset=utf-8', 'onlb');
        case 'x81': case 'x83': case 'x84': case 'x86': {
          const phase = req.params.format.slice(1) as GaebPhase;
          return send(exportGaebXml(lv, { phase }), 'application/xml; charset=utf-8', `x${phase}`);
        }
        case 'preisspiegel-xlsx':
          return send(await exportPreisspiegelXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
        case 'preisspiegel-pdf':
          return send(await exportPreisspiegelPdf(lv), 'application/pdf', 'pdf');
        case 'preisspiegel-lg-pdf':
          return send(await exportPreisspiegelLgPdf(lv), 'application/pdf', 'pdf');
        case 'rechnung-pdf':
          try {
            return send(await exportRechnungPdf(lv, Number(req.query.nr)), 'application/pdf', 'pdf');
          } catch (e) {
            return reply.code(404).send({ fehler: (e as Error).message });
          }
        default:
          return reply.code(400).send({ fehler: `Unbekanntes Exportformat: ${req.params.format}` });
      }
    },
  );

  if (webDir && existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.code(404).send({ fehler: 'Nicht gefunden' }) : reply.sendFile('index.html'),
    );
  }
  return app;
}

/** Importiert Einzeldateien und ZIP-Archive (z.B. Leistungsbuch-Downloads mit mehreren ONLB-Dateien). */
export function importBytes(dateiname: string, bytes: Uint8Array): Leistungsverzeichnis {
  if (!isZip(bytes)) {
    if (detectFormat(dateiname, new TextDecoder('latin1').decode(bytes.subarray(0, 4000))) === 'GAEB-90') return importFile(dateiname, decodeGaeb90(bytes));
    return importFile(dateiname, decodeXml(bytes));
  }
  const files = unzipSync(bytes, { filter: (f) => /\.(onlb|onlv|xml|x8\d)$/i.test(f.name) });
  const namen = Object.keys(files).sort();
  if (!namen.length) throw new Error('Das ZIP-Archiv enthält keine ONLB-/ONLV-Datei.');
  const teile = namen.map((n) => importFile(n.split('/').pop()!, decodeXml(files[n]!)));
  const lbs = teile.filter((t) => t.art === 'leistungsbuch');
  if (lbs.length) {
    const lb = mergeLeistungsbuecher(lbs);
    lb.quelle = { ...lb.quelle!, dateiname };
    return lb;
  }
  if (teile.length > 1) throw new Error('Das ZIP-Archiv enthält mehrere LVs; bitte einzeln importieren.');
  return teile[0]!;
}

function verbindungVon(req: FastifyRequest): string | undefined {
  const v = req.headers['x-verbindung'];
  return typeof v === 'string' ? v : undefined;
}

function safeFilename(s: string): string {
  return s.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 100) || 'LV';
}

export { detectFormat };
