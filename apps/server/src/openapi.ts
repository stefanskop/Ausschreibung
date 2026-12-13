/**
 * Schnittstellenbeschreibung (OpenAPI 3) für andere Programme.
 * Abrufbar unter /api/openapi.json, lesbar unter /api/docs.
 *
 * Jede Route bekommt Bereich (Tag) und Kurzbeschreibung aus der Tabelle unten;
 * Routen ohne Eintrag erscheinen trotzdem, nur ohne Beschreibung.
 */
import type { FastifyInstance } from 'fastify';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import { EREIGNISSE } from './webhooks.js';

const BESCHREIBUNG: Record<string, string> = {
  'GET /api/health': 'Erreichbarkeit und Version',
  'GET /api/auth/status': 'Anmeldestatus, Betriebsart, angemeldeter Benutzer',
  'POST /api/auth/einrichten': 'Ersten Administrator anlegen (nur solange keine Benutzer existieren)',
  'POST /api/auth/anmelden': 'Anmelden mit E-Mail und Passwort (setzt Sitzungs-Cookie)',
  'POST /api/auth/abmelden': 'Abmelden',
  'POST /api/auth/pm': 'Anmeldung über das Projektmanagement (Token des Projektmanagements)',
  'GET /api/benutzer': 'Benutzer auflisten (Administratoren)',
  'POST /api/benutzer': 'Benutzer anlegen (Administratoren)',
  'PATCH /api/benutzer/:id': 'Benutzer ändern (Administratoren)',
  'GET /api/schluessel': 'Eigene API-Schlüssel (Administratoren: alle)',
  'POST /api/schluessel': 'API-Schlüssel anlegen; das Token wird nur in dieser Antwort gezeigt',
  'DELETE /api/schluessel/:id': 'API-Schlüssel widerrufen',
  'GET /api/webhooks': 'Webhooks auflisten (Administratoren)',
  'GET /api/webhooks/ereignisse': 'Verfügbare Ereignisse',
  'POST /api/webhooks': 'Webhook anlegen; Antwort enthält das Geheimnis für die Signatur',
  'PATCH /api/webhooks/:id': 'Webhook ändern (Adresse, Ereignisse, aktiv)',
  'DELETE /api/webhooks/:id': 'Webhook entfernen',
  'POST /api/webhooks/:id/test': 'Test-Nachricht senden',
  'GET /api/projekte': 'Projekte auflisten (Filter ?externeId=)',
  'POST /api/projekte': 'Projekt anlegen',
  'PUT /api/projekte/extern/:externeId': 'Projekt zu einer externen Kennung anlegen oder aktualisieren (idempotent)',
  'GET /api/projekte/:id': 'Projekt mit allen Modulen',
  'PATCH /api/projekte/:id': 'Projektdaten ändern',
  'DELETE /api/projekte/:id': 'Projekt entfernen (LVs bleiben ohne Projekt erhalten)',
  'PUT /api/projekte/:id/modul/:name': 'Projektmodul speichern (bautagebuch, partner, konto)',
  'PUT /api/projekte/:id/kostenplan': 'Kostenplan (ÖNORM B 1801-1) speichern',
  'GET /api/projekte/:id/kosten': 'Kostenverfolgung: Budget, Aufträge, Nachträge, Rechnungen',
  'GET /api/projekte/:id/konto': 'Projektkonto mit Zahlungen und offenen Beträgen',
  'GET /api/projekte/:id/bautagebuch.pdf': 'Bautagebuch als PDF',
  'GET /api/partner': 'Adressbuch (Projektpartner aller sichtbaren Projekte)',
  'GET /api/lvs': 'LVs auflisten (Filter ?projekt=, ?externeId=, ?art=leistungsbuch)',
  'POST /api/lvs': 'Leeres LV anlegen',
  'POST /api/lvs/import': 'LV-Datei einlesen (ONLV, ONLB, GAEB, Excel) – Datei als application/octet-stream',
  'GET /api/lvs/:id': 'LV mit Version (für optimistisches Sperren beim Speichern)',
  'PUT /api/lvs/:id': 'LV speichern ({ lv, version }); 409 bei zwischenzeitlicher Änderung',
  'DELETE /api/lvs/:id': 'LV löschen',
  'GET /api/lvs/:id/export/:format': 'Export: onlv, onlb, xlsx, pdf, docx, x81–x86, Preisspiegel, Rechnung, Vergabevermerk, Ausmaß, Kalkulation',
  'GET /api/lvs/:id/zusammenstellung': 'Summen je Leistungsgruppe',
  'POST /api/lvs/:id/auftrag': 'Auftrags-LV für einen Bieter erstellen (Zuschlag)',
  'POST /api/lvs/:id/angebote/import': 'Angebot eines Bieters einlesen (ONLV, GAEB X84, Excel)',
  'GET /api/lvs/:id/preise': 'Preisvergleich aus früheren Angeboten',
  'GET /api/lvs/:id/protokoll': 'Änderungsprotokoll',
  'GET /api/lvs/:id/events': 'Live-Ereignisse (Server-Sent Events)',
  'POST /api/lvs/:id/bim': 'IFC-Modell einlesen (application/octet-stream)',
  'GET /api/lvs/:id/bim/:mid': 'Bauteile eines BIM-Modells mit Mengen',
  'GET /api/lvs/:id/bim/:mid/xlsx': 'Bauteilliste als Excel',
  'DELETE /api/lvs/:id/bim/:mid': 'BIM-Modell entfernen',
};

function bereich(url: string): string {
  if (url.startsWith('/api/auth') || url.startsWith('/api/benutzer') || url.startsWith('/api/mandanten') || url.startsWith('/api/schluessel')) return 'Anmeldung und Benutzer';
  if (url.startsWith('/api/webhooks')) return 'Webhooks';
  if (url.includes('/bim')) return 'BIM';
  if (url.startsWith('/api/projekte') || url.startsWith('/api/partner')) return 'Projekte';
  if (url.startsWith('/api/lvs')) return 'Leistungsverzeichnisse';
  return 'Allgemein';
}

export async function apiDokumentation(app: FastifyInstance): Promise<void> {
  app.addHook('onRoute', (r) => {
    if (!r.url.startsWith('/api/') || r.url.startsWith('/api/docs') || r.url === '/api/openapi.json') return;
    const methoden = Array.isArray(r.method) ? r.method : [r.method];
    if (methoden.includes('HEAD') && methoden.length === 1) return;
    const key = `${methoden.find((m) => m !== 'HEAD')} ${r.url}`;
    r.schema = { ...(r.schema ?? {}), tags: [bereich(r.url)], ...(BESCHREIBUNG[key] ? { summary: BESCHREIBUNG[key] } : {}) } as typeof r.schema;
  });
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'Ausschreibung – Schnittstelle',
        version: process.env.APP_VERSION ?? '1',
        description: [
          'Schnittstelle für verbundene Programme (z.B. Projektmanagement).',
          '',
          '**Anmeldung:** API-Schlüssel (unter Einstellungen → API-Schlüssel anlegen) als `Authorization: Bearer asp_…` oder `X-API-Key: asp_…`.',
          'Im Einzelplatzbetrieb ist keine Anmeldung nötig.',
          '',
          '**Verknüpfung:** Projekte und LVs haben eine `externeId` für die Kennung im anderen Programm.',
          '',
          `**Webhooks:** Ereignisse ${Object.keys(EREIGNISSE).map((e) => `\`${e}\``).join(', ')}.`,
          'Jede Nachricht trägt `X-Ausschreibung-Signatur: sha256=<HMAC-SHA256 des Rohinhalts mit dem Geheimnis>`.',
        ].join('\n'),
      },
      components: {
        securitySchemes: {
          apiSchluessel: { type: 'http', scheme: 'bearer', description: 'API-Schlüssel asp_…' },
          cookie: { type: 'apiKey', in: 'cookie', name: 'ausschreibung_sid' },
        },
      },
      security: [{ apiSchluessel: [] }, { cookie: [] }],
    },
  });
  await app.register(fastifySwaggerUi, { routePrefix: '/api/docs', uiConfig: { docExpansion: 'none', deepLinking: true } });
  app.get('/api/openapi.json', { schema: { hide: true } }, async () => app.swagger());
}
