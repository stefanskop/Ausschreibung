/**
 * REST-API des Ausschreibungsprogramms.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import {
  createLv,
  detectFormat,
  exportOnlv,
  FormatNichtUnterstuetzt,
  importFile,
  statistik,
  zusammenstellung,
  type Leistungsverzeichnis,
} from '@ausschreibung/core';
import { exportXlsx } from '@ausschreibung/core/export/xlsx';
import { exportPdf } from '@ausschreibung/core/export/pdf';
import { VersionConflictError, type LvRepository } from './repository.js';

export interface AppOptions {
  repo: LvRepository;
  /** Verzeichnis mit der gebauten Web-Oberfläche (optional) */
  webDir?: string;
  logger?: boolean;
}

export async function buildApp({ repo, webDir, logger = false }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger, bodyLimit: 50 * 1024 * 1024 });

  // Dateien als Rohdaten annehmen (Import)
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/lvs', async () => repo.list());

  app.post<{ Body: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string } }>('/api/lvs', async (req, reply) => {
    const lv = createLv(req.body ?? {});
    const stored = await repo.save(lv);
    return reply.code(201).send(stored);
  });

  app.post<{ Querystring: { dateiname?: string }; Body: Buffer }>('/api/lvs/import', async (req, reply) => {
    const dateiname = req.query.dateiname ?? 'import.onlv';
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ fehler: 'Datei als application/octet-stream senden' });
    const text = req.body.toString('utf8');
    try {
      const lv = importFile(dateiname, text);
      const stored = await repo.save(lv);
      return reply.code(201).send({ ...stored, statistik: statistik(lv) });
    } catch (e) {
      if (e instanceof FormatNichtUnterstuetzt) return reply.code(415).send({ fehler: e.message, format: detectFormat(dateiname, text) });
      return reply.code(400).send({ fehler: (e as Error).message });
    }
  });

  app.get<{ Params: { id: string } }>('/api/lvs/:id', async (req, reply) => {
    const s = await repo.get(req.params.id).catch(() => undefined);
    if (!s) return reply.code(404).send({ fehler: 'LV nicht gefunden' });
    return s;
  });

  app.put<{ Params: { id: string }; Body: { lv: Leistungsverzeichnis; version?: number } }>('/api/lvs/:id', async (req, reply) => {
    const { lv, version } = req.body ?? ({} as never);
    if (!lv || lv.id !== req.params.id) return reply.code(400).send({ fehler: 'LV-ID passt nicht' });
    try {
      return await repo.save(lv, version);
    } catch (e) {
      if (e instanceof VersionConflictError) return reply.code(409).send({ fehler: e.message, version: e.current });
      throw e;
    }
  });

  app.delete<{ Params: { id: string } }>('/api/lvs/:id', async (req, reply) => {
    const ok = await repo.delete(req.params.id).catch(() => false);
    return reply.code(ok ? 204 : 404).send();
  });

  app.get<{ Params: { id: string } }>('/api/lvs/:id/zusammenstellung', async (req, reply) => {
    const s = await repo.get(req.params.id).catch(() => undefined);
    if (!s) return reply.code(404).send({ fehler: 'LV nicht gefunden' });
    return zusammenstellung(s.lv);
  });

  app.get<{ Params: { id: string; format: string }; Querystring: { preise?: string; kurz?: string } }>(
    '/api/lvs/:id/export/:format',
    async (req, reply) => {
      const s = await repo.get(req.params.id).catch(() => undefined);
      if (!s) return reply.code(404).send({ fehler: 'LV nicht gefunden' });
      const lv = s.lv;
      const base = safeFilename(`${lv.kenndaten.lvCode ?? 'LV'} ${lv.kenndaten.lvBezeichnung ?? ''}`.trim());
      const send = (data: Buffer | string, type: string, ext: string) =>
        reply
          .header('Content-Type', type)
          .header('Content-Disposition', `attachment; filename="${base}.${ext}"; filename*=UTF-8''${encodeURIComponent(base)}.${ext}`)
          .send(data);
      switch (req.params.format.toLowerCase()) {
        case 'onlv':
          return send(exportOnlv(lv, { dateiname: `${base}.onlv` }), 'application/xml; charset=utf-8', 'onlv');
        case 'xlsx':
          return send(await exportXlsx(lv), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
        case 'pdf':
          return send(await exportPdf(lv, { mitPreisen: req.query.preise === '1', langtext: req.query.kurz !== '1' }), 'application/pdf', 'pdf');
        case 'onlb':
          return reply.code(501).send({ fehler: 'ONLB-Export folgt in Phase 2 (siehe Roadmap).' });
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

function safeFilename(s: string): string {
  return s.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 100) || 'LV';
}
