import type { AngebotsbuchEintrag, HaftbriefEintrag, Artikel, Bauelement, Betriebsmittel, K3Satz, Lieferant, Lohntafel, Preisliste, BimModell, BimModellInfo, Bautagebuch, KontoAuswertung, Kostenplan, Kostenverfolgung, Partner, Projektkonto, Projektpartner, LbAuswahl, Leistungsverzeichnis, Preisstatistik, Pruefbericht, UebernahmeOptionen, KostenEintrag, RechnungSummenOptionen, KBlaetter, Preisindex, PreisspeicherEinstellung, VergabeeinheitenStand } from '@ausschreibung/core';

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
  ausschreibungId?: string;
  /** Teilvergabe: beauftragte Leistungsgruppen */
  auftragLgs?: string[];
  auftragBieterId?: string;
}
export interface Projekt {
  id: string;
  nummer?: string;
  name: string;
  bauherr?: string;
  ort?: string;
  beschreibung?: string;
  erstelltAm: string;
  /** Kennung im verbundenen Projektmanagement */
  externeId?: string;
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
export interface LvVersion { id: string; bezeichnung: string; erstellt: string; von?: string }
export type Rolle = 'admin' | 'bearbeiter' | 'leser';
export interface Benutzer {
  id: string;
  email: string;
  name: string;
  rolle: Rolle;
  aktiv: boolean;
  /** null = Systembenutzer (alle Mandanten) */
  mandantId: string | null;
  /** Nur freigegebene Projekte sichtbar */
  projekteBeschraenkt?: boolean;
  /** Freigegebene Projekte mit Rolle je Projekt */
  projektRechte?: Record<string, ProjektRolle>;
}
export type ProjektRolle = 'leser' | 'bearbeiter';
export interface Mandant {
  id: string;
  name: string;
}
/** Link zum Festlegen des Passworts; gesendet = per E-Mail verschickt */
export interface PasswortEinladung { link: string; gesendet: boolean }

export interface AuthStatus {
  anmeldungAktiv: boolean;
  einrichtungNoetig: boolean;
  /** E-Mail-Versand eingerichtet („Passwort vergessen“) */
  mailAktiv?: boolean;
  benutzer: Benutzer | null;
  /** Verbundenes Projektmanagement (für die Anmeldung im eingebetteten Betrieb) */
  pm?: { origin: string; origins?: string[] } | null;
}
export interface ApiSchluessel {
  id: string;
  name: string;
  praefix: string;
  benutzerId: string;
  benutzerName?: string;
  rolle: Rolle;
  erstelltAm: string;
  zuletztGenutzt?: string;
  /** nur direkt nach dem Anlegen */
  token?: string;
}
export interface Webhook {
  id: string;
  url: string;
  ereignisse: string[];
  aktiv: boolean;
  beschreibung?: string;
  erstelltAm: string;
  letzterVersand?: string;
  letzterStatus?: string;
  /** nur direkt nach dem Anlegen */
  geheimnis?: string;
}
export interface PmFirma {
  id: string;
  name: string;
  adresse?: string;
  uid?: string;
  telefon?: string;
  email?: string;
  kontakte: { name: string; funktion?: string; telefon?: string; email?: string }[];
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
export const VERBINDUNG = zufallsId();

/**
 * crypto.randomUUID gibt es nur in „sicheren“ Seiten (HTTPS oder localhost). Im Netzwerk über
 * http://192.168.… fehlt es, getRandomValues ist dagegen überall vorhanden.
 */
export function zufallsId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface FibuStatus { aktiv: boolean; rechnungsnummer: string; maske: string; naechste: string; offen: string[] }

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
    headers: body === undefined ? { 'x-verbindung': VERBINDUNG } : { 'content-type': 'application/json', 'x-verbindung': VERBINDUNG },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export type PreislisteKopf = Omit<Preisliste, 'artikel'> & { anzahl: number };
type StammArt = 'preisliste' | 'betriebsmittel' | 'lieferant' | 'bauelement' | 'lohntafel' | 'k3satz' | 'preisindex';
type StammTyp<A extends StammArt> = A extends 'preisindex' ? Preisindex : A extends 'k3satz' ? K3Satz : A extends 'lohntafel' ? Lohntafel : A extends 'betriebsmittel' ? Betriebsmittel : A extends 'lieferant' ? Lieferant : A extends 'bauelement' ? Bauelement : Preisliste;

export const stammdaten = {
  liste: <A extends Exclude<StammArt, 'preisliste'>>(art: A) => fetch(`/api/stammdaten/${art}`).then(json<StammTyp<A>[]>),
  preislisten: () => fetch('/api/stammdaten/preisliste').then(json<PreislisteKopf[]>),
  get: <A extends StammArt>(art: A, id: string) => fetch(`/api/stammdaten/${art}/${encodeURIComponent(id)}`).then(json<StammTyp<A>>),
  speichern: <A extends StammArt>(art: A, d: StammTyp<A>) => post(`/api/stammdaten/${art}/${encodeURIComponent(d.id)}`, d, 'PUT').then(json<StammTyp<A>>),
  loeschen: (art: StammArt, id: string) => fetch(`/api/stammdaten/${art}/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler ?? `Fehler ${r.status}`); }),
  suche: (id: string, q: string, max = 100) => fetch(`/api/stammdaten/preisliste/${encodeURIComponent(id)}/suche?q=${encodeURIComponent(q)}&max=${max}`).then(json<Artikel[]>),
  preislisteImport: (datei: File) => fetch(`/api/stammdaten/preisliste/import?dateiname=${encodeURIComponent(datei.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei }).then(json<PreislisteKopf & { hinweise: string[] }>),
};

export const angebotsbuch = () => fetch('/api/angebotsbuch').then(json<AngebotsbuchEintrag[]>);
export const haftbriefe = () => fetch('/api/haftbriefe').then(json<HaftbriefEintrag[]>);

export const api = {
  status: () => fetch('/api/auth/status').then(json<AuthStatus>),
  einrichten: (d: { email: string; name: string; passwort: string }) => post('/api/auth/einrichten', d).then(json<Benutzer>),
  anmelden: (email: string, passwort: string) => post('/api/auth/anmelden', { email, passwort }).then(json<Benutzer>),
  abmelden: () => post('/api/auth/abmelden').then(json),
  passwortAendern: (alt: string, neu: string) => post('/api/ich/passwort', { alt, neu }).then(json),
  passwortVergessen: (email: string) => post('/api/auth/passwort-vergessen', { email }).then(json),
  passwortLink: (token: string) => fetch(`/api/auth/passwort-link/${encodeURIComponent(token)}`).then(json<{ name: string; email: string; zweck: 'einladung' | 'zuruecksetzen' }>),
  passwortUeberLink: (token: string, passwort: string) => post('/api/auth/passwort-link', { token, passwort }).then(json<Benutzer>),
  benutzerPasswortLink: (id: string) => post(`/api/benutzer/${id}/passwort-link`).then(json<PasswortEinladung>),
  pmAnmelden: (token: string) => post('/api/auth/pm', { token }).then(json<Benutzer>),
  pmFirmen: () => fetch('/api/pm/firmen').then(json<PmFirma[]>),
  projektExtern: (externeId: string, d: ProjektDaten) => post(`/api/projekte/extern/${encodeURIComponent(externeId)}`, d, 'PUT').then(json<Projekt>),

  schluessel: () => fetch('/api/schluessel').then(json<ApiSchluessel[]>),
  schluesselAnlegen: (name: string, rolle: Rolle) => post('/api/schluessel', { name, rolle }).then(json<ApiSchluessel>),
  schluesselLoeschen: (id: string) => fetch(`/api/schluessel/${id}`, { method: 'DELETE' }),
  webhookEreignisse: () => fetch('/api/webhooks/ereignisse').then(json<Record<string, string>>),
  webhooks: () => fetch('/api/webhooks').then(json<Webhook[]>),
  webhookAnlegen: (d: { url: string; ereignisse: string[]; beschreibung?: string }) => post('/api/webhooks', d).then(json<Webhook>),
  webhookAendern: (id: string, d: Partial<Pick<Webhook, 'url' | 'ereignisse' | 'aktiv' | 'beschreibung'>>) => post(`/api/webhooks/${id}`, d, 'PATCH').then(json<Webhook>),
  webhookLoeschen: (id: string) => fetch(`/api/webhooks/${id}`, { method: 'DELETE' }),
  webhookTesten: (id: string) => post(`/api/webhooks/${id}/test`).then(json<{ status: string; ok: boolean }>),

  benutzer: () => fetch('/api/benutzer').then(json<Benutzer[]>),
  mandanten: () => fetch('/api/mandanten').then(json<Mandant[]>),
  mandantAnlegen: (name: string) => post('/api/mandanten', { name }).then(json<Mandant>),
  mandantAendern: (id: string, name: string) => post(`/api/mandanten/${id}`, { name }, 'PATCH').then(json<Mandant>),
  mandantEntfernen: (id: string) => fetch(`/api/mandanten/${id}`, { method: 'DELETE' }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler ?? `Fehler ${r.status}`); }),
  benutzerAnlegen: (d: { email: string; name: string; rolle: Rolle; passwort?: string; mandantId?: string | null }) => post('/api/benutzer', d).then(json<Benutzer & { einladung?: PasswortEinladung }>),
  benutzerAendern: (id: string, d: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string; mandantId: string | null }>) =>
    post(`/api/benutzer/${id}`, d, 'PATCH').then(json<Benutzer>),
  mailTest: () => post('/api/mail/test', {}).then(json<{ gesendet: boolean; an: string }>),
  benutzerProjekte: (id: string, beschraenkt: boolean, rechte: Record<string, ProjektRolle>) =>
    post(`/api/benutzer/${id}/projekte`, { beschraenkt, rechte }, 'PUT').then(json<Benutzer>),

  /** Belegte Grundtext- und Positionsnummern der Standard-Leistungsbücher (für Z-Positionen gesperrt) */
  lbNummern: () => fetch('/api/leistungsbuecher/nummern').then(json<{ lbs: { id: string; lvCode?: string; vorhaben?: string }[]; nummern: string[] }>),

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
  fibu: () => fetch('/api/fibu').then(json<FibuStatus>),
  fibuEinstellung: (e: { rechnungsnummer?: string; maske?: string }) => post('/api/fibu/einstellung', e, 'PUT').then(json<FibuStatus>),
  fibuExport: (id: string, body: RechnungSummenOptionen & { nr: number; rechnungsnummer: string }) => post(`/api/lvs/${id}/fibu`, body).then(json<FibuStatus>),
  versionen: (id: string) => fetch(`/api/lvs/${id}/versionen`).then(json<LvVersion[]>),
  versionAufnehmen: (id: string, bezeichnung: string) => post(`/api/lvs/${id}/versionen`, { bezeichnung }).then(json<LvVersion>),
  versionWiederherstellen: (id: string, vid: string) => post(`/api/lvs/${id}/versionen/${vid}/wiederherstellen`).then(json<StoredLv & { gesichertAls: string }>),
  versionKopieren: (id: string, vid: string) => post(`/api/lvs/${id}/versionen/${vid}/kopieren`).then(json<StoredLv>),
  versionLoeschen: (id: string, vid: string) => post(`/api/lvs/${id}/versionen/${vid}`, undefined, 'DELETE').then((r) => { if (!r.ok) throw new ApiError(`Fehler ${r.status}`, r.status, {}); }),
  create: (data: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string; projektId?: string; stammId?: string; art?: 'ausschreibungs-lv' | 'angebots-lv' }) => post('/api/lvs', data).then(json<StoredLv>),
  importFile: (file: File, projekt?: string) =>
    fetch(`/api/lvs/import?antwort=kurz&dateiname=${encodeURIComponent(file.name)}${projekt ? `&projekt=${encodeURIComponent(projekt)}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
    }).then(json<StoredLv>),
  save: (lv: Leistungsverzeichnis, version: number) => post(`/api/lvs/${lv.id}`, { lv, version }, 'PUT').then(json<StoredLv>),
  remove: (id: string) => fetch(`/api/lvs/${id}`, { method: 'DELETE' }),
  uebernahme: (lvId: string, lbId: string, auswahl: LbAuswahl[], version: number, optionen?: UebernahmeOptionen) =>
    post(`/api/lvs/${lvId}/uebernahme`, { lbId, auswahl, version, optionen }).then(
      json<StoredLv & { ergebnis: { neuePositionen: string[]; bereitsVorhanden: string[]; neueGruppen?: string[] } }>,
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
  /** Vergleichspreise je Position; `einstellung` ersetzt die im LV gespeicherte */
  preise: (id: string, einstellung?: PreisspeicherEinstellung) => fetch(`/api/lvs/${id}/preise${einstellung ? `?einstellung=${encodeURIComponent(JSON.stringify(einstellung))}` : ''}`).then(json<Record<string, Preisstatistik>>),
  konto: (id: string) => fetch(`/api/projekte/${id}/konto`).then(json<{ konto: Projektkonto; auswertung: KontoAuswertung; partnerVorschlaege: Partner[] }>),
  adressbuch: () => fetch('/api/partner').then(json<(Partner & { projekt: string })[]>),
  /** Adressbuch inkl. der Firmen aus dem verbundenen Projektmanagement (falls vorhanden) */
  adressbuchMitPm: async () => {
    const mitPm = !!(await api.status().catch(() => null))?.pm;
    const [eigen, pm] = await Promise.all([api.adressbuch().catch(() => []), mitPm ? api.pmFirmen().catch(() => [] as PmFirma[]) : Promise.resolve([] as PmFirma[])]);
    const ausPm = pm.flatMap((f) => {
      const adr = pmAdresse(f.adresse);
      const basis = { rolle: '', firma: f.name, ...adr, telefon: f.telefon, email: f.email, projekt: 'Projektmanagement' };
      return [{ id: `pm-${f.id}`, ...basis }, ...f.kontakte.map((k, i) => ({ id: `pm-${f.id}-${i}`, ...basis, ansprechpartner: k.name, telefon: k.telefon || f.telefon, email: k.email || f.email, anmerkung: k.funktion }))];
    });
    return [...ausPm, ...eigen] as (Partner & { projekt: string })[];
  },
  projekt: (id: string) => fetch(`/api/projekte/${id}`).then(json<Projekt>),
  modulSpeichern: (id: string, modul: 'bautagebuch' | 'partner' | 'konto', daten: unknown) => post(`/api/projekte/${id}/modul/${modul}`, daten, 'PUT').then(json<Projekt>),
  kosten: (projektId: string) => fetch(`/api/projekte/${projektId}/kosten`).then(json<{ projekt: Projekt; plan: Kostenplan; verfolgung: Kostenverfolgung }>),
  kostenplanSpeichern: (projektId: string, plan: Kostenplan) => post(`/api/projekte/${projektId}/kostenplan`, plan, 'PUT').then(json<Projekt>),
  kBlaetterLesen: (datei: File) => fetch(`/api/kblaetter/lesen?dateiname=${encodeURIComponent(datei.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei }).then(json<KBlaetter>),
  kostenImport: (projektId: string, datei: File) => fetch(`/api/projekte/${projektId}/kosten/import?dateiname=${encodeURIComponent(datei.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei }).then(json<{ eintraege: KostenEintrag[]; uebersprungen: number }>),
  kostenVorlagen: () => fetch('/api/kosten/vorlagen').then(json<{ projektId: string; name: string; stufe?: string; bgf?: string; summen: Record<string, string>; anteile: Record<string, string> }[]>),
  /** Auftrags-LV erstellen; mit `lgs` nur über diese Leistungsgruppen (Teilvergabe) */
  auftrag: (id: string, bieterId?: string, lgs?: string[]) => post(`/api/lvs/${id}/auftrag`, { bieterId, lgs }).then(json<StoredLv>),
  vergabeeinheiten: (id: string) => fetch(`/api/lvs/${id}/vergabeeinheiten`).then(json<VergabeeinheitenStand>),
  vergabeeinheitAusschreiben: (id: string, einheitId: string) => post(`/api/lvs/${id}/vergabeeinheiten/${encodeURIComponent(einheitId)}/lv`).then(json<StoredLv>),
  exportUrl: (id: string, format: 'onlv' | 'onlb' | 'xlsx' | 'pdf' | 'docx' | 'x81' | 'x83' | 'x84' | 'x86' | 'preisspiegel-xlsx' | 'preisspiegel-pdf' | 'preisspiegel-lg-pdf' | 'rechnung-pdf' | 'vergabevermerk-pdf' | 'vergabevermerk-docx' | 'aufklaerung-pdf' | 'aufklaerung-docx' | 'kostensplit-pdf' | 'kostensplit-xlsx' | 'ausmass-pdf' | 'kalkulation-xlsx' | 'abc-xlsx' | 'oeffnungsprotokoll-pdf' | 'oeffnungsprotokoll-docx' | 'aufmassblaetter-pdf' | 'summenblatt-pdf' | 'summenblatt-xlsx' | 'mengenvergleich-xlsx' | 'ebinterface' | 'leistungsmeldung-xlsx' | 'vergleich-xlsx' | 'vergleich-pdf' | 'uebersetzung-xlsx' | 'tops-xlsx' | 'nachtraege-pdf' | 'teil-onlv' | 'onre' | 'nu-preisspiegel-xlsx' | 'stundenvorgabe-xlsx' | 'vorgabe-lv-pdf' | 'vorgabescheine-pdf' | 'controlling-xlsx' | 'deckungsbeitrag-xlsx' | 'liste-pdf' | 'tarifrechnung-pdf' | 'tarifstatistik-xlsx' | 'planung-xlsx' | 'abweichung-pdf' | 'varianten-pdf' | 'idente-pdf', query = '') => `/api/lvs/${id}/export/${format}${query}`,
};

/** „Straße 1, 4020 Linz“ → Teile */
export function pmAdresse(a?: string): { strasse?: string; plz?: string; ort?: string } {
  if (!a?.trim()) return {};
  const teile = a.split(/,|\n/).map((t) => t.trim()).filter(Boolean);
  const letzte = teile[teile.length - 1] ?? '';
  const m = /^(?:[A-Z]{1,2}-)?(\d{4,5})\s+(.+)$/.exec(letzte);
  if (m) return { strasse: teile.slice(0, -1).join(', ') || undefined, plz: m[1], ort: m[2] };
  return { strasse: teile.join(', ') };
}
