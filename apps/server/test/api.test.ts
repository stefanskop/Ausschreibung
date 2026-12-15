import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileLvRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fixture = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'));

describe('REST-API', async () => {
  const app = await buildApp({ repo: new FileLvRepository(dir) });
  let id = '';

  it('importiert eine ONLV-Datei', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=beispiel.onlv', payload: fixture, headers: { 'content-type': 'application/octet-stream' } });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    id = body.lv.id;
    expect(body.statistik.positionen).toBe(4);
    expect(body.version).toBe(1);
  });

  it('listet und lädt LVs', async () => {
    const list = (await app.inject('/api/lvs')).json();
    expect(list).toHaveLength(1);
    expect(list[0].vorhaben).toBe('Musterprojekt Wohnhausanlage');
    expect((await app.inject(`/api/lvs/${id}`)).json().lv.kenndaten.lvCode).toBe('01');
  });

  it('speichert mit Versionsprüfung', async () => {
    const { lv, version } = (await app.inject(`/api/lvs/${id}`)).json();
    lv.kenndaten.lvBezeichnung = 'Geändert';
    const ok = await app.inject({ method: 'PUT', url: `/api/lvs/${id}`, payload: { lv, version } });
    expect(ok.statusCode).toBe(200);
    const conflict = await app.inject({ method: 'PUT', url: `/api/lvs/${id}`, payload: { lv, version } });
    expect(conflict.statusCode).toBe(409);
  });

  it('exportiert ONLV, XLSX und PDF', async () => {
    const onlv = await app.inject(`/api/lvs/${id}/export/onlv`);
    expect(onlv.statusCode).toBe(200);
    expect(onlv.body).toContain('<on:lvbezeichnung>Geändert</on:lvbezeichnung>');
    const xlsx = await app.inject(`/api/lvs/${id}/export/xlsx`);
    expect(xlsx.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const pdf = await app.inject(`/api/lvs/${id}/export/pdf`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  }, 20000);

  it('exportiert ONLV mit Umfang (Positionsbereich) und LV-Art', async () => {
    const teil = await app.inject(`/api/lvs/${id}/export/onlv?von=0112&bis=0112&art=ausschreibungs-lv`);
    expect(teil.statusCode).toBe(200);
    expect(teil.body).toContain('Bewachung');
    expect(teil.body).not.toContain('Pfahl 0-15m');
    const leer = await app.inject(`/api/lvs/${id}/export/onlv?markierung=Q`);
    expect(leer.statusCode).toBe(400);
  });

  it('meldet nicht unterstützte Formate', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.xls', payload: Buffer.from('xx'), headers: { 'content-type': 'application/octet-stream' } });
    expect(res.statusCode).toBe(415);
  });

  it('weist ungültige IDs ab', async () => {
    expect((await app.inject('/api/lvs/..%2Fetc')).statusCode).toBe(404);
  });
});
