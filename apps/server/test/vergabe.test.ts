import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { allePositionen, exportOnlv, importOnlv } from '@ausschreibung/core';
import { exportXlsx } from '@ausschreibung/core/export/xlsx';
import { buildApp } from '../src/app.js';
import { FileLvRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-v-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fixture = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'), 'utf8');

function bieterDatei(eps: Record<string, string>) {
  const lv = importOnlv(fixture);
  lv.art = 'angebots-lv';
  for (const k of allePositionen(lv)) if (eps[k.nr]) k.pos.einheitspreis = eps[k.nr];
  return lv;
}

describe('Vergabe-API', async () => {
  const app = await buildApp({ repo: new FileLvRepository(dir) });
  const imp = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv.onlv', payload: fixture, headers: { 'content-type': 'application/octet-stream' } });
  const id = imp.json().lv.id as string;

  it('liest Angebote (ONLV und Excel) ein und exportiert den Preisspiegel', async () => {
    const { lv, version } = (await app.inject(`/api/lvs/${id}`)).json();
    lv.vergabe = { bieter: [{ id: 'b1', name: 'Alpha Bau' }, { id: 'b2', name: 'Beta Bau' }], angebote: [] };
    const saved = (await app.inject({ method: 'PUT', url: `/api/lvs/${id}`, payload: { lv, version } })).json();

    const onlv = exportOnlv(bieterDatei({ '011202B': '100', '033301A': '80' }));
    const r1 = await app.inject({ method: 'POST', url: `/api/lvs/${id}/angebote/import?bieter=b1&dateiname=alpha.onlv&version=${saved.version}`, payload: Buffer.from(onlv), headers: { 'content-type': 'application/octet-stream' } });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().bericht.anzahlPreise).toBe(2);

    const xlsx = await exportXlsx(bieterDatei({ '011202A': '5', '011202B': '90', '033301A': '85' }));
    const r2 = await app.inject({ method: 'POST', url: `/api/lvs/${id}/angebote/import?bieter=b2&dateiname=beta.xlsx`, payload: xlsx, headers: { 'content-type': 'application/octet-stream' } });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().lv.vergabe.angebote).toHaveLength(2);

    const fremd = await app.inject({ method: 'POST', url: `/api/lvs/${id}/angebote/import?bieter=xx&dateiname=a.onlv`, payload: Buffer.from(onlv), headers: { 'content-type': 'application/octet-stream' } });
    expect(fremd.statusCode).toBe(400);

    const ps = await app.inject(`/api/lvs/${id}/export/preisspiegel-xlsx`);
    expect(ps.statusCode).toBe(200);
    const pdf = await app.inject(`/api/lvs/${id}/export/preisspiegel-pdf`);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    const pdfOpt = await app.inject(`/api/lvs/${id}/export/preisspiegel-pdf?fehlend=hoechst&nachlaesse=1&kosten=1&vergleich=xx&ausfuehrung=1|1`);
    expect(pdfOpt.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    for (const f of ['abweichung-pdf', 'varianten-pdf']) {
      const r = await app.inject(`/api/lvs/${id}/export/${f}`);
      expect(r.statusCode, f).toBe(200);
      expect(r.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    }

    const auftrag = await app.inject({ method: 'POST', url: `/api/lvs/${id}/auftrag`, payload: { bieterId: 'b1' } });
    expect(auftrag.statusCode).toBe(201);
    expect(auftrag.json().lv.art).toBe('angebots-lv');
    const auftragOnlv = (await app.inject(`/api/lvs/${auftrag.json().lv.id}/export/onlv`)).body;
    expect(auftragOnlv).toContain('<on:gesamt>100.00</on:gesamt>');
  });
});
