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
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';
import {
  fibuEintragen, fibuLesen, fibuRechnung, fibuSchreiben, inRechnungsverwaltung, naechsteRechnungsnummer, type FibuSammeldatei, type RechnungSummenOptionen,
  bimModellInfo,
  ifcLesenMitNetz,
  type BimModell,
  type BimNetz,
  alsLeistungsbuch,
  allePositionen,
  kostenverfolgung,
  kostenAnteile,
  kostenEintraegeAusZeilen,
  kostenplanSummen,
  planungRechnen,
  leererKostenplan,
  leeresProjektkonto,
  projektkonto,
  auftragnehmerAusLvs,
  partnerName,
  lvKennzahlen,
  preisdatenbank,
  preisSchluessel,
  type Kostenplan,
  type Preisdatenbank,
  type Preisstatistik,
  angebotAusLv,
  angebotAusTabelle,
  auftragsLv,
  vergabeeinheitenStand,
  vergabeeinheitLv,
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
  type Bautagebuch,
  type Partner,
  type LbAuswahl,
  type UebernahmeOptionen,
  type Leistungsverzeichnis,
} from '@ausschreibung/core';
import { exportXlsx } from '@ausschreibung/core/export/xlsx';
import { exportPdf } from '@ausschreibung/core/export/pdf';
import { exportDocx } from '@ausschreibung/core/export/docx';
import { exportAbcXlsx, exportAbweichungsanalysePdf, exportIdentePdf, exportVariantenPdf, exportPreisspiegelLgPdf, exportPreisspiegelPdf, exportPreisspiegelXlsx } from '@ausschreibung/core/export/preisspiegel';
import { exportLeistungsmeldungXlsx, exportRechnungPdf } from '@ausschreibung/core/export/rechnung';
import { exportEbInterface, type EbPartei, type EbUeberschreibungen } from '@ausschreibung/core/export/ebinterface';
import { exportAngebotsbuchXlsx, exportControllingXlsx, exportNuPreisspiegelXlsx, exportStundenvorgabeXlsx, exportVorgabeLvPdf, exportVorgabescheinePdf, exportDeckungsbeitragXlsx } from '@ausschreibung/core/export/unternehmer';
import { angebotsbuchEintrag, angebotsbuchTermine, haftbriefEintraege, haftbriefTermine, kalenderIcs, type AngebotsbuchEintrag, type HaftbriefEintrag } from '@ausschreibung/core';
import { exportLvVergleichPdf, exportLvVergleichXlsx, exportNachtragshistoriePdf, exportTopsXlsx, exportUebersetzungXlsx, uebersetzungAusXlsx } from '@ausschreibung/core/export/werkzeuge';
import { A2063_AKTUELL, istA2063Version, istOnlvArt, onlvArtVon, zusatzangebotNummer, lbNummernVon, lvAusStamm, mengenbasisAus, datentraegerPruefen, exportOnre, lvAusOnre, lvInZweitsprache, onreLesen, teilLv } from '@ausschreibung/core';
import { csvZeilen, lvAusCsv, lvAusXlsx, zeilenAusXlsx } from '@ausschreibung/core/tabelle-import';
import { datanormLesen, datanormText, preislisteAusZeilen, type K3Satz, type Preisliste, type StammdatenArt } from '@ausschreibung/core';
import type { Preisindex, PreisspeicherEinstellung } from '@ausschreibung/core';
import { STAMMDATEN_ARTEN, type StammdatenDokument, type StammdatenRepository } from './stammdaten-repository.js';
import { exportKostensplitPdf, exportKostensplitXlsx } from '@ausschreibung/core/export/kostensplit';
import { exportAufklaerungDocx, exportAufklaerungPdf } from '@ausschreibung/core/export/aufklaerung';
import { exportOeffnungsprotokollDocx, exportOeffnungsprotokollPdf, exportVergabevermerkDocx, exportVergabevermerkPdf } from '@ausschreibung/core/export/vergabevermerk';
import { exportAusmassPdf } from '@ausschreibung/core/export/ausmass';
import { exportTarifrechnungPdf, exportTarifStatistikXlsx } from '@ausschreibung/core/export/kontrahenten';
import { exportAusschreibungslistePdf, LISTEN_TITEL, type ListenArt } from '@ausschreibung/core/export/listen';
import { exportAufmassblaetterPdf, exportMengenvergleichXlsx, exportSummenblattPdf, exportSummenblattXlsx } from '@ausschreibung/core/export/aufmassblatt';
import { exportK3SatzXlsx, exportKalkulationXlsx, kBlaetterAusXlsx } from '@ausschreibung/core/export/kalkulation';
import { exportKostenXlsx, exportPlanungXlsx } from '@ausschreibung/core/export/kosten';
import { exportBautagebuchPdf } from '@ausschreibung/core/export/bautagebuch';
import { exportBimXlsx } from '@ausschreibung/core/export/bim';
import type { BimRepository } from './bim-repository.js';
import { EREIGNISSE, neuerWebhook, webhookPruefen, WebhookVersand, type Ereignis, type WebhookRepository } from './webhooks.js';
import { apiDokumentation } from './openapi.js';
import type { PmVerbindung } from './pm.js';
import type { Mailer } from './mail.js';
import { Bremse, istLokaleAdresse, VERTRAUTE_PROXYS } from './sicherheit.js';
import { createHash } from 'node:crypto';
import { tabelleAusXlsx } from '@ausschreibung/core/angebot-xlsx';
import { VersionConflictError, PROJEKT_MODULE, type Bearbeiter, type StoredLv, type LvRepository, type ProjektModul, type Projekt, type ProjektRepository } from './repository.js';
import { BenutzerService, darf, EingabeFehler, PROJEKT_ROLLEN, ROLLEN, rolleImProjekt, type ProjektRolle, SESSION_COOKIE, SESSION_MAX_AGE, type Benutzer, type PasswortZweck, type Rolle } from './auth.js';
import { EventHub } from './events.js';

export interface AppOptions {
  repo: LvRepository;
  /** E-Mail-Versand für Einladungen und „Passwort vergessen“ */
  mailer?: Mailer;
  /** Öffentliche Adresse des Programms für Links in E-Mails, z. B. https://firma.synology.me:8444 */
  oeffentlicheUrl?: string;
  projekte?: ProjektRepository;
  /** Ablage der BIM-Modelle */
  bim?: BimRepository;
  /** Webhooks für verbundene Programme */
  webhooks?: WebhookRepository;
  /** Stammdaten (Preislisten, Betriebsmittel, Lieferanten, Bauelemente) */
  stammdaten?: StammdatenRepository;
  /** Wartezeiten zwischen Zustellversuchen (ms), für Tests */
  webhookWartezeiten?: number[];
  /** Erlaubte Seiten für das Einbetten der Oberfläche (CSP frame-ancestors), z.B. „https://pm.firma.at“ */
  einbettenErlaubt?: string;
  /** Verbindung zum Projektmanagement (Anmeldung, Firmen) */
  pm?: PmVerbindung;
  /** SameSite des Sitzungs-Cookies; „none“ für das Einbetten in eine fremde Website (nur mit HTTPS) */
  cookieSameSite?: 'strict' | 'lax' | 'none';
  /** Benutzerverwaltung; ohne = Einzelplatzbetrieb ohne Anmeldung */
  benutzer?: BenutzerService;
  /** Verzeichnis mit der gebauten Web-Oberfläche (optional) */
  webDir?: string;
  /** Pfad der projektübergreifenden FIBU-Sammeldatei (XML); ohne = keine FIBU-Schnittstelle */
  fibuDatei?: string;
  logger?: boolean;
  /** Cookies nur über HTTPS senden (hinter einem TLS-Proxy einschalten) */
  secureCookies?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    benutzer?: Benutzer;
  }
  interface FastifyInstance {
    /** Webhook-Zustellung (für Tests: await app.webhookVersand?.fertig()) */
    webhookVersand?: WebhookVersand;
  }
}

/** LV-Ablage, die bei Änderungen Ereignisse meldet */
function lvMitEreignissen(inner: LvRepository, melden: (e: Ereignis, d: Record<string, unknown>, mandantId?: string) => void): LvRepository {
  const daten = (s: StoredLv) => ({ lvId: s.lv.id, art: s.lv.art, projektId: s.lv.projektId, externeId: s.lv.externeId, version: s.version, von: s.geaendertVon });
  const r: LvRepository & { protokoll?: unknown } = {
    list: (f) => inner.list(f),
    get: (id) => inner.get(id),
    async save(lv, expectedVersion, von) {
      const s = await inner.save(lv, expectedVersion, von);
      melden(s.version === 1 ? 'lv.angelegt' : 'lv.geaendert', daten(s), s.lv.mandantId);
      return s;
    },
    async delete(id) {
      const vorher = await inner.get(id).catch(() => undefined);
      const ok = await inner.delete(id);
      if (ok && vorher) melden('lv.geloescht', { lvId: id, art: vorher.lv.art, projektId: vorher.lv.projektId, externeId: vorher.lv.externeId }, vorher.lv.mandantId);
      return ok;
    },
  };
  const p = (inner as { protokoll?: (id: string) => Promise<unknown[]> }).protokoll;
  if (p) r.protokoll = p.bind(inner);
  return r;
}

function projekteMitEreignissen(inner: ProjektRepository, melden: (e: Ereignis, d: Record<string, unknown>, mandantId?: string) => void): ProjektRepository {
  const daten = (p: Projekt) => ({ projektId: p.id, externeId: p.externeId, nummer: p.nummer, name: p.name });
  return {
    list: () => inner.list(),
    get: (id) => inner.get(id),
    async save(p) {
      const vorher = await inner.get(p.id);
      const s = await inner.save(p);
      melden(vorher ? 'projekt.geaendert' : 'projekt.angelegt', daten(s), s.mandantId);
      return s;
    },
    async remove(id) {
      const vorher = await inner.get(id);
      const ok = await inner.remove(id);
      if (ok && vorher) melden('projekt.geloescht', daten(vorher), vorher.mandantId);
      return ok;
    },
  };
}

/** Größte Anfrage ohne Anmeldung (Anmeldedaten, Passwort-Links) */
const OHNE_ANMELDUNG_MAX_BYTES = 16 * 1024;

const EINZELPLATZ: Benutzer = { id: 'lokal', email: '', name: 'Lokal', rolle: 'admin', aktiv: true, mandantId: null };

export async function buildApp({ mailer, oeffentlicheUrl, repo: lvRepo, projekte: projektRepo, bim, webhooks, webhookWartezeiten, einbettenErlaubt, pm, stammdaten, cookieSameSite = 'lax', benutzer: users, webDir, fibuDatei, logger = false, secureCookies = false }: AppOptions): Promise<FastifyInstance> {
  // Hinter dem Reverse Proxy der NAS: echte Client-Adresse und HTTPS aus X-Forwarded-* (nur von privaten Adressen)
  const app = Fastify({ logger, bodyLimit: 100 * 1024 * 1024, trustProxy: VERTRAUTE_PROXYS });
  const versand = webhooks ? new WebhookVersand(webhooks, { wartezeiten: webhookWartezeiten, log: (m) => app.log.warn(m) }) : undefined;
  app.decorate('webhookVersand', versand);
  const melden = (e: Ereignis, d: Record<string, unknown>, mandantId?: string) => versand?.ausloesen(e, d, mandantId);
  const repo = versand ? lvMitEreignissen(lvRepo, melden) : lvRepo;
  const projekte = projektRepo && versand ? projekteMitEreignissen(projektRepo, melden) : projektRepo;
  await apiDokumentation(app);
  await app.register(fastifyCookie);
  // Leistungsbücher sind als JSON >10 MB – komprimiert ca. 1 MB. SSE nicht komprimieren.
  await app.register(fastifyCompress, { global: true, threshold: 2048, customTypes: /^(application\/json|text\/html|application\/javascript|text\/css|application\/xml)/ });
  const hub = new EventHub();

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  // --- Anmeldung -----------------------------------------------------------
  app.addHook('onRequest', async (req, reply) => {
    if (!users) {
      // Einzelplatz hat keine Anmeldung: nur aus dem eigenen Netz erreichbar
      if (!istLokaleAdresse(req.ip)) return reply.code(403).send({ fehler: 'Der Einzelplatzbetrieb ist nur im eigenen Netz erreichbar.' });
      req.benutzer = EINZELPLATZ;
      return;
    }
    // Andere Programme: API-Schlüssel als „Authorization: Bearer asp_…“ oder „X-API-Key: asp_…“
    const auth = req.headers.authorization;
    const schluessel = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : (req.headers['x-api-key'] as string | undefined);
    req.benutzer = schluessel ? await users.ausSchluessel(schluessel) : await users.ausSitzung(req.cookies[SESSION_COOKIE]);
    if (req.benutzer) return;
    // Ohne Anmeldung nur kleine Anfragen (Anmeldung, Passwort-Links); große Uploads erst nach der Anmeldung
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const laenge = Number(req.headers['content-length'] ?? NaN);
      if (!(laenge <= OHNE_ANMELDUNG_MAX_BYTES)) return reply.code(413).send({ fehler: 'Bitte zuerst anmelden.' });
    }
    // Die API-Beschreibung nur für angemeldete Benutzer
    if (req.url.startsWith('/api/docs') || req.url.startsWith('/api/openapi')) return reply.code(401).send({ fehler: 'Bitte anmelden.' });
  });

  const bearbeiter = (req: FastifyRequest): Bearbeiter | undefined =>
    users && req.benutzer ? { id: req.benutzer.id, name: req.benutzer.name } : undefined;

  /** Prüft die Rolle; sendet 401/403 und gibt false zurück, wenn nicht erlaubt. */
  const erlaubt = (req: FastifyRequest, reply: FastifyReply, rolle: Rolle): boolean => {
    if (!req.benutzer) { reply.code(401).send({ fehler: 'Bitte anmelden.' }); return false; }
    if (!darf(req.benutzer, rolle)) { reply.code(403).send({ fehler: 'Dafür fehlt Ihnen die Berechtigung.' }); return false; }
    return true;
  };

  // --- Mandanten: getrennte Datenbereiche ----------------------------------
  // Benutzer mit Mandant sehen nur Projekte und LVs ihres Mandanten sowie
  // Leistungsbücher ohne Mandant (gemeinsam genutzt, nur lesend).
  // Benutzer ohne Mandant (Systembenutzer) sehen alles.
  const mandantVon = (req: FastifyRequest): string | undefined => req.benutzer?.mandantId ?? undefined;
  const sieht = (req: FastifyRequest, d: { mandantId?: string; art?: string }) => {
    const m = mandantVon(req);
    return !m || d.mandantId === m || (d.art === 'leistungsbuch' && !d.mandantId);
  };
  const darfAendern = (req: FastifyRequest, d: { mandantId?: string }) => {
    const m = mandantVon(req);
    return !m || d.mandantId === m;
  };
  const systemAdmin = (req: FastifyRequest) => darf(req.benutzer, 'admin') && !mandantVon(req);

  // --- Rechte je Projekt ----------------------------------------------------
  // Beschränkte Benutzer sehen nur freigegebene Projekte und deren LVs, mit der
  // Rolle je Projekt (höchstens der eigenen). Leistungsbücher bleiben sichtbar;
  // LVs ohne Projekt sehen sie nicht.
  const mindestens = (r: Rolle | undefined, min: Rolle) => !!r && ROLLEN.indexOf(r) >= ROLLEN.indexOf(min);
  const beschraenkt = (req: FastifyRequest) => !!req.benutzer?.projekteBeschraenkt && req.benutzer.rolle !== 'admin';
  const siehtProjekt = (req: FastifyRequest, p: { id: string; mandantId?: string }) => sieht(req, p) && !!rolleImProjekt(req.benutzer, p.id);
  const aendertProjekt = (req: FastifyRequest, p: { id: string; mandantId?: string }) => darfAendern(req, p) && mindestens(rolleImProjekt(req.benutzer, p.id), 'bearbeiter');
  const siehtLv = (req: FastifyRequest, l: { art?: string; projektId?: string; mandantId?: string }) =>
    sieht(req, l) && (l.art === 'leistungsbuch' || !!rolleImProjekt(req.benutzer, l.projektId));
  const aendertLv = (req: FastifyRequest, l: { art?: string; projektId?: string; mandantId?: string }) =>
    darfAendern(req, l) && (l.art === 'leistungsbuch' || mindestens(rolleImProjekt(req.benutzer, l.projektId), 'bearbeiter'));
  /** Projekt-Leser: Daten ansehen und ausgeben, aber nichts anlegen oder ändern */
  const nurLesend = (req: FastifyRequest, l: { art?: string; projektId?: string }) =>
    l.art !== 'leistungsbuch' && !mindestens(rolleImProjekt(req.benutzer, l.projektId), 'bearbeiter');
  const ohneLvRecht = (l: { art?: string }) =>
    l.art === 'leistungsbuch' ? 'Dieses Leistungsbuch wird gemeinsam genutzt und kann nur gelesen werden.' : 'In diesem Projekt dürfen Sie nur lesen.';

  const setSession = (reply: FastifyReply, token: string) =>
    reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: cookieSameSite, path: '/', maxAge: SESSION_MAX_AGE, secure: secureCookies || cookieSameSite === 'none' || reply.request.protocol === 'https' });
  const sitzungsKennung = (req: FastifyRequest) => createHash('sha256').update(req.cookies[SESSION_COOKIE] ?? '').digest('hex');

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/auth/status', async (req) => ({
    anmeldungAktiv: !!users,
    einrichtungNoetig: users ? (await users.anzahl()) === 0 : false,
    /** „Passwort vergessen“ ist nur mit eingerichtetem E-Mail-Versand möglich */
    mailAktiv: !!users && !!mailer,
    benutzer: req.benutzer ?? null,
    /** Herkunft des Projektmanagements für die Anmeldung in der eingebetteten Oberfläche */
    pm: pm ? { origin: pm.origin, origins: pm.origins } : null,
  }));

  // Einbetten der Oberfläche in andere Programme (z.B. als Reiter im Projektmanagement)
  const rahmen = [...(pm?.origins ?? []), ...(einbettenErlaubt ?? '').split(/[\s,]+/)].filter(Boolean).join(' ');
  app.addHook('onSend', async (req, reply, payload) => {
    if (!req.url.startsWith('/api/')) reply.header('Content-Security-Policy', `frame-ancestors 'self'${rahmen ? ` ${rahmen}` : ''}; base-uri 'self'; object-src 'none'`);
    // Sicherheits-Kopfzeilen: keine fremde Typ-Deutung, keine Adresse (mit Passwort-Link) an fremde Seiten, HTTPS erzwingen
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    if (req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=15552000');
    // Daten der API nicht in Zwischenspeichern ablegen
    if (req.url.startsWith('/api/') && !reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // Anfragen über die öffentliche Adresse gelten immer als „von außen“, auch wenn der Proxy die Client-Adresse nicht weitergibt
  const oeffentlicherHost = (() => { try { return oeffentlicheUrl ? new URL(oeffentlicheUrl).host.toLowerCase() : undefined; } catch { return undefined; } })();
  const ausEigenemNetz = (req: FastifyRequest) =>
    istLokaleAdresse(req.ip) && !(oeffentlicherHost && String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').toLowerCase() === oeffentlicherHost);

  // --- Schutz vor durchprobierten Passwörtern und Links -------------------
  // 5 Fehlversuche je Adresse bzw. E-Mail in 15 Minuten → 15 Minuten Sperre, jede weitere doppelt so lang (max. 24 h)
  const bremse = new Bremse({ max: 5, fensterMs: 15 * 60_000, sperreMs: 15 * 60_000, maxSperreMs: 24 * 3600_000 });
  // Je Adresse höchstens 30 Fehlversuche (z. B. verschiedene E-Mail-Adressen) in einer Stunde
  const bremseIp = new Bremse({ max: 30, fensterMs: 3600_000, sperreMs: 3600_000, maxSperreMs: 24 * 3600_000 });
  const gebremst = (reply: FastifyReply, sek: number) =>
    reply.code(429).header('Retry-After', String(sek)).send({ fehler: `Zu viele Versuche. Bitte in ${sek > 90 ? `${Math.ceil(sek / 60)} Minuten` : `${sek} Sekunden`} erneut versuchen.` });
  const ipKey = (req: FastifyRequest) => `ip:${req.ip}`;
  const mailKey = (email: unknown) => `mail:${String(email ?? '').trim().toLowerCase()}`;

  /** Anmeldung über das Projektmanagement: dessen Token wird dort geprüft */
  app.post<{ Body: { token?: string } }>('/api/auth/pm', async (req, reply) => {
    if (!pm) return reply.code(501).send({ fehler: 'Keine Verbindung zum Projektmanagement eingerichtet.' });
    if (!req.body?.token) return reply.code(400).send({ fehler: 'Token fehlt.' });
    if (!users) {
      // Einzelplatz: keine Benutzer, nur das Token für Firmenabfragen merken
      pm.merken(sitzungsKennung(req), req.body.token);
      return EINZELPLATZ;
    }
    const sperre = bremseIp.gesperrt(ipKey(req));
    if (sperre) return gebremst(reply, sperre);
    const b = await pm.pruefen(req.body.token);
    if ('fehler' in b) { bremseIp.fehlschlag(ipKey(req)); return reply.code(401).send({ fehler: b.fehler }); }
    const s = await users.externAnmelden(b);
    if (!s) return reply.code(403).send({ fehler: 'Ihr Konto ist in der Ausschreibung deaktiviert.' });
    setSession(reply, s.token);
    pm.merken(createHash('sha256').update(s.token).digest('hex'), req.body.token);
    return s.benutzer;
  });

  /** Firmen mit Kontakten aus dem Projektmanagement */
  app.get('/api/pm/firmen', async (req, reply) => {
    if (!pm) return reply.code(501).send({ fehler: 'Keine Verbindung zum Projektmanagement eingerichtet.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const f = await pm.firmen(sitzungsKennung(req));
    if (!f) return reply.code(409).send({ fehler: 'Bitte die Ausschreibung aus dem Projektmanagement öffnen, um dessen Firmen zu sehen.' });
    return f;
  });

  // --- API-Schlüssel ----------------------------------------------------------
  app.get('/api/schluessel', async (req, reply) => {
    if (!users) return reply.code(501).send({ fehler: 'Im Einzelplatzbetrieb ist keine Anmeldung nötig.' });
    if (!erlaubt(req, reply, 'leser')) return;
    return users.schluesselListe(systemAdmin(req) ? undefined : req.benutzer!.id);
  });

  app.post<{ Body: { name: string; rolle?: Rolle } }>('/api/schluessel', async (req, reply) => {
    if (!users) return reply.code(501).send({ fehler: 'Im Einzelplatzbetrieb ist keine Anmeldung nötig.' });
    if (!erlaubt(req, reply, 'leser')) return;
    // Schlüssel nur mit echter Anmeldung anlegen, nicht mit einem anderen Schlüssel
    if (req.headers.authorization || req.headers['x-api-key']) return reply.code(403).send({ fehler: 'API-Schlüssel können nur in der Oberfläche angelegt werden.' });
    try {
      return reply.code(201).send(await users.schluesselAnlegen(req.benutzer!, req.body?.name, req.body?.rolle ?? 'leser'));
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  app.delete<{ Params: { id: string } }>('/api/schluessel/:id', async (req, reply) => {
    if (!users) return reply.code(501).send({ fehler: 'Im Einzelplatzbetrieb ist keine Anmeldung nötig.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const ok = await users.schluesselLoeschen(req.params.id, systemAdmin(req) ? undefined : req.benutzer!.id);
    return reply.code(ok ? 204 : 404).send();
  });

  // --- Webhooks ---------------------------------------------------------------
  type WebhookDaten = { url?: string; ereignisse?: string[]; beschreibung?: string; aktiv?: boolean; mandantId?: string | null };
  const webhookSichtbar = (req: FastifyRequest, w: { mandantId?: string }) => !mandantVon(req) || w.mandantId === mandantVon(req);
  const ohneGeheimnis = <T extends { geheimnis: string }>(w: T) => ({ ...w, geheimnis: undefined });

  app.get('/api/webhooks/ereignisse', async () => EREIGNISSE);

  app.get('/api/webhooks', async (req, reply) => {
    if (!webhooks) return reply.code(501).send({ fehler: 'Webhooks sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'admin')) return;
    return (await webhooks.liste()).filter((w) => webhookSichtbar(req, w)).map(ohneGeheimnis);
  });

  app.post<{ Body: WebhookDaten }>('/api/webhooks', async (req, reply) => {
    if (!webhooks) return reply.code(501).send({ fehler: 'Webhooks sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'admin')) return;
    const f = webhookPruefen(req.body ?? {});
    if (f) return reply.code(400).send({ fehler: f });
    const w = neuerWebhook({ url: req.body.url!, ereignisse: req.body.ereignisse, beschreibung: req.body.beschreibung?.trim() || undefined, mandantId: mandantVon(req) ?? (req.body.mandantId || undefined) });
    await webhooks.speichern(w);
    // Das Geheimnis wird nur beim Anlegen gezeigt
    return reply.code(201).send(w);
  });

  app.patch<{ Params: { id: string }; Body: WebhookDaten }>('/api/webhooks/:id', async (req, reply) => {
    if (!webhooks) return reply.code(501).send({ fehler: 'Webhooks sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'admin')) return;
    const w = (await webhooks.liste()).find((x) => x.id === req.params.id && webhookSichtbar(req, x));
    if (!w) return reply.code(404).send({ fehler: 'Webhook nicht gefunden' });
    const neu = { ...w, ...(req.body?.url !== undefined ? { url: req.body.url } : {}), ...(req.body?.ereignisse ? { ereignisse: req.body.ereignisse.length ? req.body.ereignisse : ['*'] } : {}),
      ...(req.body?.aktiv !== undefined ? { aktiv: !!req.body.aktiv } : {}), ...(req.body?.beschreibung !== undefined ? { beschreibung: req.body.beschreibung.trim() || undefined } : {}) };
    const f = webhookPruefen(neu);
    if (f) return reply.code(400).send({ fehler: f });
    await webhooks.speichern(neu);
    return ohneGeheimnis(neu);
  });

  app.delete<{ Params: { id: string } }>('/api/webhooks/:id', async (req, reply) => {
    if (!webhooks) return reply.code(501).send({ fehler: 'Webhooks sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'admin')) return;
    const w = (await webhooks.liste()).find((x) => x.id === req.params.id && webhookSichtbar(req, x));
    if (!w) return reply.code(404).send({ fehler: 'Webhook nicht gefunden' });
    await webhooks.loeschen(w.id);
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>('/api/webhooks/:id/test', async (req, reply) => {
    if (!webhooks || !versand) return reply.code(501).send({ fehler: 'Webhooks sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'admin')) return;
    const w = (await webhooks.liste()).find((x) => x.id === req.params.id && webhookSichtbar(req, x));
    if (!w) return reply.code(404).send({ fehler: 'Webhook nicht gefunden' });
    const status = await versand.zustellen(w, { id: randomUUID(), ereignis: 'test', zeitpunkt: new Date().toISOString(), daten: { nachricht: 'Testnachricht der Ausschreibung' } });
    return { status, ok: /^2\d\d$/.test(status) };
  });

  /** Ersteinrichtung: legt den ersten Administrator an (nur solange es keine Benutzer gibt). */
  app.post<{ Body: { email: string; name: string; passwort: string } }>('/api/auth/einrichten', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if ((await users.anzahl()) > 0) return reply.code(409).send({ fehler: 'Die Einrichtung ist bereits abgeschlossen.' });
    // Das erste Administratorkonto nur aus dem eigenen Netz anlegen (nicht über die öffentliche Adresse)
    if (!ausEigenemNetz(req)) return reply.code(403).send({ fehler: 'Die Ersteinrichtung ist nur im eigenen Netz möglich.' });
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
    const sperre = Math.max(bremse.gesperrt(ipKey(req), mailKey(req.body?.email)), bremseIp.gesperrt(ipKey(req)));
    if (sperre) return gebremst(reply, sperre);
    const s = await users.anmelden(req.body?.email, req.body?.passwort);
    if (!s) {
      bremse.fehlschlag(ipKey(req), mailKey(req.body?.email));
      bremseIp.fehlschlag(ipKey(req));
      req.log.warn(`Anmeldung fehlgeschlagen: ${String(req.body?.email ?? '').slice(0, 80)} von ${req.ip}`);
      return reply.code(401).send({ fehler: 'E-Mail oder Passwort ist falsch.' });
    }
    bremse.erfolg(mailKey(req.body?.email));
    setSession(reply, s.token);
    return s.benutzer;
  });

  app.post('/api/auth/abmelden', async (req, reply) => {
    pm?.vergessen(sitzungsKennung(req));
    await users?.abmelden(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // --- Passwort selbst festlegen, ändern und zurücksetzen ------------------
  /** Link zum Festlegen des Passworts: öffentliche Adresse oder die Adresse dieser Anfrage */
  const passwortUrl = (req: FastifyRequest, token: string) => {
    // Hinter einem Reverse Proxy kennt der Browser die richtige Adresse (Origin), der Server oft nicht
    const origin = typeof req.headers.origin === 'string' && /^https?:\/\/[^/]+$/.test(req.headers.origin) ? req.headers.origin : undefined;
    const basis = (oeffentlicheUrl || origin || `${req.protocol}://${req.headers.host ?? 'localhost'}`).replace(/\/+$/, '');
    return `${basis}/?passwort=${encodeURIComponent(token)}`;
  };
  const passwortMail = async (req: FastifyRequest, b: Benutzer, zweck: PasswortZweck, link: string) => {
    if (!mailer) return false;
    const text = zweck === 'einladung'
      ? `Guten Tag ${b.name},\n\nfür Sie wurde ein Zugang zum Ausschreibungsprogramm angelegt (Anmeldung mit ${b.email}).\nBitte legen Sie über diesen Link Ihr Passwort fest (gültig 7 Tage):\n\n${link}\n`
      : `Guten Tag ${b.name},\n\nüber diesen Link können Sie ein neues Passwort für das Ausschreibungsprogramm festlegen (gültig 2 Stunden):\n\n${link}\n\nFalls Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren.\n`;
    try {
      await mailer.senden(b.email, zweck === 'einladung' ? 'Ihr Zugang zum Ausschreibungsprogramm' : 'Passwort zurücksetzen', text);
      return true;
    } catch (e) {
      req.log.warn(`E-Mail an ${b.email} nicht gesendet: ${(e as Error).message}`);
      return false;
    }
  };

  /** Testmail an die eigene Adresse, um die SMTP-Einstellungen zu prüfen */
  app.post('/api/mail/test', async (req, reply) => {
    if (!erlaubt(req, reply, 'admin')) return;
    if (!mailer) return reply.code(501).send({ fehler: 'Der E-Mail-Versand ist nicht eingerichtet (SMTP_HOST fehlt in der Compose-Datei).' });
    if (!req.benutzer?.email) return reply.code(400).send({ fehler: 'Ihr Konto hat keine E-Mail-Adresse.' });
    try {
      await mailer.senden(req.benutzer.email, 'Testmail aus dem Ausschreibungsprogramm',
        `Guten Tag ${req.benutzer.name},\n\nder E-Mail-Versand des Ausschreibungsprogramms funktioniert.\nEinladungen und „Passwort vergessen“ werden ab jetzt per E-Mail verschickt.\n`);
      return { gesendet: true, an: req.benutzer.email };
    } catch (e) {
      return reply.code(502).send({ fehler: `Die E-Mail konnte nicht gesendet werden: ${(e as Error).message}` });
    }
  });

  app.post<{ Body: { alt?: string; neu?: string } }>('/api/ich/passwort', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!req.benutzer || req.benutzer.id === EINZELPLATZ.id) return reply.code(401).send({ fehler: 'Nicht angemeldet' });
    try {
      const sperre = bremse.gesperrt(`ich:${req.benutzer.id}`);
      if (sperre) return gebremst(reply, sperre);
      await users.passwortAendern(req.benutzer.id, req.body?.alt ?? '', req.body?.neu ?? '', req.cookies[SESSION_COOKIE]);
      bremse.erfolg(`ich:${req.benutzer.id}`);
      return { ok: true };
    } catch (e) {
      if (e instanceof EingabeFehler && /bisherige/.test(e.message)) bremse.fehlschlag(`ich:${req.benutzer.id}`);
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  app.post<{ Body: { email?: string } }>('/api/auth/passwort-vergessen', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!mailer) return reply.code(501).send({ fehler: 'Der E-Mail-Versand ist nicht eingerichtet. Bitte wenden Sie sich an Ihren Administrator.' });
    // Höchstens 5 Anforderungen je Adresse bzw. E-Mail in 15 Minuten (kein Mail-Bombing)
    const sperre = bremse.gesperrt(`vergessen:${req.ip}`, `vergessen-${mailKey(req.body?.email)}`);
    if (sperre) return gebremst(reply, sperre);
    bremse.fehlschlag(`vergessen:${req.ip}`, `vergessen-${mailKey(req.body?.email)}`);
    const b = await users.perEmail(req.body?.email ?? '');
    // Immer dieselbe Antwort, damit nicht erkennbar ist, ob es die Adresse gibt
    if (b?.aktiv) await passwortMail(req, b, 'zuruecksetzen', passwortUrl(req, await users.passwortLinkAnlegen(b.id, 'zuruecksetzen')));
    return { ok: true };
  });

  app.get<{ Params: { token: string } }>('/api/auth/passwort-link/:token', async (req, reply) => {
    const sperre = bremseIp.gesperrt(ipKey(req));
    if (sperre) return gebremst(reply, sperre);
    const l = users && (await users.passwortLink(req.params.token));
    if (!l) bremseIp.fehlschlag(ipKey(req));
    if (!l) return reply.code(404).send({ fehler: 'Der Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen an.' });
    return { name: l.benutzer.name, email: l.benutzer.email, zweck: l.zweck };
  });

  app.post<{ Body: { token?: string; passwort?: string } }>('/api/auth/passwort-link', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    try {
      const sperre = bremseIp.gesperrt(ipKey(req));
      if (sperre) return gebremst(reply, sperre);
      if (!(await users.passwortLink(req.body?.token ?? ''))) bremseIp.fehlschlag(ipKey(req));
      const s = await users.passwortUeberLink(req.body?.token ?? '', req.body?.passwort ?? '');
      setSession(reply, s.token);
      return s.benutzer;
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  /** Admin: Link zum Festlegen des Passworts erzeugen und – wenn möglich – per E-Mail senden */
  app.post<{ Params: { id: string } }>('/api/benutzer/:id/passwort-link', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    const b = await users.get(req.params.id);
    if (!b || (mandantVon(req) && b.mandantId !== mandantVon(req))) return reply.code(404).send({ fehler: 'Benutzer nicht gefunden' });
    if (!b.aktiv) return reply.code(400).send({ fehler: 'Der Benutzer ist deaktiviert.' });
    const link = passwortUrl(req, await users.passwortLinkAnlegen(b.id, 'einladung'));
    return { link, gesendet: await passwortMail(req, b, 'einladung', link) };
  });

  // --- Benutzerverwaltung (Admin) -----------------------------------------
  app.get('/api/benutzer', async (req, reply) => {
    if (!users) return [];
    if (!erlaubt(req, reply, 'admin')) return;
    const m = mandantVon(req);
    return (await users.liste()).filter((b) => !m || b.mandantId === m);
  });

  // --- Mandanten (nur Systemadministratoren) ------------------------------
  app.get('/api/mandanten', async (req, reply) => {
    if (!users) return [];
    if (!erlaubt(req, reply, 'leser')) return;
    const alle = await users.mandanten();
    const m = mandantVon(req);
    return m ? alle.filter((x) => x.id === m) : alle;
  });

  app.post<{ Body: { name: string } }>('/api/mandanten', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    if (!systemAdmin(req)) return reply.code(403).send({ fehler: 'Mandanten verwalten nur Administratoren ohne Mandant.' });
    try {
      return reply.code(201).send(await users.mandantSpeichern({ name: req.body?.name }));
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  app.patch<{ Params: { id: string }; Body: { name: string } }>('/api/mandanten/:id', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    if (!systemAdmin(req)) return reply.code(403).send({ fehler: 'Mandanten verwalten nur Administratoren ohne Mandant.' });
    if (!(await users.mandant(req.params.id))) return reply.code(404).send({ fehler: 'Mandant nicht gefunden' });
    try {
      return await users.mandantSpeichern({ id: req.params.id, name: req.body?.name });
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  app.delete<{ Params: { id: string } }>('/api/mandanten/:id', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    if (!systemAdmin(req)) return reply.code(403).send({ fehler: 'Mandanten verwalten nur Administratoren ohne Mandant.' });
    try {
      return reply.code((await users.mandantLoeschen(req.params.id)) ? 204 : 404).send();
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(409).send({ fehler: e.message });
      throw e;
    }
  });

  app.post<{ Body: { email: string; name: string; rolle: Rolle; passwort?: string; mandantId?: string | null } }>('/api/benutzer', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    // Mandanten-Administratoren legen Benutzer nur im eigenen Mandanten an
    const mandantId = systemAdmin(req) ? req.body?.mandantId ?? null : mandantVon(req)!;
    try {
      // Ohne Passwort: der Benutzer legt es selbst über einen Einladungslink fest
      const ohnePasswort = !req.body?.passwort;
      const b = await users.anlegen({ ...req.body, passwort: ohnePasswort ? randomUUID() + randomUUID() : req.body.passwort!, mandantId });
      if (!ohnePasswort) return reply.code(201).send(b);
      const link = passwortUrl(req, await users.passwortLinkAnlegen(b.id, 'einladung'));
      return reply.code(201).send({ ...b, einladung: { link, gesendet: await passwortMail(req, b, 'einladung', link) } });
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  app.patch<{ Params: { id: string }; Body: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string; mandantId: string | null }> }>(
    '/api/benutzer/:id',
    async (req, reply) => {
      if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
      const selbst = req.benutzer?.id === req.params.id;
      const nurPasswort = Object.keys(req.body ?? {}).every((k) => k === 'passwort');
      // Das eigene Passwort ändern Benutzer über /api/ich/passwort (mit dem bisherigen Passwort)
      if (!erlaubt(req, reply, 'admin')) return;
      if (selbst && (req.body.rolle && req.body.rolle !== 'admin' || req.body.aktiv === false) && req.benutzer?.rolle === 'admin') {
        return reply.code(400).send({ fehler: 'Sie können sich nicht selbst die Administratorrechte entziehen.' });
      }
      if (!selbst || !nurPasswort) {
        const ziel = await users.get(req.params.id);
        if (!ziel || (mandantVon(req) && ziel.mandantId !== mandantVon(req))) return reply.code(404).send({ fehler: 'Benutzer nicht gefunden' });
        if (req.body?.mandantId !== undefined && !systemAdmin(req)) return reply.code(403).send({ fehler: 'Den Mandanten ändern nur Administratoren ohne Mandant.' });
        if (selbst && req.body?.mandantId) return reply.code(400).send({ fehler: 'Sie können sich nicht selbst einem Mandanten zuordnen.' });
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

  /** Rechte je Projekt: Beschränkung ein/aus und freigegebene Projekte mit Rolle */
  app.put<{ Params: { id: string }; Body: { beschraenkt?: boolean; rechte?: Record<string, ProjektRolle> } }>('/api/benutzer/:id/projekte', async (req, reply) => {
    if (!users) return reply.code(400).send({ fehler: 'Benutzerverwaltung ist nicht aktiv.' });
    if (!erlaubt(req, reply, 'admin')) return;
    const ziel = await users.get(req.params.id);
    if (!ziel || (mandantVon(req) && ziel.mandantId !== mandantVon(req))) return reply.code(404).send({ fehler: 'Benutzer nicht gefunden' });
    const rechte = req.body?.rechte ?? {};
    if (typeof rechte !== 'object' || Array.isArray(rechte)) return reply.code(400).send({ fehler: 'Ungültige Projektfreigaben' });
    for (const [projektId, rolle] of Object.entries(rechte)) {
      if (!PROJEKT_ROLLEN.includes(rolle)) return reply.code(400).send({ fehler: 'Unbekannte Rolle im Projekt' });
      const p = projekte ? await projekte.get(projektId).catch(() => undefined) : undefined;
      if (!p || !sieht(req, p) || (ziel.mandantId && p.mandantId !== ziel.mandantId)) return reply.code(400).send({ fehler: 'Unbekanntes Projekt in den Freigaben' });
    }
    try {
      return await users.projektRechteSetzen(ziel.id, !!req.body?.beschraenkt, rechte);
    } catch (e) {
      if (e instanceof EingabeFehler) return reply.code(400).send({ fehler: e.message });
      throw e;
    }
  });

  /** Wer ein Projekt anlegt, darf es auch bearbeiten, auch wenn er auf freigegebene Projekte beschränkt ist */
  const eigenesProjektFreigeben = async (req: FastifyRequest, projektId: string) => {
    if (!users || !req.benutzer || !beschraenkt(req)) return;
    await users.projektRechtGeben(req.benutzer.id, projektId, 'bearbeiter');
    req.benutzer.projektRechte = { ...req.benutzer.projektRechte, [projektId]: 'bearbeiter' };
  };

  // --- Leistungsverzeichnisse ---------------------------------------------
  app.get<{ Querystring: { art?: string; projekt?: string; externeId?: string } }>('/api/lvs', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const liste = req.query.art === 'leistungsbuch'
      ? await repo.list({ art: 'leistungsbuch', externeId: req.query.externeId })
      : await repo.list({ ohneLeistungsbuecher: true, projektId: req.query.projekt, externeId: req.query.externeId });
    return liste.filter((l) => siehtLv(req, l));
  });

  /**
   * Belegte Nummern der Standard-Leistungsbücher (aus ONLB-Datenträgern, z.B. LB-HB): Grundtext- und Positionsnummern.
   * Das Programm vergibt für Z-Positionen nur Nummern, die hier nicht vorkommen.
   */
  const lbNummernCache = new Map<string, { version: number; nummern: string[] }>();
  app.get('/api/leistungsbuecher/nummern', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const lbs: { id: string; lvCode?: string; vorhaben?: string }[] = [];
    const alle = new Set<string>();
    for (const l of await repo.list({ art: 'leistungsbuch' })) {
      let c = lbNummernCache.get(l.id);
      if (!c || c.version !== l.version) {
        const s = await repo.get(l.id).catch(() => undefined);
        if (!s) continue;
        c = { version: l.version, nummern: s.lv.quelle?.format === 'ONLB' ? lbNummernVon(s.lv) : [] };
        lbNummernCache.set(l.id, c);
      }
      if (!c.nummern.length) continue;
      lbs.push({ id: l.id, lvCode: l.lvCode, vorhaben: l.vorhaben });
      for (const n of c.nummern) alle.add(n);
    }
    return { lbs, nummern: [...alle] };
  });

  /** Angebotsbuch: alle sichtbaren LVs mit Angebotsdaten (Unternehmerseite) */
  const angebotsbuch = async (req: FastifyRequest): Promise<AngebotsbuchEintrag[]> => {
    const out: AngebotsbuchEintrag[] = [];
    for (const l of (await repo.list({ ohneLeistungsbuecher: true })).filter((x) => siehtLv(req, x))) {
      const s = await repo.get(l.id).catch(() => undefined);
      const e = s?.lv.angebot ? angebotsbuchEintrag(s.lv, zusammenstellung(s.lv).gesamtpreisNetto) : undefined;
      if (e) out.push(e);
    }
    return out.sort((a, b) => (b.abgabeAm ?? '').localeCompare(a.abgabeAm ?? '') || (b.nr ?? '').localeCompare(a.nr ?? '', 'de', { numeric: true }));
  };
  app.get('/api/angebotsbuch', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return angebotsbuch(req);
  });
  app.get('/api/angebotsbuch/xlsx', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', 'attachment; filename="Angebotsbuch.xlsx"').send(await exportAngebotsbuchXlsx(await angebotsbuch(req)));
  });

  const ics = (reply: FastifyReply, name: string, text: string) =>
    reply.header('Content-Type', 'text/calendar; charset=utf-8').header('Content-Disposition', `attachment; filename="${name}.ics"`).send(text);
  app.get<{ Querystring: { erinnerung?: string } }>('/api/angebotsbuch/ics', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const t = angebotsbuchTermine(await angebotsbuch(req), { erinnerungTage: req.query.erinnerung ? Number(req.query.erinnerung) : undefined });
    return ics(reply, 'Angebotstermine', kalenderIcs(t, { name: 'Angebotstermine' }));
  });

  /** Haftbriefverwaltung: Haftbriefe aller sichtbaren LVs */
  const haftbriefe = async (req: FastifyRequest): Promise<HaftbriefEintrag[]> => {
    const lvs = [];
    for (const l of (await repo.list({ ohneLeistungsbuecher: true })).filter((x) => siehtLv(req, x))) {
      const s = await repo.get(l.id).catch(() => undefined);
      const h = s?.lv.abrechnung?.haftbriefe ?? [];
      if (h.length) lvs.push({ id: s!.lv.id, lvCode: s!.lv.kenndaten.lvCode, bezeichnung: s!.lv.kenndaten.lvBezeichnung, vorhaben: s!.lv.kenndaten.vorhaben, projektId: s!.lv.projektId, haftbriefe: h });
    }
    return haftbriefEintraege(lvs);
  };
  app.get('/api/haftbriefe', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return haftbriefe(req);
  });
  app.get<{ Querystring: { erinnerung?: string } }>('/api/haftbriefe/ics', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const t = haftbriefTermine(await haftbriefe(req), { erinnerungTage: req.query.erinnerung ? Number(req.query.erinnerung) : undefined });
    return ics(reply, 'Haftbriefe', kalenderIcs(t, { name: 'Haftbriefe' }));
  });

  // --- Projekte -------------------------------------------------------------
  type ProjektDaten = Partial<Omit<Projekt, 'id' | 'erstelltAm'>>;
  /** Projekt laden und Sichtbarkeit prüfen (sonst 404) */
  const projektLaden = async (req: FastifyRequest, reply: FastifyReply, id: string, schreiben = false) => {
    const p = await projekte!.get(id);
    if (!p || !siehtProjekt(req, p)) { reply.code(404).send({ fehler: 'Projekt nicht gefunden' }); return undefined; }
    if (schreiben && !aendertProjekt(req, p)) { reply.code(403).send({ fehler: 'In diesem Projekt dürfen Sie nur lesen.' }); return undefined; }
    return p;
  };
  /** Mandant für neue Daten: Systemadministratoren dürfen ihn wählen, sonst der eigene */
  const mandantFuerNeu = async (req: FastifyRequest, gewuenscht?: string | null): Promise<string | undefined> => {
    if (mandantVon(req)) return mandantVon(req);
    if (gewuenscht && users && (await users.mandant(gewuenscht))) return gewuenscht;
    return undefined;
  };
  const projektPruefen = (d: ProjektDaten | undefined): string | undefined =>
    !d?.name?.trim() ? 'Bitte einen Projektnamen angeben.' : undefined;
  const sauber = (d: ProjektDaten) => ({
    nummer: d.nummer?.trim() || undefined,
    name: d.name!.trim(),
    bauherr: d.bauherr?.trim() || undefined,
    ort: d.ort?.trim() || undefined,
    beschreibung: d.beschreibung?.trim() || undefined,
    externeId: d.externeId?.trim() || undefined,
  });

  app.get<{ Querystring: { externeId?: string } }>('/api/projekte', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    // Projektmodule (Bautagebuch, Partner, Konto) nicht in der Liste mitschicken
    const ext = req.query.externeId;
    return projekte ? (await projekte.list()).filter((p) => siehtProjekt(req, p) && (ext === undefined || p.externeId === ext)).map((p) => {
      const kurz: Record<string, unknown> = { ...p };
      for (const m of PROJEKT_MODULE) delete kurz[m];
      return kurz;
    }) : [];
  });

  app.post<{ Body: ProjektDaten }>('/api/projekte', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const f = projektPruefen(req.body);
    if (f) return reply.code(400).send({ fehler: f });
    const mandantId = await mandantFuerNeu(req, req.body?.mandantId);
    const neu = await projekte.save({ id: newId('p'), erstelltAm: new Date().toISOString(), ...sauber(req.body), ...(mandantId ? { mandantId } : {}) });
    await eigenesProjektFreigeben(req, neu.id);
    return reply.code(201).send(neu);
  });

  /** Projekt zu einer externen Kennung anlegen oder aktualisieren (für verbundene Programme, idempotent) */
  app.put<{ Params: { externeId: string }; Body: ProjektDaten }>('/api/projekte/extern/:externeId', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const ext = req.params.externeId.trim();
    const vorhanden = (await projekte.list()).find((p) => p.externeId === ext && siehtProjekt(req, p));
    if (vorhanden) {
      if (!aendertProjekt(req, vorhanden)) return reply.code(403).send({ fehler: 'Dafür fehlt Ihnen die Berechtigung.' });
      const merged = { ...vorhanden, ...Object.fromEntries(Object.entries(req.body ?? {}).filter(([, v]) => v !== undefined && v !== '')) };
      const s = sauber({ ...merged, externeId: ext });
      const geaendert = (['nummer', 'name', 'bauherr', 'ort', 'beschreibung'] as const).some((k) => s[k] !== vorhanden[k]);
      return geaendert ? projekte.save({ ...vorhanden, ...s }) : vorhanden;
    }
    const f = projektPruefen(req.body);
    if (f) return reply.code(400).send({ fehler: f });
    const mandantId = await mandantFuerNeu(req, req.body?.mandantId);
    const neu = await projekte.save({ id: newId('p'), erstelltAm: new Date().toISOString(), ...sauber({ ...req.body, externeId: ext }), ...(mandantId ? { mandantId } : {}) });
    await eigenesProjektFreigeben(req, neu.id);
    return reply.code(201).send(neu);
  });

  app.patch<{ Params: { id: string }; Body: ProjektDaten }>('/api/projekte/:id', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const p = await projektLaden(req, reply, req.params.id, true);
    if (!p) return;
    const merged = { ...p, ...req.body };
    const f = projektPruefen(merged);
    if (f) return reply.code(400).send({ fehler: f });
    let mandantId = p.mandantId;
    if (req.body?.mandantId !== undefined && (req.body.mandantId ?? undefined) !== p.mandantId) {
      if (!systemAdmin(req)) return reply.code(403).send({ fehler: 'Den Mandanten ändern nur Administratoren ohne Mandant.' });
      if (req.body.mandantId && !(await users?.mandant(req.body.mandantId))) return reply.code(400).send({ fehler: 'Unbekannter Mandant' });
      mandantId = req.body.mandantId || undefined;
      // LVs des Projekts wandern mit
      for (const l of await repo.list({ projektId: p.id })) {
        const s = await repo.get(l.id);
        if (s) { s.lv.mandantId = mandantId; await repo.save(s.lv, undefined, bearbeiter(req)); }
      }
    }
    const module = Object.fromEntries(PROJEKT_MODULE.filter((m) => p[m] !== undefined).map((m) => [m, p[m]]));
    return projekte.save({ ...module, id: p.id, erstelltAm: p.erstelltAm, kostenplan: p.kostenplan, ...sauber(merged), ...(mandantId ? { mandantId } : {}) });
  });

  app.get<{ Params: { id: string } }>('/api/projekte/:id', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    return projektLaden(req, reply, req.params.id);
  });

  /** Speichert ein Projektmodul (Bautagebuch, Projektpartner, Projektkonto) */
  app.put<{ Params: { id: string; name: string }; Body: unknown }>('/api/projekte/:id/modul/:name', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const name = req.params.name as ProjektModul;
    if (!PROJEKT_MODULE.includes(name)) return reply.code(404).send({ fehler: 'Unbekanntes Modul' });
    if (req.body == null || typeof req.body !== 'object') return reply.code(400).send({ fehler: 'Ungültige Daten' });
    const p = await projektLaden(req, reply, req.params.id, true);
    if (!p) return;
    if (name === 'bautagebuch') {
      // Abgeschlossene Tage dürfen nur Administratoren ändern oder löschen
      const neu = req.body as Bautagebuch;
      if (!Array.isArray(neu.eintraege)) return reply.code(400).send({ fehler: 'Ungültiges Bautagebuch' });
      if (!darf(req.benutzer, 'admin')) {
        const alt = p.bautagebuch?.eintraege ?? [];
        for (const e of alt.filter((x) => x.abgeschlossenAm)) {
          const n = neu.eintraege.find((x) => x.id === e.id);
          if (!n || JSON.stringify(n) !== JSON.stringify(e)) {
            return reply.code(409).send({ fehler: `Der Eintrag vom ${e.datum.split('-').reverse().join('.')} ist abgeschlossen und kann nur von einem Administrator geändert werden.` });
          }
        }
      }
    }
    return projekte.save({ ...p, [name]: req.body });
  });

  /** Projektkonto: Aufträge, geprüfte Rechnungen, Zahlungen und offene Beträge */
  app.get<{ Params: { id: string } }>('/api/projekte/:id/konto', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const p = await projektLaden(req, reply, req.params.id);
    if (!p) return;
    const konto = p.konto?.zahlungen ? p.konto : leeresProjektkonto();
    const lvs = await lvsLaden(p.id);
    return { konto, auswertung: projektkonto(lvs, konto), partnerVorschlaege: auftragnehmerAusLvs(p.partner?.partner ? p.partner : { partner: [] }, lvs) };
  });

  /** Alle Projektpartner der sichtbaren Projekte (Adressbuch zum Übernehmen), ohne Doppelte */
  app.get('/api/partner', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!projekte) return [];
    const gesehen = new Map<string, Partner & { projekt: string }>();
    for (const kurz of (await projekte.list()).filter((x) => siehtProjekt(req, x))) {
      const p = await projekte.get(kurz.id);
      for (const pa of p?.partner?.partner ?? []) {
        const key = `${(pa.firma ?? '').trim().toLowerCase()}|${(pa.ansprechpartner ?? '').trim().toLowerCase()}|${(pa.email ?? '').trim().toLowerCase()}`;
        if (key !== '||') gesehen.set(key, { ...pa, projekt: p!.name });
      }
    }
    return [...gesehen.values()].sort((a, b) => partnerName(a).localeCompare(partnerName(b)));
  });

  app.get<{ Params: { id: string }; Querystring: { von?: string; bis?: string } }>('/api/projekte/:id/bautagebuch.pdf', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const p = await projektLaden(req, reply, req.params.id);
    if (!p) return;
    const tb = p.bautagebuch;
    if (!tb?.eintraege?.length) return reply.code(404).send({ fehler: 'Das Bautagebuch ist leer.' });
    const titel = [p.nummer, p.name].filter(Boolean).join(' ');
    const name = safeFilename(`Bautagebuch ${titel}`);
    return reply.header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`)
      .send(await exportBautagebuchPdf(tb, titel, { von: req.query.von, bis: req.query.bis }));
  });

  app.delete<{ Params: { id: string } }>('/api/projekte/:id', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!(await projektLaden(req, reply, req.params.id, true))) return;
    const ok = await projekte.remove(req.params.id);
    if (ok) await users?.projektEntfernt(req.params.id);
    return reply.code(ok ? 204 : 404).send();
  });

  /** Alle LVs (ohne Leistungsbücher) vollständig laden, optional eines Projekts */
  const lvsLaden = async (projektId?: string, mandant?: string | null) => {
    const liste = await repo.list({ ohneLeistungsbuecher: true, projektId });
    const out: Leistungsverzeichnis[] = [];
    for (const l of liste) {
      if (mandant !== undefined && (l.mandantId ?? null) !== mandant) continue;
      const s = await repo.get(l.id).catch(() => undefined);
      if (s) out.push(s.lv);
    }
    return out;
  };

  app.put<{ Params: { id: string }; Body: Kostenplan }>('/api/projekte/:id/kostenplan', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const p = await projektLaden(req, reply, req.params.id, true);
    if (!p) return;
    const plan = req.body;
    if (!plan || !Array.isArray(plan.eintraege)) return reply.code(400).send({ fehler: 'Ungültiger Kostenplan' });
    return projekte.save({ ...p, kostenplan: plan });
  });

  /** Kostenplan und Kostenverfolgung als Excel */
  app.get<{ Params: { id: string } }>('/api/projekte/:id/kosten/xlsx', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const p = await projektLaden(req, reply, req.params.id);
    if (!p) return;
    const plan = p.kostenplan ?? leererKostenplan();
    const lvs = await lvsLaden(p.id);
    const titel = [p.nummer, p.name].filter(Boolean).join(' ');
    const buf = await exportKostenXlsx(titel, plan, kostenverfolgung(plan, lvs.map(lvKennzahlen)));
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Kosten ${titel}`.trim())}.xlsx`)
      .send(buf);
  });

  /** Kostenplan-Zeilen aus Excel oder CSV lesen (nicht speichern) */
  app.post<{ Params: { id: string }; Querystring: { dateiname?: string }; Body: Buffer }>('/api/projekte/:id/kosten/import', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    const dateiname = req.query.dateiname ?? 'kosten.xlsx';
    const bytes = new Uint8Array(req.body);
    try {
      const zeilen = /\.xlsx$/i.test(dateiname) ? await zeilenAusXlsx(bytes) : csvZeilen(new TextDecoder(bytes[0] === 0xef ? 'utf-8' : 'windows-1252').decode(bytes));
      const r = kostenEintraegeAusZeilen(zeilen);
      if (!r.eintraege.length) return reply.code(400).send({ fehler: 'Keine Kostenpositionen gefunden (erwartet: KG | Bezeichnung | Menge | EH | Kennwert | Betrag).' });
      return r;
    } catch (e) {
      return reply.code(400).send({ fehler: `Datei nicht lesbar: ${(e as Error).message}` });
    }
  });

  /** Kostenpläne anderer Projekte als Vorlage für die Verteilung einer Kostenschätzung */
  app.get('/api/kosten/vorlagen', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!projekte) return [];
    return (await projekte.list()).filter((p) => siehtProjekt(req, p) && p.kostenplan?.eintraege.length).map((p) => {
      const summen = kostenplanSummen(p.kostenplan!);
      return { projektId: p.id, name: [p.nummer, p.name].filter(Boolean).join(' '), stufe: p.kostenplan!.stufe, bgf: p.kostenplan!.bgf, summen, anteile: kostenAnteile(summen) };
    });
  });

  /** Kostenverfolgung: Kostenplan des Projekts gegen Kostenberechnung, Aufträge und Abrechnung der LVs */
  app.get<{ Params: { id: string } }>('/api/projekte/:id/kosten', async (req, reply) => {
    if (!projekte) return reply.code(501).send({ fehler: 'Projekte sind nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    const p = await projektLaden(req, reply, req.params.id);
    if (!p) return;
    const plan = p.kostenplan ?? leererKostenplan();
    const lvs = await lvsLaden(p.id);
    return { projekt: p, plan, verfolgung: kostenverfolgung(plan, lvs.map(lvKennzahlen)) };
  });

  // Preisdatenbank aus allen LVs (zwischengespeichert, nach Änderungen neu aufgebaut)
  // Je Mandant getrennt; Systembenutzer sehen die Preise aller Mandanten.
  const preisCache = new Map<string, { zeit: number; db: Preisdatenbank; ohne: Map<string, Leistungsverzeichnis> }>();
  const preisDb = async (req: FastifyRequest) => {
    const m = mandantVon(req);
    const c = preisCache.get(m ?? '');
    if (c && Date.now() - c.zeit < 60_000) return c;
    const lvs = await lvsLaden(undefined, m ?? undefined);
    const neu = { zeit: Date.now(), db: preisdatenbank(lvs), ohne: new Map(lvs.map((l) => [l.id, l])) };
    preisCache.set(m ?? '', neu);
    return neu;
  };
  app.addHook('onResponse', async (req) => {
    if (req.method !== 'GET' && (req.url.startsWith('/api/lvs') || req.url.startsWith('/api/projekte'))) preisCache.clear();
  });

  /**
   * Preise aus früheren Vergaben zu den Positionen eines LV (ohne die Angebote dieses LV). Auswahl und Preisstand
   * laut Einstellung des LV; mit `einstellung` (JSON) wird eine noch nicht gespeicherte Einstellung verwendet.
   */
  app.get<{ Params: { id: string }; Querystring: { einstellung?: string } }>('/api/lvs/:id/preise', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const s = await laden(req.params.id, reply, req);
    if (!s) return;
    const { ohne } = await preisDb(req);
    let e: PreisspeicherEinstellung = s.lv.preisspeicher ?? {};
    if (req.query.einstellung) {
      try { e = JSON.parse(req.query.einstellung) as PreisspeicherEinstellung; } catch { return reply.code(400).send({ fehler: 'Einstellung nicht lesbar' }); }
    }
    const index = e.indexId ? ((await stamm.get('preisindex', e.indexId)) as unknown as (Preisindex & { mandantId?: string }) | undefined) : undefined;
    const andere = [...ohne.values()].filter((l) => siehtLv(req, l) && l.id !== s.lv.id && l.ausschreibungId !== s.lv.id && s.lv.ausschreibungId !== l.id);
    const db = preisdatenbank(andere, { ...e, index: index && sieht(req, index) ? index.werte : undefined });
    const out: Record<string, Preisstatistik> = {};
    for (const k of allePositionen(s.lv)) {
      if (k.pos.einheit === undefined) continue;
      const st = db.get(preisSchluessel(k.nr, k.pos));
      if (st) out[k.pos.id] = st;
    }
    return out;
  });

  /** Prüft eine Projekt-ID aus der Anfrage; undefined = keine Zuordnung */
  const projektAusAnfrage = async (req: FastifyRequest, id: string | undefined): Promise<Projekt | undefined> => {
    if (!id || !projekte) return undefined;
    const p = await projekte.get(id);
    return p && aendertProjekt(req, p) ? p : undefined;
  };
  /** Ordnet ein neues LV dem Projekt und Mandanten zu */
  const zuordnen = async (req: FastifyRequest, lv: Leistungsverzeichnis, projektId: string | undefined) => {
    const p = lv.art === 'leistungsbuch' ? undefined : await projektAusAnfrage(req, projektId);
    lv.projektId = p?.id;
    lv.mandantId = p ? p.mandantId : mandantVon(req);
  };

  app.post<{ Body: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string; projektId?: string; externeId?: string; stammId?: string; art?: 'ausschreibungs-lv' | 'angebots-lv' } }>('/api/lvs', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const { projektId, externeId, stammId, art, ...init } = req.body ?? {};
    let lv = createLv(init);
    if (stammId) {
      // Neues Projekt mit den Grundeinstellungen eines Stammprojekts
      const stamm = await repo.get(stammId).catch(() => undefined);
      if (!stamm || !siehtLv(req, stamm.lv)) return reply.code(404).send({ fehler: 'Stammprojekt nicht gefunden' });
      lv = lvAusStamm(stamm.lv, { ...init, art });
    } else if (art === 'angebots-lv') lv.art = art;
    if (externeId?.trim()) lv.externeId = externeId.trim();
    await zuordnen(req, lv, projektId);
    if (!aendertLv(req, lv)) return reply.code(400).send({ fehler: 'Bitte das LV einem Ihrer Projekte zuordnen.' });
    return reply.code(201).send(await repo.save(lv, undefined, bearbeiter(req)));
  });

  app.post<{ Querystring: { dateiname?: string; projekt?: string; externeId?: string; antwort?: string }; Body: Buffer }>('/api/lvs/import', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const dateiname = req.query.dateiname ?? 'import.onlv';
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    try {
      const { lv, hinweise } = await dateiLesen(dateiname, new Uint8Array(req.body));
      if (hinweise.length) reply.header('X-Hinweise', encodeURIComponent(hinweise.join(' | ')));
      if (req.query.externeId?.trim()) lv.externeId = req.query.externeId.trim();
      await zuordnen(req, lv, req.query.projekt);
      if (!aendertLv(req, lv)) return reply.code(400).send({ fehler: 'Bitte das LV einem Ihrer Projekte zuordnen.' });
      const stored = await repo.save(lv, undefined, bearbeiter(req));
      // „antwort=kurz“: nur Kopfdaten zurück – große Leistungsbücher (10 MB+) nicht noch einmal als JSON übertragen
      if (req.query.antwort === 'kurz') return reply.code(201).send({ ...stored, lv: { id: lv.id, art: lv.art, kenndaten: lv.kenndaten }, statistik: statistik(lv) });
      return reply.code(201).send({ ...stored, statistik: statistik(lv) });
    } catch (e) {
      if (e instanceof FormatNichtUnterstuetzt) return reply.code(415).send({ fehler: e.message, format: e.format });
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** LV laden und Sichtbarkeit prüfen; `schreiben` verlangt zusätzlich Schreibrecht im Mandanten */
  const laden = async (id: string, reply: FastifyReply, req?: FastifyRequest, schreiben = false) => {
    const s = await repo.get(id).catch(() => undefined);
    if (!s || (req && !siehtLv(req, s.lv))) { reply.code(404).send({ fehler: 'LV nicht gefunden' }); return undefined; }
    if (schreiben && req && !aendertLv(req, s.lv)) { reply.code(403).send({ fehler: ohneLvRecht(s.lv) }); return undefined; }
    return s;
  };

  app.get<{ Params: { id: string } }>('/api/lvs/:id', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    return laden(req.params.id, reply, req);
  });

  app.put<{ Params: { id: string }; Body: { lv: Leistungsverzeichnis; version?: number } }>(
    '/api/lvs/:id',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const { lv, version } = req.body ?? ({} as never);
      if (!lv || lv.id !== req.params.id) return reply.code(400).send({ fehler: 'LV-ID passt nicht' });
      const alt = await repo.get(lv.id).catch(() => undefined);
      if (alt) {
        if (!siehtLv(req, alt.lv)) return reply.code(404).send({ fehler: 'LV nicht gefunden' });
        if (!aendertLv(req, alt.lv)) return reply.code(403).send({ fehler: ohneLvRecht(alt.lv) });
        // Mandant und Projekt-Mandant ändert nur der Server
        lv.mandantId = alt.lv.mandantId;
      } else {
        lv.mandantId = mandantVon(req);
      }
      // In ein anderes Projekt nur verschieben, wenn man dort bearbeiten darf
      if ((lv.projektId ?? undefined) !== (alt?.lv.projektId ?? undefined) || !alt) {
        const ziel = lv.projektId && projekte ? await projekte.get(lv.projektId).catch(() => undefined) : undefined;
        if (lv.projektId && (ziel ? !aendertProjekt(req, ziel) : beschraenkt(req))) return reply.code(403).send({ fehler: 'In diesem Projekt dürfen Sie nicht bearbeiten.' });
        if (!aendertLv(req, lv)) return reply.code(403).send({ fehler: 'Bitte das LV einem Ihrer Projekte zuordnen.' });
      }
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
    if (!(await laden(req.params.id, reply, req, true))) return;
    const ok = await repo.delete(req.params.id).catch(() => false);
    if (ok) await bim?.alleLoeschen(req.params.id).catch(() => undefined);
    if (ok) hub.publish(req.params.id, { typ: 'geloescht', von: req.benutzer?.name });
    return reply.code(ok ? 204 : 404).send();
  });

  // --- BIM-Modelle (IFC) -----------------------------------------------------
  app.post<{ Params: { id: string }; Querystring: { dateiname?: string } }>('/api/lvs/:id/bim', { bodyLimit: 1024 * 1024 * 1024 }, async (req, reply) => {
    if (!bim) return reply.code(501).send({ fehler: 'BIM ist nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!(await laden(req.params.id, reply, req, true))) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'IFC-Datei erwartet.' });
    let dateiname = req.query.dateiname || 'modell.ifc';
    let inhalt: Buffer = req.body;
    if (/\.ifcxml$/i.test(dateiname)) {
      return reply.code(400).send({ fehler: 'IFC-XML wird noch nicht gelesen. Bitte das Modell als IFC-Datei (.ifc) oder IFC-ZIP (.ifczip) exportieren.' });
    }
    if (inhalt.subarray(0, 2).toString() === 'PK') {
      // IFC-ZIP: ZIP-Archiv mit genau einer IFC-Datei (STEP)
      let eintraege: Record<string, Uint8Array>;
      try { eintraege = unzipSync(new Uint8Array(inhalt), { filter: (f) => /\.ifc$/i.test(f.name) }); } catch {
        return reply.code(400).send({ fehler: 'Das ZIP-Archiv kann nicht gelesen werden.' });
      }
      const [name, daten] = Object.entries(eintraege)[0] ?? [];
      if (!name || !daten) return reply.code(400).send({ fehler: 'Im ZIP-Archiv ist keine IFC-Datei (.ifc). IFC-XML wird noch nicht gelesen.' });
      inhalt = Buffer.from(daten);
      dateiname = /\.(ifczip|zip)$/i.test(dateiname) ? dateiname.replace(/\.(ifczip|zip)$/i, '.ifc') : name;
    }
    let m: BimModell;
    let netz: BimNetz | undefined;
    try { ({ modell: m, netz } = ifcLesenMitNetz(inhalt.toString('utf8'), dateiname)); } catch (e) {
      return reply.code(400).send({ fehler: `IFC-Datei konnte nicht gelesen werden: ${(e as Error).message}` });
    }
    if (!m.elemente.length) return reply.code(400).send({ fehler: 'Das Modell enthält keine Bauteile.' });
    await bim.speichern(req.params.id, m, netz);
    melden('bim.eingelesen', { lvId: req.params.id, modellId: m.id, dateiname: m.dateiname, anzahlElemente: m.elemente.length }, req.benutzer?.mandantId ?? undefined);
    return bimModellInfo(m);
  });

  /** Kopiert die BIM-Modelle eines LV in ein daraus erstelltes LV (eigene IDs, damit jedes LV seine Modelle behält) */
  const bimMitnehmen = async (vonLvId: string, lv: Leistungsverzeichnis): Promise<() => Promise<void>> => {
    if (!lv.bim?.modelle.length) return async () => undefined;
    const kopien: { m: BimModell; netz?: BimNetz }[] = [];
    const neueId = new Map<string, string>();
    for (const info of lv.bim.modelle) {
      const m = await bim?.laden(vonLvId, info.id).catch(() => undefined);
      if (!m) continue;
      const netz = await bim!.netz(vonLvId, info.id).catch(() => undefined);
      neueId.set(info.id, newId('bim'));
      kopien.push({ m: { ...m, id: neueId.get(info.id)! }, netz: netz ? (JSON.parse(netz) as BimNetz) : undefined });
    }
    lv.bim = {
      modelle: lv.bim.modelle.filter((i) => neueId.has(i.id)).map((i) => ({ ...i, id: neueId.get(i.id)! })),
      regeln: lv.bim.regeln.filter((r) => neueId.has(r.modellId)).map((r) => ({ ...r, modellId: neueId.get(r.modellId)! })),
    };
    return async () => { for (const k of kopien) await bim!.speichern(lv.id, k.m, k.netz); };
  };

  const bimLaden = async (req: FastifyRequest<{ Params: { id: string; mid: string } }>, reply: FastifyReply) => {
    if (!bim) { reply.code(501).send({ fehler: 'BIM ist nicht verfügbar.' }); return undefined; }
    if (!erlaubt(req, reply, 'leser')) return undefined;
    const s = await laden(req.params.id, reply, req);
    if (!s) return undefined;
    const m = await bim.laden(req.params.id, req.params.mid).catch(() => undefined);
    if (!m) { reply.code(404).send({ fehler: 'Modell nicht gefunden.' }); return undefined; }
    return { s, m };
  };

  app.get<{ Params: { id: string; mid: string } }>('/api/lvs/:id/bim/:mid', async (req, reply) => {
    const x = await bimLaden(req, reply);
    return x?.m;
  });

  app.get<{ Params: { id: string; mid: string } }>('/api/lvs/:id/bim/:mid/netz', async (req, reply) => {
    if (!bim) return reply.code(501).send({ fehler: 'BIM ist nicht verfügbar.' });
    if (!erlaubt(req, reply, 'leser')) return;
    if (!(await laden(req.params.id, reply, req))) return;
    const n = await bim.netz(req.params.id, req.params.mid).catch(() => undefined);
    if (!n) return reply.code(404).send({ fehler: 'Für dieses Modell gibt es keine 3D-Ansicht. Bitte das Modell erneut einlesen.' });
    return reply.header('Content-Type', 'application/json; charset=utf-8').send(n);
  });

  app.get<{ Params: { id: string; mid: string } }>('/api/lvs/:id/bim/:mid/xlsx', async (req, reply) => {
    const x = await bimLaden(req, reply);
    if (!x) return;
    const name = safeFilename(`BIM-Mengen ${x.m.dateiname.replace(/\.ifc$/i, '')}`);
    return reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`)
      .send(await exportBimXlsx(x.m, (x.s.lv.bim?.regeln ?? []).filter((r) => r.modellId === x.m.id)));
  });

  app.delete<{ Params: { id: string; mid: string } }>('/api/lvs/:id/bim/:mid', async (req, reply) => {
    if (!bim) return reply.code(501).send({ fehler: 'BIM ist nicht verfügbar.' });
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!(await laden(req.params.id, reply, req, true))) return;
    return reply.code((await bim.loeschen(req.params.id, req.params.mid)) ? 204 : 404).send();
  });

  app.get<{ Params: { id: string } }>('/api/lvs/:id/protokoll', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!(await laden(req.params.id, reply, req))) return;
    const r = repo as LvRepository & { protokoll?: (id: string) => Promise<unknown[]> };
    return r.protokoll ? r.protokoll(req.params.id) : [];
  });

  /** Live-Ereignisse (Server-Sent Events): Anwesenheit und Speichern anderer Benutzer. */
  app.get<{ Params: { id: string }; Querystring: { verbindung?: string } }>('/api/lvs/:id/events', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!(await laden(req.params.id, reply, req))) return;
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
    if (!(await laden(req.params.id, reply, req, true))) return;
    const verbindung = verbindungVon(req);
    if (!verbindung) return reply.code(400).send({ fehler: 'Verbindungskennung fehlt' });
    const positionen = Array.isArray(req.body?.positionen) ? req.body.positionen.filter((p) => typeof p === 'string').slice(0, 500) : [];
    const r = hub.sperren(req.params.id, verbindung, positionen);
    if (!r.ok) return reply.code(409).send({ fehler: 'Keine Live-Verbindung zu diesem LV', belegt: {} });
    return { belegt: r.belegt };
  });

  app.get<{ Params: { id: string } }>('/api/lvs/:id/zusammenstellung', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const s = await laden(req.params.id, reply, req);
    return s && zusammenstellung(s.lv);
  });

  /** Erstellt aus einem LV ein eigenes Leistungsbuch (Textbausteine ohne Mengen). */
  app.post<{ Params: { id: string }; Body: { kennung: string; bezeichnung: string; version?: string } }>(
    '/api/lvs/:id/als-leistungsbuch',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const s = await laden(req.params.id, reply, req);
      if (!s) return;
      const kennung = req.body?.kennung?.trim().toUpperCase();
      if (!kennung || !/^[A-Z0-9]{1,6}$/.test(kennung)) return reply.code(400).send({ fehler: 'Kennung: 1–6 Buchstaben/Ziffern, z.B. „SKB“.' });
      if (!req.body.bezeichnung?.trim()) return reply.code(400).send({ fehler: 'Bitte eine Bezeichnung angeben.' });
      const lb = alsLeistungsbuch(s.lv, { kennung, bezeichnung: req.body.bezeichnung.trim(), version: req.body.version });
      lb.mandantId = mandantVon(req) ?? s.lv.mandantId;
      return reply.code(201).send(await repo.save(lb, undefined, bearbeiter(req)));
    },
  );

  // --- Stammdaten -------------------------------------------------------------
  const stamm: StammdatenRepository = stammdaten ?? (() => {
    const m = new Map<string, StammdatenDokument>();
    return {
      liste: async (art: StammdatenArt) => [...m.entries()].filter(([k]) => k.startsWith(`${art}/`)).map(([, v]) => v),
      get: async (art: StammdatenArt, id: string) => m.get(`${art}/${id}`),
      speichern: async (art: StammdatenArt, d: StammdatenDokument) => { m.set(`${art}/${d.id}`, d); },
      loeschen: async (art: StammdatenArt, id: string) => m.delete(`${art}/${id}`),
    };
  })();
  const artPruefen = (art: string, reply: FastifyReply): art is StammdatenArt => {
    if ((STAMMDATEN_ARTEN as string[]).includes(art)) return true;
    reply.code(404).send({ fehler: `Unbekannte Stammdatenart: ${art}` });
    return false;
  };
  // --- FIBU-Schnittstelle: projektübergreifende XML-Sammeldatei ------------------------------
  let fibuKette: Promise<unknown> = Promise.resolve();
  const fibuLaden = async () => fibuLesen(fibuDatei ? await readFile(fibuDatei, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; }) : '');
  const fibuSpeichern = async (d: FibuSammeldatei) => {
    await mkdir(dirname(fibuDatei!), { recursive: true });
    const tmp = `${fibuDatei}.${process.pid}.tmp`;
    await writeFile(tmp, fibuSchreiben(d), 'utf8');
    await rename(tmp, fibuDatei!);
  };
  /** Änderungen nacheinander ausführen (Datei wird gelesen, ergänzt und ersetzt) */
  const fibuAendern = <T>(fn: () => Promise<T>): Promise<T> => { const p = fibuKette.then(fn, fn); fibuKette = p.catch(() => undefined); return p; };
  const fibuStatus = (d: FibuSammeldatei) => ({ aktiv: !!fibuDatei, rechnungsnummer: d.rechnungsnummer, maske: d.maske, naechste: naechsteRechnungsnummer(d.rechnungsnummer, d.maske), offen: d.rechnungen.map((r) => r.rechnungsnummer) });
  app.get('/api/fibu', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!fibuDatei) return { aktiv: false, rechnungsnummer: '', maske: '', naechste: '', offen: [] };
    try { return fibuStatus(await fibuLaden()); } catch (e) { return reply.code(500).send({ fehler: (e as Error).message }); }
  });
  app.put<{ Body: { rechnungsnummer?: string; maske?: string } }>('/api/fibu/einstellung', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!fibuDatei) return reply.code(404).send({ fehler: 'Keine FIBU-Sammeldatei eingerichtet.' });
    const t = (v: unknown) => (typeof v === 'string' ? v.slice(0, 20) : undefined);
    return fibuAendern(async () => {
      const d = await fibuLaden();
      const neu = { ...d, rechnungsnummer: t(req.body?.rechnungsnummer) ?? d.rechnungsnummer, maske: t(req.body?.maske) ?? d.maske };
      await fibuSpeichern(neu);
      return fibuStatus(neu);
    });
  });
  app.get('/api/fibu/datei', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!fibuDatei) return reply.code(404).send({ fehler: 'Keine FIBU-Sammeldatei eingerichtet.' });
    return reply.header('Content-Type', 'application/xml; charset=utf-8').header('Content-Disposition', 'attachment; filename="FIBU-Rechnungen.xml"').send(fibuSchreiben(await fibuLaden()));
  });
  app.post<{ Params: { id: string }; Body: RechnungSummenOptionen & { nr?: number; rechnungsnummer?: string } }>('/api/lvs/:id/fibu', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!fibuDatei) return reply.code(404).send({ fehler: 'Keine FIBU-Sammeldatei eingerichtet.' });
    const s = await laden(req.params.id, reply, req);
    if (!s) return;
    if (nurLesend(req, s.lv)) return reply.code(403).send({ fehler: 'In diesem Projekt dürfen Sie nur lesen.' });
    const b = req.body ?? {};
    const rnr = typeof b.rechnungsnummer === 'string' ? b.rechnungsnummer.trim().slice(0, 20) : '';
    if (!rnr) return reply.code(400).send({ fehler: 'Für den FIBU-Export ist eine Rechnungsnummer nötig.' });
    if (inRechnungsverwaltung(s.lv, rnr)) return reply.code(409).send({ fehler: `Rechnung ${rnr} steht bereits in der Rechnungsverwaltung und wird nicht exportiert.` });
    const betrag = (v: unknown) => (typeof v === 'string' && /^-?\d{1,12}([.,]\d{1,3})?$/.test(v.trim()) ? v.trim().replace(',', '.') : undefined);
    const projekt = s.lv.projektId && projektRepo ? await projektRepo.get(s.lv.projektId).catch(() => undefined) : undefined;
    try {
      const r = fibuRechnung(s.lv, Number(b.nr), {
        rechnungsnummer: rnr, dateiname: s.lv.kenndaten.lvBezeichnung ?? s.lv.id, projektnummer: projekt?.nummer, projektbezeichnung: projekt?.name,
        abzueglich: b.abzueglich === 'zahlungen' || b.abzueglich === 'rechnungen' || b.abzueglich === 'keine' ? b.abzueglich : undefined,
        datenbasis: b.datenbasis === 'original' || b.datenbasis === 'korrektur' || b.datenbasis === 'ueberarbeitung' ? b.datenbasis : undefined,
        ruecklassNachUstProzent: betrag(b.ruecklassNachUstProzent), skonto: betrag(b.skonto),
        korrekturen: Array.isArray(b.korrekturen) ? b.korrekturen.slice(0, 2).filter((k) => betrag(k?.brutto)).map((k) => ({ brutto: betrag(k.brutto)!, ust: betrag(k.ust) })) : undefined,
      });
      return await fibuAendern(async () => {
        const neu = fibuEintragen(await fibuLaden(), r);
        await fibuSpeichern(neu);
        return { ...fibuStatus(neu), rechnung: r };
      });
    } catch (e) {
      return reply.code(409).send({ fehler: (e as Error).message });
    }
  });
  // --- E-Rechnung: Übertragungsdialog (Änderungen gelten nur für diese Ausgabe) ---------------
  app.post<{ Params: { id: string }; Body: EbUeberschreibungen & { nr?: number } }>('/api/lvs/:id/erechnung', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const s = await laden(req.params.id, reply, req);
    if (!s) return;
    const { nr, ...ue } = req.body ?? {};
    const t = (v: unknown, n = 120) => (typeof v === 'string' ? v.slice(0, n) : undefined);
    const partei = (p: unknown): EbPartei | undefined => {
      if (!p || typeof p !== 'object') return undefined;
      const o = p as Record<string, unknown>;
      return { name: t(o.name, 200), strasse: t(o.strasse), land: t(o.land, 2), plz: t(o.plz, 10), ort: t(o.ort), email: t(o.email), uid: t(o.uid, 20), kundennummer: t(o.kundennummer, 40) };
    };
    try {
      const { xml, hinweise } = exportEbInterface(s.lv, Number(nr), {
        steller: partei(ue.steller), empfaenger: partei(ue.empfaenger), rechnungsnummer: t(ue.rechnungsnummer, 35), rechnungsdatum: t(ue.rechnungsdatum, 10),
        leistungVon: t(ue.leistungVon, 10), leistungBis: t(ue.leistungBis, 10), auftragsreferenz: t(ue.auftragsreferenz, 50), bank: t(ue.bank), bic: t(ue.bic, 11), iban: t(ue.iban, 40),
      });
      if (hinweise.length) reply.header('X-Hinweise', encodeURIComponent(hinweise.join(' | ')));
      const name = safeFilename(`eRechnung ${Number(nr)} ${s.lv.kenndaten.lvCode ?? ''}`.trim());
      return reply.header('Content-Type', 'application/xml; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.xml"; filename*=UTF-8''${encodeURIComponent(name)}.xml`).send(xml);
    } catch (e) {
      return reply.code(404).send({ fehler: (e as Error).message });
    }
  });

  // --- Versionsverwaltung (Projekt → Versionsverwaltung) ----------------------
  // Stände eines LV unter eindeutiger Bezeichnung; Wiederherstellen sichert den aktuellen Stand vorher als Version,
  // „Kopieren nach …“ legt ein neues LV an und lässt aktuellen Stand und Versionsliste unverändert.
  interface LvVersion extends StammdatenDokument { lvId: string; bezeichnung: string; erstellt: string; von?: string; lv: Leistungsverzeichnis }
  const versionenVon = async (lvId: string) => ((await stamm.liste('lvversion')) as LvVersion[]).filter((v) => v.lvId === lvId).sort((a, b) => a.erstellt.localeCompare(b.erstellt));
  const versionAblegen = async (req: FastifyRequest, lv: Leistungsverzeichnis, bezeichnung: string) => {
    const v: LvVersion = { id: newId('ver'), lvId: lv.id, mandantId: lv.mandantId, bezeichnung, erstellt: new Date().toISOString(), von: req.benutzer?.name, lv: structuredClone(lv) };
    await stamm.speichern('lvversion', v);
    return v;
  };
  const versionKurz = (v: LvVersion) => ({ id: v.id, bezeichnung: v.bezeichnung, erstellt: v.erstellt, von: v.von });
  app.get<{ Params: { id: string } }>('/api/lvs/:id/versionen', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!(await laden(req.params.id, reply, req))) return;
    return (await versionenVon(req.params.id)).map(versionKurz);
  });
  app.post<{ Params: { id: string }; Body: { bezeichnung?: string } }>('/api/lvs/:id/versionen', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const s = await laden(req.params.id, reply, req);
    if (!s) return;
    if (nurLesend(req, s.lv)) return reply.code(403).send({ fehler: 'In diesem Projekt dürfen Sie nur lesen.' });
    const bez = req.body?.bezeichnung?.trim().slice(0, 80);
    if (!bez) return reply.code(400).send({ fehler: 'Bitte eine Bezeichnung für die Version eingeben.' });
    if ((await versionenVon(s.lv.id)).some((v) => v.bezeichnung.toLowerCase() === bez.toLowerCase())) return reply.code(409).send({ fehler: `Die Bezeichnung „${bez}“ ist für dieses Projekt bereits vergeben.` });
    return reply.code(201).send(versionKurz(await versionAblegen(req, s.lv, bez)));
  });
  app.post<{ Params: { id: string; vid: string } }>('/api/lvs/:id/versionen/:vid/wiederherstellen', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const s = await laden(req.params.id, reply, req, true);
    if (!s) return;
    const v = (await stamm.get('lvversion', req.params.vid)) as LvVersion | undefined;
    if (!v || v.lvId !== s.lv.id) return reply.code(404).send({ fehler: 'Version nicht gefunden' });
    const vorher = (await versionenVon(s.lv.id)).map((x) => x.bezeichnung);
    let bez = `Vor Wiederherstellung ${new Date().toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' })}`;
    for (let i = 2; vorher.includes(bez); i++) bez = `${bez.replace(/ \(\d+\)$/, '')} (${i})`;
    await versionAblegen(req, s.lv, bez);
    const lv = structuredClone(v.lv);
    lv.id = s.lv.id; lv.mandantId = s.lv.mandantId; lv.projektId = s.lv.projektId;
    const neu = await repo.save(lv, s.version, bearbeiter(req));
    hub.publish(lv.id, { typ: 'gespeichert', version: neu.version, von: req.benutzer?.name, verbindung: verbindungVon(req) });
    return { ...neu, gesichertAls: bez };
  });
  app.post<{ Params: { id: string; vid: string } }>('/api/lvs/:id/versionen/:vid/kopieren', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const s = await laden(req.params.id, reply, req);
    if (!s) return;
    if (nurLesend(req, s.lv)) return reply.code(403).send({ fehler: 'In diesem Projekt dürfen Sie nur lesen.' });
    const v = (await stamm.get('lvversion', req.params.vid)) as LvVersion | undefined;
    if (!v || v.lvId !== s.lv.id) return reply.code(404).send({ fehler: 'Version nicht gefunden' });
    const lv = structuredClone(v.lv);
    lv.id = newId('lv'); lv.mandantId = s.lv.mandantId; lv.projektId = s.lv.projektId;
    lv.kenndaten = { ...lv.kenndaten, lvBezeichnung: `${lv.kenndaten.lvBezeichnung ?? 'LV'} (Version ${v.bezeichnung})` };
    return reply.code(201).send(await repo.save(lv, undefined, bearbeiter(req)));
  });
  app.delete<{ Params: { id: string; vid: string } }>('/api/lvs/:id/versionen/:vid', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!(await laden(req.params.id, reply, req, true))) return;
    const v = (await stamm.get('lvversion', req.params.vid)) as LvVersion | undefined;
    if (!v || v.lvId !== req.params.id) return reply.code(404).send({ fehler: 'Version nicht gefunden' });
    await stamm.loeschen('lvversion', v.id);
    return reply.code(204).send();
  });

  app.get<{ Params: { art: string } }>('/api/stammdaten/:art', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser') || !artPruefen(req.params.art, reply)) return;
    const liste = (await stamm.liste(req.params.art)).filter((d) => sieht(req, d));
    // Preislisten ohne Artikel (können sehr groß sein)
    return req.params.art === 'preisliste' ? liste.map(({ artikel, ...rest }) => ({ ...rest, anzahl: Array.isArray(artikel) ? artikel.length : 0 })) : liste;
  });
  app.get<{ Params: { art: string; id: string } }>('/api/stammdaten/:art/:id', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser') || !artPruefen(req.params.art, reply)) return;
    const d = await stamm.get(req.params.art, req.params.id);
    if (!d || !sieht(req, d)) return reply.code(404).send({ fehler: 'Nicht gefunden' });
    return d;
  });
  app.get<{ Params: { id: string }; Querystring: { q?: string; max?: string } }>('/api/stammdaten/preisliste/:id/suche', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const d = (await stamm.get('preisliste', req.params.id)) as unknown as Preisliste | undefined;
    if (!d || !sieht(req, d)) return reply.code(404).send({ fehler: 'Nicht gefunden' });
    const { artikelSuchen } = await import('@ausschreibung/core');
    return artikelSuchen(d, req.query.q ?? '', Math.min(Number(req.query.max) || 50, 500));
  });
  /** K3-Satz (Bruttomittellohn) als Excel */
  app.get<{ Params: { id: string } }>('/api/stammdaten/k3satz/:id/xlsx', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const d = await stamm.get('k3satz', req.params.id);
    if (!d || !sieht(req, d)) return reply.code(404).send({ fehler: 'Nicht gefunden' });
    const buf = await exportK3SatzXlsx(d as unknown as K3Satz);
    const name = String(d.name ?? 'K3-Satz').replace(/[^\w äöüÄÖÜß.-]/g, '_');
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`)
      .send(buf);
  });
  app.put<{ Params: { art: string; id: string }; Body: StammdatenDokument }>('/api/stammdaten/:art/:id', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter') || !artPruefen(req.params.art, reply)) return;
    const alt = await stamm.get(req.params.art, req.params.id);
    if (alt && !darfAendern(req, alt)) return reply.code(403).send({ fehler: 'Keine Berechtigung' });
    if (!req.body || typeof req.body !== 'object') return reply.code(400).send({ fehler: 'Daten fehlen' });
    const d: StammdatenDokument = { ...req.body, id: req.params.id, mandantId: alt?.mandantId ?? mandantVon(req) };
    await stamm.speichern(req.params.art, d);
    return d;
  });
  app.delete<{ Params: { art: string; id: string } }>('/api/stammdaten/:art/:id', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter') || !artPruefen(req.params.art, reply)) return;
    const alt = await stamm.get(req.params.art, req.params.id);
    if (!alt || !darfAendern(req, alt)) return reply.code(404).send({ fehler: 'Nicht gefunden' });
    await stamm.loeschen(req.params.art, req.params.id);
    return reply.code(204).send();
  });
  /** Preisliste einlesen: DATANORM (.001, .dat, .txt), Excel oder CSV */
  /** K-Blätter (K3/K6/K7) aus einer Excel-Arbeitsmappe lesen; übernommen wird im Browser ins geöffnete LV */
  app.post<{ Querystring: { dateiname?: string }; Body: Buffer }>('/api/kblaetter/lesen', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    try {
      return await kBlaetterAusXlsx(req.body, req.query.dateiname ?? 'Excel');
    } catch (e) {
      return reply.code(400).send({ fehler: /zip|signature|central directory/i.test((e as Error).message) ? 'Die Datei ist keine Excel-Arbeitsmappe (.xlsx).' : (e as Error).message });
    }
  });

  app.post<{ Querystring: { dateiname?: string }; Body: Buffer }>('/api/stammdaten/preisliste/import', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    const dateiname = req.query.dateiname ?? 'preisliste';
    const name = dateiname.replace(/\.[^.]+$/, '');
    try {
      const bytes = new Uint8Array(req.body);
      let liste: Preisliste;
      let hinweise: string[] = [];
      if (/\.xlsx$/i.test(dateiname)) liste = preislisteAusZeilen(await zeilenAusXlsx(bytes), name);
      else {
        const text = datanormText(bytes);
        if (/^[AV][;\s]/m.test(text) && /^A;/m.test(text)) ({ liste, hinweise } = datanormLesen(text, name));
        else liste = preislisteAusZeilen(csvZeilen(text), name);
      }
      liste.mandantId = mandantVon(req);
      await stamm.speichern('preisliste', liste as unknown as StammdatenDokument);
      const { artikel, ...rest } = liste;
      return reply.code(201).send({ ...rest, anzahl: artikel.length, hinweise });
    } catch (e) {
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** Datei lesen, ohne sie zu speichern: Datenträger betrachten und prüfen bzw. Preise daraus übernehmen */
  app.post<{ Querystring: { dateiname?: string }; Body: Buffer }>('/api/werkzeuge/lesen', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    try {
      const { lv, hinweise } = await dateiLesen(req.query.dateiname ?? 'datei.onlv', new Uint8Array(req.body));
      return { lv, bericht: datentraegerPruefen(lv), hinweise };
    } catch (e) {
      if (e instanceof FormatNichtUnterstuetzt) return reply.code(415).send({ fehler: e.message, format: e.format });
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** Abrechnungsdatei (ONRE) lesen; die Übernahme in die Abrechnung erfolgt im Editor (rückgängig machbar). */
  app.post<{ Querystring: { dateiname?: string }; Body: Buffer }>('/api/werkzeuge/onre-lesen', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    try {
      return onreLesen(decodeXml(new Uint8Array(req.body)), req.query.dateiname);
    } catch (e) {
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** Ausgefüllte Übersetzungstabelle lesen; die Übernahme ins LV erfolgt im Editor (rückgängig machbar). */
  app.post<{ Body: Buffer }>('/api/werkzeuge/uebersetzung-lesen', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    try {
      return { zeilen: await uebersetzungAusXlsx(new Uint8Array(req.body)) };
    } catch (e) {
      return reply.code(400).send({ fehler: `Die Datei kann nicht gelesen werden: ${(e as Error).message}` });
    }
  });

  // --- Vergabe ---------------------------------------------------------------
  /**
   * Angebot eines Bieters einlesen (Angebots-ONLV oder ausgefülltes Excel).
   * Das Angebot wird am LV gespeichert; ein vorhandenes Angebot desselben Bieters wird ersetzt.
   */
  app.post<{ Params: { id: string }; Querystring: { bieter?: string; dateiname?: string; version?: string }; Body: Buffer }>(
    '/api/lvs/:id/angebote/import',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const s = await laden(req.params.id, reply, req, true);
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
  app.post<{ Params: { id: string }; Body: { bieterId?: string; lgs?: string[] } }>('/api/lvs/:id/auftrag', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const s = await laden(req.params.id, reply, req, true);
    if (!s) return;
    try {
      if (s.lv.art !== 'ausschreibungs-lv') return reply.code(400).send({ fehler: 'Ein Auftrags-LV kann nur aus einem Ausschreibungs-LV erstellt werden.' });
      const lv = auftragsLv(s.lv, req.body?.bieterId || undefined, { lgs: req.body?.lgs });
      const modelleAblegen = await bimMitnehmen(s.lv.id, lv);
      const gespeichert = await repo.save(lv, undefined, bearbeiter(req));
      await modelleAblegen();
      const bieter = s.lv.vergabe?.bieter.find((b) => b.id === req.body?.bieterId);
      const projekt = lv.projektId && projekte ? await projekte.get(lv.projektId).catch(() => undefined) : undefined;
      melden('auftrag.erteilt', {
        lvId: lv.id, ausschreibungId: s.lv.id, projektId: lv.projektId, projektExterneId: projekt?.externeId, externeId: s.lv.externeId,
        auftragnehmer: bieter ? { name: bieter.name, ort: bieter.ort, email: bieter.email } : undefined,
        auftragssumme: zusammenstellung(lv).leistungssumme, lvBezeichnung: [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' '),
        kostengruppe: lv.kostengruppe,
      }, lv.mandantId);
      return reply.code(201).send(gespeichert);
    } catch (e) {
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** Vergabeeinheiten eines Gesamt-LV: Budget, Vergabesumme, Rest und Abrechnung je Paket */
  app.get<{ Params: { id: string } }>('/api/lvs/:id/vergabeeinheiten', async (req, reply) => {
    if (!erlaubt(req, reply, 'leser')) return;
    const s = await laden(req.params.id, reply, req);
    if (!s) return;
    const lvs = (await lvsLaden(s.lv.projektId ?? '', s.lv.mandantId ?? null)).filter((l) => siehtLv(req, l));
    return vergabeeinheitenStand(s.lv, lvs);
  });

  /** Eigenes Ausschreibungs-LV für eine Vergabeeinheit anlegen (nur deren Leistungsgruppen) */
  app.post<{ Params: { id: string; eid: string } }>('/api/lvs/:id/vergabeeinheiten/:eid/lv', async (req, reply) => {
    if (!erlaubt(req, reply, 'bearbeiter')) return;
    const s = await laden(req.params.id, reply, req, true);
    if (!s) return;
    const lvs = await lvsLaden(s.lv.projektId ?? '', s.lv.mandantId ?? null);
    if (lvs.some((l) => l.vergabeeinheit?.gesamtLvId === s.lv.id && l.vergabeeinheit.einheitId === req.params.eid)) {
      return reply.code(409).send({ fehler: 'Für diese Vergabeeinheit gibt es bereits ein Ausschreibungs-LV.' });
    }
    try {
      const lv = vergabeeinheitLv(s.lv, req.params.eid);
      const modelleAblegen = await bimMitnehmen(s.lv.id, lv);
      const gespeichert = await repo.save(lv, undefined, bearbeiter(req));
      await modelleAblegen();
      return reply.code(201).send(gespeichert);
    } catch (e) {
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  /** Positionen aus einem Leistungsbuch oder einem Vorlage-LV in das LV übernehmen. */
  app.post<{ Params: { id: string }; Body: { lbId: string; auswahl: LbAuswahl[]; version?: number; optionen?: UebernahmeOptionen } }>(
    '/api/lvs/:id/uebernahme',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'bearbeiter')) return;
      const ziel = await laden(req.params.id, reply, req, true);
      if (!ziel) return;
      const lb = await repo.get(req.body?.lbId).catch(() => undefined);
      if (!lb || !siehtLv(req, lb.lv) || lb.lv.id === ziel.lv.id) return reply.code(404).send({ fehler: 'Vorlage nicht gefunden' });
      const ergebnis = uebernehmeAusLeistungsbuch(ziel.lv, lb.lv, req.body.auswahl ?? [], req.body.optionen ?? {});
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

  app.get<{ Params: { id: string; format: string }; Querystring: { preise?: string; kurz?: string; nr?: string; stichtag?: string; bieter?: string } }>(
    '/api/lvs/:id/export/:format',
    async (req, reply) => {
      if (!erlaubt(req, reply, 'leser')) return;
      const s = await laden(req.params.id, reply, req);
      if (!s) return;
      const lv = s.lv;
      const vq = (req.query as Record<string, string | undefined>).version;
      const version = istA2063Version(vq) ? vq : A2063_AKTUELL;
      const base = safeFilename(`${lv.kenndaten.lvCode ?? 'LV'} ${lv.kenndaten.lvBezeichnung ?? ''}`.trim());
      const send = (data: Buffer | string, type: string, ext: string, vorsatz = '') => {
        const name = vorsatz ? safeFilename(`${vorsatz} ${base}`) : base;
        return reply
          .header('Content-Type', type)
          .header('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}.${ext}`)
          .send(data);
      };
      switch (req.params.format.toLowerCase()) {
        case 'onlv': {
          const q = req.query as Record<string, string | undefined>;
          if (!q.art && !q.von && !q.bis && !q.markierung && !q.nachtrag && q.anteile !== '0') return send(exportOnlv(lv, { version, dateiname: `${base}.onlv` }), 'application/xml; charset=utf-8', 'onlv');
          try {
            // LV-Art des Datenträgers: Ausschreibungs-, Angebots-, Vertrags-, Abrechnungs-, Zusatzangebots- oder Vertragsanpassungs-LV
            const lvArt = istOnlvArt(q.art) ? q.art : onlvArtVon(lv);
            const art = lvArt === 'ausschreibungs-lv' ? 'ausschreibungs-lv' : 'angebots-lv';
            const t = teilLv(lv, { vollstaendig: true, art, mitPreisen: art === 'angebots-lv', ohnePreisanteile: q.anteile === '0', von: q.von, bis: q.bis, markierung: q.markierung, nachtrag: q.nachtrag });
            const lvArtNr = q.nummer ? Number(q.nummer) || undefined : q.nachtrag ? zusatzangebotNummer(lv, q.nachtrag) : undefined;
            return send(exportOnlv(t, { version, lvArt, lvArtNr, dateiname: `${base}.onlv` }), 'application/xml; charset=utf-8', 'onlv');
          } catch (e) {
            return reply.code(400).send({ fehler: (e as Error).message });
          }
        }
        case 'xlsx':
          return send(await exportXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
        case 'pdf':
        {
          const q = req.query as Record<string, string | undefined>;
          const umfang = q.umfang === 'ohne-zusammenstellung' || q.umfang === 'nur-zusammenstellung' ? q.umfang : undefined;
          return send(await exportPdf(q.sprache === '2' ? lvInZweitsprache(lv) : lv, {
            mitPreisen: q.preise === '1', langtext: q.kurz !== '1',
            titel: q.titel?.trim().slice(0, 120) || undefined,
            mengenbasis: mengenbasisAus(q.mengen),
            umfang, lgs: q.lgs ? q.lgs.split(',').filter(Boolean) : undefined,
            deckblatt: q.deckblatt !== '0', inhaltsverzeichnis: q.inhalt !== '0',
            ersteSeite: q.seite ? Number(q.seite) || 1 : undefined,
            leer: q.leer === '1', mengenberechnung: q.mengenberechnung === '1', varianten: q.varianten === '1',
            umbruchLg: q.umbruchLg === '1', umbruchUlg: q.umbruchUlg === '1',
          }), 'application/pdf', 'pdf');
        }
        case 'docx':
          return send(await exportDocx(lv, { mitPreisen: req.query.preise === '1', langtext: req.query.kurz !== '1' }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx');
        case 'teil-onlv': {
          const q = req.query as Record<string, string | undefined>;
          try {
            const t = teilLv(lv, { lgs: q.lgs ? q.lgs.split(',') : undefined, positionIds: q.pos ? q.pos.split(',') : undefined, mitPreisen: q.preise === '1' });
            return send(exportOnlv(t, { version, dateiname: `${base}.onlv` }), 'application/xml; charset=utf-8', 'onlv', `Teil-LV${q.lgs ? ` LG ${q.lgs.replace(/,/g, ' ')}` : ''}`);
          } catch (e) {
            return reply.code(400).send({ fehler: (e as Error).message });
          }
        }
        case 'onlb':
          return send(exportOnlb(lv, { version, dateiname: `${base}.onlb` }), 'application/xml; charset=utf-8', 'onlb');
        case 'x81': case 'x83': case 'x84': case 'x86': {
          const phase = req.params.format.slice(1) as GaebPhase;
          return send(exportGaebXml(lv, { phase }), 'application/xml; charset=utf-8', `x${phase}`);
        }
        case 'preisspiegel-xlsx':
          return send(await exportPreisspiegelXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
        case 'preisspiegel-pdf':
        {
          const q = req.query as Record<string, string | undefined>;
          const liste = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : undefined);
          return send(await exportPreisspiegelPdf(lv, {
            mengenbasis: mengenbasisAus(q.mengen),
            lgs: liste(q.lgs), bieter: liste(q.bieter),
            variante: q.variante === 'hoch4' || q.variante === 'quer6' ? q.variante : undefined,
            von: q.von?.slice(0, 20), bis: q.bis?.slice(0, 20), markierung: q.markierung?.slice(0, 1),
            mitMittelwert: q.mittel === '1', mitBilligst: q.billigst === '1', mitEigenemPreis: q.eigen === '1',
            mitAnmerkungen: q.anmerkungen === '1', mitBieterdaten: q.bieterdaten === '1',
            mitEigenenKosten: q.kosten === '1', nachlaesseEinrechnen: q.nachlaesse === '1',
            fehlendePreise: q.fehlend === 'mittel' || q.fehlend === 'billigst' || q.fehlend === 'hoechst' ? q.fehlend : undefined,
            vergleichsbieter: q.vergleich?.slice(0, 60) || undefined, ausfuehrung: q.ausfuehrung?.slice(0, 40) || undefined,
          }), 'application/pdf', 'pdf');
        }
        case 'preisspiegel-lg-pdf':
          return send(await exportPreisspiegelLgPdf(lv), 'application/pdf', 'pdf');
        case 'rechnung-pdf':
          try {
            const q = req.query as Record<string, string | undefined>;
            const txt = (v?: string) => v?.trim().slice(0, 200) || undefined;
            const betragParam = (v?: string) => (v && /^-?\d{1,12}([.,]\d{1,3})?$/.test(v.trim()) ? v.trim().replace(',', '.') : undefined);
            return send(await exportRechnungPdf(lv, Number(q.nr), {
              nurDeckblatt: q.deckblatt === '1', gliederung: q.gliederung === 'lg' ? 'lg' : undefined,
              rechnungsart: txt(q.art), rechnungsnummer: txt(q.rnr), textzeile: txt(q.text), endsummeText: txt(q.endsumme),
              zusammenstellung: q.zs !== '0', zusammenstellungNeueSeite: q.zsSeite === '1', preiseUnterdruecken: q.ohnePreise === '1',
              ersteSeite: q.seite ? Number(q.seite) || 1 : undefined,
              deckblatt: q.kopfdaten === 'ohne' ? 'ohne' : undefined, druckmaske: q.maske === 'zweizeilig' ? 'zweizeilig' : /^[1-5]$/.test(q.maske ?? '') ? (Number(q.maske) as 1 | 2 | 3 | 4 | 5) : undefined,
              datenbasis: q.basis === 'original' || q.basis === 'korrektur' || q.basis === 'ueberarbeitung' ? q.basis : undefined,
              rechnungskopf: q.briefkopf === 'auftragnehmer' || q.briefkopf === 'auftraggeber' ? q.briefkopf : undefined,
              langtexte: q.langtexte === '1', fehlerprotokoll: q.fehler === '1', abstandMm: q.abstand ? Number(q.abstand) || 0 : undefined, ppBuendeln: q.ppb === '1',
              ruecklassNachUstProzent: betragParam(q.rnu), skonto: betragParam(q.skonto),
              korrekturen: [[q.k1, q.k1u], [q.k2, q.k2u]].filter(([b]) => betragParam(b)).map(([b, u]) => ({ brutto: betragParam(b)!, ust: betragParam(u) })),
              abzueglich: q.abz === 'zahlungen' || q.abz === 'rechnungen' || q.abz === 'keine' ? q.abz : undefined,
            }), 'application/pdf', 'pdf', `Rechnung ${Number(q.nr)}`);
          } catch (e) {
            return reply.code(404).send({ fehler: (e as Error).message });
          }
        case 'ebinterface':
          try {
            const { xml, hinweise } = exportEbInterface(lv, Number(req.query.nr));
            if (hinweise.length) reply.header('X-Hinweise', encodeURIComponent(hinweise.join(' | ')));
            return send(xml, 'application/xml; charset=utf-8', 'xml', `eRechnung ${Number(req.query.nr)}`);
          } catch (e) {
            return reply.code(404).send({ fehler: (e as Error).message });
          }
        case 'nu-preisspiegel-xlsx':
          return send(await exportNuPreisspiegelXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'NU-Preisspiegel');
        case 'stundenvorgabe-xlsx':
          return send(await exportStundenvorgabeXlsx(lv, { basis: (req.query as Record<string, string>).basis === 'leistung' ? 'leistung' : 'lv' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Stundenvorgabe');
        case 'vorgabe-lv-pdf':
          return send(await exportVorgabeLvPdf(lv, { basis: (req.query as Record<string, string>).basis === 'leistung' ? 'leistung' : 'lv' }), 'application/pdf', 'pdf', 'Vorgabe-LV');
        case 'vorgabescheine-pdf':
          return send(await exportVorgabescheinePdf(lv), 'application/pdf', 'pdf', 'Vorgabescheine');
        case 'liste-pdf': {
          const art = String((req.query as Record<string, string>).art ?? '') as ListenArt;
          if (!(art in LISTEN_TITEL)) return reply.code(400).send({ fehler: 'Unbekannte Liste' });
          return send(await exportAusschreibungslistePdf(lv, art), 'application/pdf', 'pdf', LISTEN_TITEL[art]);
        }
        case 'kostensplit-pdf':
        case 'kostensplit-xlsx':
          try {
            return req.params.format.toLowerCase() === 'kostensplit-pdf'
              ? send(await exportKostensplitPdf(lv, Number(req.query.nr)), 'application/pdf', 'pdf', `Kostensplit ${Number(req.query.nr)}`)
              : send(await exportKostensplitXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Kostensplit');
          } catch (e) {
            return reply.code(400).send({ fehler: (e as Error).message });
          }
        case 'tarifrechnung-pdf':
          try {
            return send(await exportTarifrechnungPdf(lv, String((req.query as Record<string, string>).r ?? '')), 'application/pdf', 'pdf', 'Tarifrechnung');
          } catch (e) {
            return reply.code(404).send({ fehler: (e as Error).message });
          }
        case 'tarifstatistik-xlsx': {
          const q = req.query as Record<string, string>;
          const d = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
          return send(await exportTarifStatistikXlsx(lv, { von: d(q.von), bis: d(q.bis) }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Tarifstatistik');
        }
        case 'deckungsbeitrag-xlsx':
          return send(await exportDeckungsbeitragXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Deckungsbeiträge');
        case 'controlling-xlsx':
          return send(await exportControllingXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Soll-Ist');
        case 'planung-xlsx': {
          const stichtag = typeof req.query.stichtag === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.stichtag) ? req.query.stichtag : undefined;
          const titel = [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ');
          return send(await exportPlanungXlsx(titel, planungRechnen(lv, { stichtag })), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', stichtag ? 'Folgeplanung' : 'Erstplanung');
        }
        case 'onre':
          try {
            const nr = Number(req.query.nr);
            const r = lv.abrechnung?.rechnungen.find((x) => x.nr === nr);
            const name = `${r?.art === 'schluss' ? 'SR' : 'TR'} ${nr}`;
            return send(exportOnre(lv, nr, { version, mitBlaettern: (req.query as Record<string, string>).blaetter !== '0', dateiname: `${base} ${nr}.${r?.art === 'schluss' ? 'SR' : 'TR'}.onre` }), 'application/xml; charset=utf-8', 'onre', name);
          } catch (e) {
            return reply.code(404).send({ fehler: (e as Error).message });
          }
        case 'leistungsmeldung-xlsx':
          return send(await exportLeistungsmeldungXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Leistungsmeldung');
        case 'aufklaerung-pdf':
        case 'aufklaerung-docx': {
          const bieterId = req.query.bieter ?? '';
          const name = `Aufklärung ${lv.vergabe?.bieter.find((b) => b.id === bieterId)?.name ?? ''}`.trim();
          try {
            return req.params.format.toLowerCase() === 'aufklaerung-pdf'
              ? send(await exportAufklaerungPdf(lv, bieterId), 'application/pdf', 'pdf', name)
              : send(await exportAufklaerungDocx(lv, bieterId), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', name);
          } catch (e) {
            return reply.code(400).send({ fehler: (e as Error).message });
          }
        }
        case 'vergabevermerk-pdf':
          return send(await exportVergabevermerkPdf(lv), 'application/pdf', 'pdf', 'Vergabevermerk');
        case 'oeffnungsprotokoll-pdf':
          return send(await exportOeffnungsprotokollPdf(lv), 'application/pdf', 'pdf', 'Angebotsoeffnung');
        case 'oeffnungsprotokoll-docx':
          return send(await exportOeffnungsprotokollDocx(lv), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'Angebotsoeffnung');
        case 'abweichung-pdf':
          return send(await exportAbweichungsanalysePdf(lv, { mengenbasis: mengenbasisAus((req.query as Record<string, string>).mengen) }), 'application/pdf', 'pdf', 'Abweichungsanalyse');
        case 'varianten-pdf':
          return send(await exportVariantenPdf(lv, { mengenbasis: mengenbasisAus((req.query as Record<string, string>).mengen) }), 'application/pdf', 'pdf', 'Varianten');
        case 'idente-pdf':
          return send(await exportIdentePdf(lv, { nurHgOg: (req.query as Record<string, string>).hgog === '1' }), 'application/pdf', 'pdf', 'Idente Positionen');
        case 'abc-xlsx': {
          const q = req.query as Record<string, string | undefined>;
          return send(await exportAbcXlsx(lv, { bieterId: q.bieter || undefined, grenzeA: q.a || undefined, grenzeB: q.b || undefined, mengenbasis: mengenbasisAus(q.mengen) }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'ABC-Analyse');
        }
        case 'vergabevermerk-docx':
          return send(await exportVergabevermerkDocx(lv), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'Vergabevermerk');
        case 'kalkulation-xlsx':
          if (!lv.kalkulation) return reply.code(404).send({ fehler: 'Für dieses LV gibt es keine Kalkulation.' });
          return send(await exportKalkulationXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Kalkulation');
        case 'ausmass-pdf':
          try {
            return send(await exportAusmassPdf(lv, req.query.nr ? Number(req.query.nr) : undefined), 'application/pdf', 'pdf', 'Ausmass');
          } catch (e) {
            return reply.code(404).send({ fehler: (e as Error).message });
          }
        case 'aufmassblaetter-pdf': case 'summenblatt-pdf': case 'summenblatt-xlsx': {
          const q = req.query as Record<string, string | undefined>;
          const auswahl = {
            bisRechnung: q.nr ? Number(q.nr) : undefined,
            mitAbgrenzung: q.abgrenzung === '1' || (req.params.format === 'aufmassblaetter-pdf' && !q.nr),
            bauteil: q.bauteil,
            blattIds: q.blatt ? q.blatt.split(',') : undefined,
            bereiche: Object.fromEntries((['lz', 'az', 'bauteil', 'blatt', 'firma', 'partie', 'vorgang', 'takt'] as const)
              .filter((k) => q[`${k}Von`] || q[`${k}Bis`]).map((k) => [k, { von: q[`${k}Von`], bis: q[`${k}Bis`] }])),
            posVon: q.posVon, posBis: q.posBis,
            umfang: q.umfang === 'alle' || q.umfang === 'ohne-abgrenzung' || q.umfang === 'nur-abgrenzung' ? q.umfang : undefined,
          } as const;
          if (req.params.format === 'aufmassblaetter-pdf') return send(await exportAufmassblaetterPdf(lv, auswahl, { mitPreisen: q.preise === '1', pruefstatus: q.pruef === 'geprueft' || q.pruef === 'ungeprueft' ? q.pruef : undefined }), 'application/pdf', 'pdf', 'Aufmassblaetter');
          if (req.params.format === 'summenblatt-pdf') return send(await exportSummenblattPdf(lv, auswahl, { ohneBlattnachweis: q.nachweis === '0', mitPreisen: q.preise === '1', nurKorrekturen: q.korrekturen === '1', details: q.details === '1', zeilennummer: q.zeilennr === '1', variablen: q.variablen === '1', seiteJePosition: q.seite === '1' }), 'application/pdf', 'pdf', 'Summenblatt');
          return send(await exportSummenblattXlsx(lv, auswahl), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Summenblatt');
        }
        case 'vergleich-xlsx': case 'vergleich-pdf': {
          const mit = (req.query as Record<string, string | undefined>).mit;
          const anderes = mit ? await laden(mit, reply, req) : undefined;
          if (!anderes) return reply.sent ? reply : reply.code(400).send({ fehler: 'Vergleichs-LV fehlt (?mit=…)' });
          // Das gewählte LV ist der ältere Stand
          return req.params.format === 'vergleich-pdf'
            ? send(await exportLvVergleichPdf(anderes.lv, lv), 'application/pdf', 'pdf', 'Mengendifferenzen')
            : send(await exportLvVergleichXlsx(anderes.lv, lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Mengendifferenzen');
        }
        case 'uebersetzung-xlsx':
          return send(await exportUebersetzungXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Uebersetzung');
        case 'tops-xlsx':
          return send(await exportTopsXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Topzuordnung');
        case 'nachtraege-pdf':
          return send(await exportNachtragshistoriePdf(lv), 'application/pdf', 'pdf', 'Nachtragshistorie');
        case 'mengenvergleich-xlsx': {
          const q = req.query as Record<string, string | undefined>;
          return send(await exportMengenvergleichXlsx(lv, { schwelleProzent: q.schwelle || undefined }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Mengenvergleich');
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

/** Liest jede unterstützte Datei: XML-/GAEB-Formate, ZIP sowie Excel- und CSV-Tabellen */
export async function dateiLesen(dateiname: string, bytes: Uint8Array): Promise<{ lv: Leistungsverzeichnis; hinweise: string[] }> {
  if (/\.onre$/i.test(dateiname)) {
    const { lv, uebernahme: u } = lvAusOnre(onreLesen(decodeXml(bytes), dateiname));
    const hinweise = [`Abrechnungsdatei: Rechnung ${u.rechnung.nr} mit ${u.uebernommen} Positionen und ${u.blaetter} Aufmaßblättern übernommen`];
    return { lv, hinweise };
  }
  if (/\.xlsx$/i.test(dateiname)) { const e = await lvAusXlsx(bytes, dateiname); return { lv: e.lv, hinweise: e.hinweise }; }
  if (/\.(csv|txt)$/i.test(dateiname)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const e = lvAusCsv(text.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : text, dateiname);
    return { lv: e.lv, hinweise: e.hinweise };
  }
  return { lv: importBytes(dateiname, bytes), hinweise: [] };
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
