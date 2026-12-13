import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { allePositionen, exportGaebXml, importOnlv } from '@ausschreibung/core';
import { buildApp } from '../src/app.js';
import { FileLvRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-g-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fx = (n: string) => readFileSync(join(__dirname, '../../../packages/core/test/fixtures', n), 'utf8');
const bin = { 'content-type': 'application/octet-stream' };

describe('GAEB über die API', async () => {
  const app = await buildApp({ repo: new FileLvRepository(dir) });

  it('importiert eine X83 und exportiert X81/X83/X84/X86', async () => {
    const imp = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.x83', payload: Buffer.from(fx('beispiel.x83')), headers: bin });
    expect(imp.statusCode).toBe(201);
    const id = imp.json().lv.id as string;
    expect(imp.json().lv.quelle.format).toBe('GAEB');
    const docx = await app.inject(`/api/lvs/${id}/export/docx`);
    expect(docx.statusCode).toBe(200);
    expect(docx.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const d90 = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.d83', payload: readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.d83')), headers: bin });
    expect(d90.statusCode).toBe(201);
    expect(d90.json().lv.leistungsgruppen[0].ueberschrift).toBe('Erdarbeiten');
    expect(JSON.stringify(d90.json().lv)).toContain('Böschungen');
    for (const ph of ['x81', 'x83', 'x84', 'x86']) {
      const r = await app.inject(`/api/lvs/${id}/export/${ph}`);
      expect(r.statusCode).toBe(200);
      expect(r.headers['content-disposition']).toContain(`.${ph}`);
      expect(r.body).toContain(`GAEB_DA_XML/DA${ph.slice(1)}/3.3`);
    }
  });

  it('liest ein Angebot als GAEB X84 in die Vergabe ein', async () => {
    const imp = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.onlv', payload: Buffer.from(fx('beispiel.onlv')), headers: bin });
    const id = imp.json().lv.id as string;
    const { lv, version } = (await app.inject(`/api/lvs/${id}`)).json();
    lv.vergabe = { bieter: [{ id: 'b1', name: 'Gamma Bau' }], angebote: [] };
    const saved = (await app.inject({ method: 'PUT', url: `/api/lvs/${id}`, payload: { lv, version } })).json();
    const bieter = importOnlv(fx('beispiel.onlv'));
    for (const k of allePositionen(bieter)) if (k.pos.einheit) k.pos.einheitspreis = '42';
    const x84 = exportGaebXml(bieter, { phase: '84' });
    const r = await app.inject({ method: 'POST', url: `/api/lvs/${id}/angebote/import?bieter=b1&dateiname=gamma.x84&version=${saved.version}`, payload: Buffer.from(x84), headers: bin });
    expect(r.statusCode).toBe(200);
    expect(r.json().bericht.anzahlPreise).toBe(3);
    expect(r.json().bericht.unbekannt).toEqual([]);
  });
});
