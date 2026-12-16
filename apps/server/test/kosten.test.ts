import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { FileLvRepository, FileProjektRepository } from '../src/repository.js';

const dir = mkdtempSync(join(tmpdir(), 'ausschreibung-k-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fixture = readFileSync(join(__dirname, '../../../packages/core/test/fixtures/beispiel.onlv'), 'utf8');

describe('Kosten, Abrechnung und Preisdatenbank (API)', async () => {
  const repo = new FileLvRepository(join(dir, 'lvs'));
  const app = await buildApp({ repo, projekte: new FileProjektRepository(join(dir, 'projekte.json'), repo) });

  it('verfolgt Kosten eines Projekts und rechnet ab', async () => {
    const p = (await app.inject({ method: 'POST', url: '/api/projekte', payload: { name: 'Testprojekt' } })).json();
    const imp = await app.inject({ method: 'POST', url: `/api/lvs/import?dateiname=lv.onlv&projekt=${p.id}`, payload: fixture, headers: { 'content-type': 'application/octet-stream' } });
    const { lv, version } = imp.json();
    lv.kostengruppe = '2';
    lv.vergabe = {
      bieter: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }],
      angebote: [
        { id: 'x', bieterId: 'a', preise: { '011202B': { ep: '100' }, '033301A1': { ep: '80' } } },
        { id: 'y', bieterId: 'b', preise: { '011202B': { ep: '120' }, '033301A1': { ep: '90' } } },
      ],
    };
    await app.inject({ method: 'PUT', url: `/api/lvs/${lv.id}`, payload: { lv, version } });
    const auftrag = (await app.inject({ method: 'POST', url: `/api/lvs/${lv.id}/auftrag`, payload: { bieterId: 'a' } })).json();
    expect(auftrag.lv.projektId).toBe(p.id);

    // Abrechnung am Auftrags-LV
    const a = auftrag.lv;
    a.abrechnung = { rechnungen: [{ id: 'r1', nr: 1, art: 'teil', status: 'geprueft', mengen: { '033301A1': { eingereicht: '50', geprueft: '40' } } }], regie: [], nachtraege: [], deckungsruecklassProzent: '10' };
    const gesp = await app.inject({ method: 'PUT', url: `/api/lvs/${a.id}`, payload: { lv: a, version: auftrag.version } });
    expect(gesp.statusCode).toBe(200);
    const pdf = await app.inject(`/api/lvs/${a.id}/export/rechnung-pdf?nr=1`);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    const opt = await app.inject(`/api/lvs/${a.id}/export/rechnung-pdf?nr=1&kopfdaten=ohne&maske=zweizeilig&briefkopf=auftragnehmer&langtexte=1&fehler=1&abstand=2&rnu=3&skonto=10&k1=-12,00&k1u=-2,00&k2=abc`);
    expect(opt.statusCode).toBe(200);
    expect(opt.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect((await app.inject(`/api/lvs/${a.id}/export/rechnung-pdf?nr=9`)).statusCode).toBe(404);
    const am = await app.inject(`/api/lvs/${a.id}/export/ausmass-pdf?nr=1`);
    expect(am.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect(am.headers['content-disposition']).toContain('Ausmass');
    expect((await app.inject(`/api/lvs/${a.id}/export/ausmass-pdf?nr=7`)).statusCode).toBe(404);
    const vv = await app.inject(`/api/lvs/${lv.id}/export/vergabevermerk-pdf`);
    expect(vv.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    const vd = await app.inject(`/api/lvs/${lv.id}/export/vergabevermerk-docx`);
    expect(vd.rawPayload.subarray(0, 2).toString()).toBe('PK');
    expect(vd.headers['content-disposition']).toContain('Vergabevermerk');
    expect((await app.inject(`/api/lvs/${lv.id}/export/kalkulation-xlsx`)).statusCode).toBe(404);
    const mitKalk = (await app.inject(`/api/lvs/${a.id}`)).json();
    mitKalk.lv.kalkulation = { grundlagen: { arbeitskraefte: [{ id: 'k1', bezeichnung: 'FA', anzahl: '1', stundenlohn: '20' }], zuschlagLohn: {}, zuschlagSonstiges: {} }, positionen: {} };
    expect((await app.inject({ method: 'PUT', url: `/api/lvs/${a.id}`, payload: mitKalk })).statusCode).toBe(200);
    const kx = await app.inject(`/api/lvs/${a.id}/export/kalkulation-xlsx`);
    expect(kx.statusCode).toBe(200);
    expect(kx.headers['content-disposition']).toContain('Kalkulation');

    // Projektkonto und Partner
    const k0 = (await app.inject(`/api/projekte/${p.id}/konto`)).json();
    expect(k0.auswertung.zeilen).toHaveLength(1);
    expect(k0.auswertung.zeilen[0]).toMatchObject({ auftragnehmer: 'Alpha', ungeprueft: 0 });
    expect(k0.partnerVorschlaege[0]).toMatchObject({ rolle: 'Auftragnehmer', firma: 'Alpha' });
    const zahl = { zahlungen: [{ id: 'z1', datum: '2027-04-01', lvId: a.id, rechnungNr: 1, betrag: '1000', art: 'zahlung' }] };
    expect((await app.inject({ method: 'PUT', url: `/api/projekte/${p.id}/modul/konto`, payload: zahl })).statusCode).toBe(200);
    const k1 = (await app.inject(`/api/projekte/${p.id}/konto`)).json();
    expect(k1.auswertung.zeilen[0].gezahlt).toBe('1000.00');
    await app.inject({ method: 'PUT', url: `/api/projekte/${p.id}/modul/partner`, payload: { partner: k0.partnerVorschlaege } });
    const adressen = (await app.inject('/api/partner')).json();
    expect(adressen.map((x: { firma: string }) => x.firma)).toEqual(['Alpha']);
    expect((await app.inject(`/api/projekte/${p.id}/konto`)).json().partnerVorschlaege).toEqual([]);

    const plan = { stufe: 'Kostenschätzung', eintraege: [{ id: 'k1', kg: '2', bezeichnung: 'Rohbau', betrag: '10000' }] };
    expect((await app.inject({ method: 'PUT', url: `/api/projekte/${p.id}/kostenplan`, payload: plan })).statusCode).toBe(200);
    // Projektdaten ändern lässt den Kostenplan unberührt
    await app.inject({ method: 'PATCH', url: `/api/projekte/${p.id}`, payload: { ort: 'Linz' } });
    const k = (await app.inject(`/api/projekte/${p.id}/kosten`)).json();
    expect(k.plan.eintraege).toHaveLength(1);
    const kg2 = k.verfolgung.zeilen.find((z: { kg: string }) => z.kg === '2');
    expect(kg2).toMatchObject({ budget: '10000.00', auftrag: '9960.00', abgerechnet: '3200.00', prognose: '9960.00' });
    // Excel-Ausgabe, Wiedereinlesen und Vorlagen für die Kostenschätzung
    const kx2 = await app.inject(`/api/projekte/${p.id}/kosten/xlsx`);
    expect(kx2.statusCode).toBe(200);
    const kimp = await app.inject({ method: 'POST', url: `/api/projekte/${p.id}/kosten/import?dateiname=k.xlsx`, payload: kx2.rawPayload, headers: { 'content-type': 'application/octet-stream' } });
    expect(kimp.statusCode).toBe(200);
    expect(kimp.json().eintraege).toEqual([expect.objectContaining({ kg: '2', bezeichnung: 'Rohbau', betrag: '10000' })]);
    const vorlagen = (await app.inject('/api/kosten/vorlagen')).json();
    expect(vorlagen[0]).toMatchObject({ summen: { 2: '10000.00' }, anteile: { 2: '100.0000' } });

    // Preisdatenbank: das Auftrags-LV sieht die Angebote des Ausschreibungs-LV nicht als „fremde“ Preise
    const neu = await app.inject({ method: 'POST', url: '/api/lvs/import?dateiname=lv2.onlv', payload: fixture, headers: { 'content-type': 'application/octet-stream' } });
    const preise = (await app.inject(`/api/lvs/${neu.json().lv.id}/preise`)).json();
    const st = Object.values(preise).find((x) => (x as { einheit: string }).einheit === 'Stk') as { anzahl: number; median: string };
    expect(st).toMatchObject({ anzahl: 3, median: '100.00' });
  });
});
