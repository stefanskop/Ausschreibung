import type { LbAuswahl, Leistungsverzeichnis } from '@ausschreibung/core';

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
}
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
}
export interface AuthStatus {
  anmeldungAktiv: boolean;
  einrichtungNoetig: boolean;
  benutzer: Benutzer | null;
}
export type LvEvent =
  | { typ: 'gespeichert'; version: number; von?: string; verbindung?: string }
  | { typ: 'geloescht'; von?: string }
  | { typ: 'anwesend'; teilnehmer: { verbindung: string; benutzerId?: string; name: string }[] };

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
  benutzerAnlegen: (d: { email: string; name: string; rolle: Rolle; passwort: string }) => post('/api/benutzer', d).then(json<Benutzer>),
  benutzerAendern: (id: string, d: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string }>) =>
    post(`/api/benutzer/${id}`, d, 'PATCH').then(json<Benutzer>),

  list: (art?: 'leistungsbuch') => fetch(`/api/lvs${art ? `?art=${art}` : ''}`).then(json<LvSummary[]>),
  get: (id: string) => fetch(`/api/lvs/${id}`).then(json<StoredLv>),
  create: (data: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string }) => post('/api/lvs', data).then(json<StoredLv>),
  importFile: (file: File) =>
    fetch(`/api/lvs/import?dateiname=${encodeURIComponent(file.name)}`, {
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
  events: (id: string) => new EventSource(`/api/lvs/${id}/events?verbindung=${VERBINDUNG}`),
  exportUrl: (id: string, format: 'onlv' | 'xlsx' | 'pdf', query = '') => `/api/lvs/${id}/export/${format}${query}`,
};
