import type { BimModell, BimModellInfo, Bautagebuch, KontoAuswertung, Kostenplan, Kostenverfolgung, Partner, Projektkonto, Projektpartner, LbAuswahl, Leistungsverzeichnis, Preisstatistik, Pruefbericht } from '@ausschreibung/core';

export interface LvSummary {
  id: string;
  lvCode?: string;
  vorhaben?: string;
  lvBezeichnung?: string;
  quelle?: string;
  art: Leistungsverzeichnis['art'];
  geaendertAm: string;
  geaendertVon?: string;
  version: number;
  projektId?: string;
}
export interface Projekt {
  id: string;
  nummer?: string;
  name: string;
  bauherr?: string;
  ort?: string;
  beschreibung?: string;
  erstelltAm: string;
  /** Mandant (nur Mehrbenutzer-Server mit Mandanten) */
  mandantId?: string;
  /** Projektmodule – nur bei api.projekt(id), nicht in der Liste */
  bautagebuch?: Bautagebuch;
  partner?: Projektpartner;
  konto?: Projektkonto;
}
export type ProjektDaten = Partial<Omit<Projekt, 'id' | 'erstelltAm' | 'mandantId' | 'bautagebuch' | 'partner' | 'konto'>> & { mandantId?: string | null };
export interface StoredLv {
  lv: Leistungsverzeichnis;
  version: number;
  geaendertAm: string;
  geaendertVon?: string;
}
export type Rolle = 'admin' | 'bearbeiter' | 'leser';
export interface Benutzer {
  id: string;
  email: string;
  name: string;
  rolle: Rolle;
  aktiv: boolean;
  /** null = Systembenutzer (alle Mandanten) */
  mandantId: string | null;
}
export interface Mandant {
  id: string;
  name: string;
}
export interface AuthStatus {
  anmeldungAktiv: boolean;
  einrichtungNoetig: boolean;
  benutzer: Benutzer | null;
}
export type LvEvent =
  | { typ: 'gespeichert'; version: number; von?: string; verbindung?: string }
  | { typ: 'geloescht'; von?: string }
  | { typ: 'anwesend'; teilnehmer: { verbindung: string; benutzerId?: string; name: string; positionen?: string[] }[] };

export class ApiError extends Error {
  constructor(message: string, public status: number, public body: Record<string, unknown>) {
    super(message);
  }
}

/** Kennung dieses Browser-Tabs, damit eigene Speicher-Ereignisse erkannt werden. */
export const VERBINDUNG = crypto.randomUUID();

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.fehler ?? `Fehler ${res.status}`, res.status, body);
  }
  return res.json() as Promise<T>;
}

const post = (url: string, body?: unknown, method = 'POST') =>
  fetch(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-verbindung': VERBINDUNG },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const api = {
  status: () => fetch('/api/auth/status').then(json<AuthStatus>),
  einrichten: (d: { email: string; name: string; passwort: string }) => post('/api/auth/einrichten', d).then(json<Benutzer>),
  anmelden: (email: string, passwort: string) => post('/api/auth/anmelden', { email, passwort }).then(json<Benutzer>),
  abmelden: () => post('/api/auth/abmelden').then(json),

  benutzer: () => fetch('/api/benutzer').then(json<Benutzer[]>),
  mandanten: () => fetch('/api/mandanten').then(json<Mandant[]>),
  mandantAnlegen: (name: string) => post('/api/mandanten', { name }).then(json<Mandant>),
  mandantAendern: (id: string, name: string) => post(`/api/mandanten/${id}`, { name }, 'PATCH').then(json<Mandant>),
  mandantEntfernen: (id: string) => fetch(`/api/mandanten/${id}`, { method: 'DELETE' }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler ?? `Fehler ${r.status}`); }),
  benutzerAnlegen: (d: { email: string; name: string; rolle: Rolle; passwort: string; mandantId?: string | null }) => post('/api/benutzer', d).then(json<Benutzer>),
  benutzerAendern: (id: string, d: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string; mandantId: string | null }>) =>
    post(`/api/benutzer/${id}`, d, 'PATCH').then(json<Benutzer>),

  list: (art?: 'leistungsbuch', projekt?: string) => {
    const q = new URLSearchParams();
    if (art) q.set('art', art);
    if (projekt !== undefined) q.set('projekt', projekt);
    const qs = q.toString();
    return fetch(`/api/lvs${qs ? `?${qs}` : ''}`).then(json<LvSummary[]>);
  },
  projekte: () => fetch('/api/projekte').then(json<Projekt[]>),
  projektAnlegen: (d: ProjektDaten) => post('/api/projekte', d).then(json<Projekt>),
  projektAendern: (id: string, d: ProjektDaten) => post(`/api/projekte/${id}`, d, 'PATCH').then(json<Projekt>),
  projektEntfernen: (id: string) => fetch(`/api/projekte/${id}`, { method: 'DELETE' }),
  alsLeistungsbuch: (id: string, d: { kennung: string; bezeichnung: string; version?: string }) =>
    post(`/api/lvs/${id}/als-leistungsbuch`, d).then(json<StoredLv>),
  get: (id: string) => fetch(`/api/lvs/${id}`).then(json<StoredLv>),
  create: (data: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string; projektId?: string }) => post('/api/lvs', data).then(json<StoredLv>),
  importFile: (file: File, projekt?: string) =>
    fetch(`/api/lvs/import?dateiname=${encodeURIComponent(file.name)}${projekt ? `&projekt=${encodeURIComponent(projekt)}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
    }).then(json<StoredLv>),
  save: (lv: Leistungsverzeichnis, version: number) => post(`/api/lvs/${lv.id}`, { lv, version }, 'PUT').then(json<StoredLv>),
  remove: (id: string) => fetch(`/api/lvs/${id}`, { method: 'DELETE' }),
  uebernahme: (lvId: string, lbId: string, auswahl: LbAuswahl[], version: number) =>
    post(`/api/lvs/${lvId}/uebernahme`, { lbId, auswahl, version }).then(
      json<StoredLv & { ergebnis: { neuePositionen: string[]; bereitsVorhanden: string[] } }>,
    ),
  protokoll: (id: string) => fetch(`/api/lvs/${id}/protokoll`).then(json<{ version: number; aktion: string; zeitpunkt: string; name: string | null }[]>),
  sperre: (id: string, positionen: string[]) => post(`/api/lvs/${id}/sperre`, { positionen }).then(json<{ belegt: Record<string, string> }>),
  events: (id: string) => new EventSource(`/api/lvs/${id}/events?verbindung=${VERBINDUNG}`),
  angebotImport: (id: string, bieterId: string, file: File, version: number) =>
    fetch(`/api/lvs/${id}/angebote/import?bieter=${encodeURIComponent(bieterId)}&dateiname=${encodeURIComponent(file.name)}&version=${version}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-verbindung': VERBINDUNG },
      body: file,
    }).then(json<StoredLv & { bericht: Pruefbericht }>),
  bimHochladen: (id: string, file: File) =>
    fetch(`/api/lvs/${id}/bim?dateiname=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }).then(json<BimModellInfo>),
  bimModell: (id: string, mid: string) => fetch(`/api/lvs/${id}/bim/${mid}`).then(json<BimModell>),
  bimLoeschen: (id: string, mid: string) => fetch(`/api/lvs/${id}/bim/${mid}`, { method: 'DELETE' }),
  bimXlsxUrl: (id: string, mid: string) => `/api/lvs/${id}/bim/${mid}/xlsx`,
  preise: (id: string) => fetch(`/api/lvs/${id}/preise`).then(json<Record<string, Preisstatistik>>),
  konto: (id: string) => fetch(`/api/projekte/${id}/konto`).then(json<{ konto: Projektkonto; auswertung: KontoAuswertung; partnerVorschlaege: Partner[] }>),
  adressbuch: () => fetch('/api/partner').then(json<(Partner & { projekt: string })[]>),
  projekt: (id: string) => fetch(`/api/projekte/${id}`).then(json<Projekt>),
  modulSpeichern: (id: string, modul: 'bautagebuch' | 'partner' | 'konto', daten: unknown) => post(`/api/projekte/${id}/modul/${modul}`, daten, 'PUT').then(json<Projekt>),
  kosten: (projektId: string) => fetch(`/api/projekte/${projektId}/kosten`).then(json<{ projekt: Projekt; plan: Kostenplan; verfolgung: Kostenverfolgung }>),
  kostenplanSpeichern: (projektId: string, plan: Kostenplan) => post(`/api/projekte/${projektId}/kostenplan`, plan, 'PUT').then(json<Projekt>),
  auftrag: (id: string, bieterId: string) => post(`/api/lvs/${id}/auftrag`, { bieterId }).then(json<StoredLv>),
  exportUrl: (id: string, format: 'onlv' | 'onlb' | 'xlsx' | 'pdf' | 'docx' | 'x81' | 'x83' | 'x84' | 'x86' | 'preisspiegel-xlsx' | 'preisspiegel-pdf' | 'preisspiegel-lg-pdf' | 'rechnung-pdf' | 'vergabevermerk-pdf' | 'vergabevermerk-docx' | 'ausmass-pdf' | 'kalkulation-xlsx', query = '') => `/api/lvs/${id}/export/${format}${query}`,
};
