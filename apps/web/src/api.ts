import type { Leistungsverzeichnis } from '@ausschreibung/core';

export interface LvSummary {
  id: string;
  lvCode?: string;
  vorhaben?: string;
  lvBezeichnung?: string;
  quelle?: string;
  geaendertAm: string;
  version: number;
}
export interface StoredLv {
  lv: Leistungsverzeichnis;
  version: number;
  geaendertAm: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.fehler ?? `Fehler ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  list: () => fetch('/api/lvs').then(json<LvSummary[]>),
  get: (id: string) => fetch(`/api/lvs/${id}`).then(json<StoredLv>),
  create: (data: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string }) =>
    fetch('/api/lvs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }).then(json<StoredLv>),
  importFile: (file: File) =>
    fetch(`/api/lvs/import?dateiname=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
    }).then(json<StoredLv>),
  save: (lv: Leistungsverzeichnis, version: number) =>
    fetch(`/api/lvs/${lv.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lv, version }),
    }).then(json<StoredLv>),
  remove: (id: string) => fetch(`/api/lvs/${id}`, { method: 'DELETE' }),
  exportUrl: (id: string, format: 'onlv' | 'xlsx' | 'pdf', query = '') => `/api/lvs/${id}/export/${format}${query}`,
};
