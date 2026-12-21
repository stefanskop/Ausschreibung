/**
 * Benutzer, Anmeldung und Rollen.
 *
 * - Passwörter: scrypt mit Salt (Node-Bordmittel, keine Zusatzbibliothek)
 * - Sitzungen: zufälliges Token im HttpOnly-Cookie, in der DB nur als SHA-256-Hash
 * - Rollen: leser (lesen, exportieren) < bearbeiter (LVs ändern) < admin (Benutzerverwaltung)
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { newId } from '@ausschreibung/core';
import type { Db } from './db.js';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type Rolle = 'admin' | 'bearbeiter' | 'leser';
export const ROLLEN: Rolle[] = ['leser', 'bearbeiter', 'admin'];

export interface Benutzer {
  id: string;
  email: string;
  name: string;
  rolle: Rolle;
  aktiv: boolean;
  /** Mandant; null = Systembenutzer (sieht alle Mandanten) */
  mandantId: string | null;
  /** Nur freigegebene Projekte sichtbar (Administratoren sehen immer alle) */
  projekteBeschraenkt?: boolean;
  /** Freigegebene Projekte mit Rolle je Projekt (nur bei projekteBeschraenkt) */
  projektRechte?: Record<string, ProjektRolle>;
}

/** Rolle in einem freigegebenen Projekt; höchstens die eigene Rolle des Benutzers */
export type ProjektRolle = 'leser' | 'bearbeiter';
export const PROJEKT_ROLLEN: ProjektRolle[] = ['leser', 'bearbeiter'];

/**
 * Wirksame Rolle in einem Projekt. Ohne Beschränkung (und für Administratoren)
 * gilt die eigene Rolle für alle Projekte; sonst nur für freigegebene Projekte,
 * begrenzt auf die eigene Rolle. undefined = Projekt nicht sichtbar.
 */
export function rolleImProjekt(b: Benutzer | undefined, projektId: string | undefined): Rolle | undefined {
  if (!b || !b.aktiv) return undefined;
  if (!b.projekteBeschraenkt || b.rolle === 'admin') return b.rolle;
  const r = projektId ? b.projektRechte?.[projektId] : undefined;
  if (!r) return undefined;
  return ROLLEN[Math.min(ROLLEN.indexOf(r), ROLLEN.indexOf(b.rolle))];
}

export interface Mandant {
  id: string;
  name: string;
}

export type PasswortZweck = 'einladung' | 'zuruecksetzen';

export function pruefeNeuesPasswort(pw: unknown): void {
  if (typeof pw !== 'string' || pw.length < 8) throw new EingabeFehler('Das Passwort muss mindestens 8 Zeichen haben.');
}

export function darf(b: Benutzer | undefined, mindestens: Rolle): boolean {
  return !!b && b.aktiv && ROLLEN.indexOf(b.rolle) >= ROLLEN.indexOf(mindestens);
}

export async function hashPasswort(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function pruefePasswort(pw: string, stored: string): Promise<boolean> {
  const [algo, salt, key] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(pw, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

const SPALTEN = `id, email, name, rolle, aktiv, mandant_id AS "mandantId", projekte_beschraenkt AS "projekteBeschraenkt"`;
const SPALTEN_B = `b.id, b.email, b.name, b.rolle, b.aktiv, b.mandant_id AS "mandantId", b.projekte_beschraenkt AS "projekteBeschraenkt"`;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const SESSION_TAGE = 14;

export class BenutzerService {
  constructor(private db: Db) {}

  async anzahl(): Promise<number> {
    const [r] = await this.db.query<{ n: number | string }>(`SELECT count(*) AS n FROM benutzer`);
    return Number(r?.n ?? 0);
  }

  async liste(): Promise<Benutzer[]> {
    const liste = await this.db.query<Benutzer>(`SELECT ${SPALTEN} FROM benutzer ORDER BY name`);
    const rechte = await this.db.query<{ benutzer_id: string; projekt_id: string; rolle: ProjektRolle }>(`SELECT benutzer_id, projekt_id, rolle FROM projekt_rechte`);
    for (const b of liste) {
      if (!b.projekteBeschraenkt) continue;
      b.projektRechte = Object.fromEntries(rechte.filter((r) => r.benutzer_id === b.id).map((r) => [r.projekt_id, r.rolle]));
    }
    return liste;
  }

  /** Lädt die Projektfreigaben, wenn der Benutzer auf freigegebene Projekte beschränkt ist */
  private async mitRechten<T extends Benutzer | undefined>(b: T): Promise<T> {
    if (b?.projekteBeschraenkt) b.projektRechte = await this.projektRechte(b.id);
    return b;
  }

  async projektRechte(benutzerId: string): Promise<Record<string, ProjektRolle>> {
    const rows = await this.db.query<{ projekt_id: string; rolle: ProjektRolle }>(`SELECT projekt_id, rolle FROM projekt_rechte WHERE benutzer_id = $1`, [benutzerId]);
    return Object.fromEntries(rows.map((r) => [r.projekt_id, r.rolle]));
  }

  /** Beschränkung und Projektfreigaben eines Benutzers vollständig setzen */
  async projektRechteSetzen(benutzerId: string, beschraenkt: boolean, rechte: Record<string, ProjektRolle>): Promise<Benutzer | undefined> {
    for (const r of Object.values(rechte)) if (!PROJEKT_ROLLEN.includes(r)) throw new EingabeFehler('Unbekannte Rolle im Projekt');
    await this.db.tx(async (t) => {
      await t.query(`UPDATE benutzer SET projekte_beschraenkt = $1 WHERE id = $2`, [beschraenkt, benutzerId]);
      await t.query(`DELETE FROM projekt_rechte WHERE benutzer_id = $1`, [benutzerId]);
      for (const [projektId, rolle] of Object.entries(rechte)) {
        await t.query(`INSERT INTO projekt_rechte (benutzer_id, projekt_id, rolle) VALUES ($1, $2, $3)`, [benutzerId, projektId, rolle]);
      }
    });
    return this.get(benutzerId);
  }

  /** Einzelne Freigabe ergänzen (z. B. für selbst angelegte Projekte) */
  async projektRechtGeben(benutzerId: string, projektId: string, rolle: ProjektRolle): Promise<void> {
    await this.db.query(`INSERT INTO projekt_rechte (benutzer_id, projekt_id, rolle) VALUES ($1, $2, $3) ON CONFLICT (benutzer_id, projekt_id) DO UPDATE SET rolle = $3`, [benutzerId, projektId, rolle]);
  }

  /** Freigaben eines gelöschten Projekts entfernen */
  async projektEntfernt(projektId: string): Promise<void> {
    await this.db.query(`DELETE FROM projekt_rechte WHERE projekt_id = $1`, [projektId]);
  }

  async anlegen(d: { email: string; name: string; rolle: Rolle; passwort: string; mandantId?: string | null }): Promise<Benutzer> {
    validiere(d);
    const id = newId('u');
    const email = d.email.trim().toLowerCase();
    const mandantId = d.mandantId || null;
    if (mandantId && !(await this.mandant(mandantId))) throw new EingabeFehler('Unbekannter Mandant');
    try {
      await this.db.query(`INSERT INTO benutzer (id, email, name, rolle, passwort_hash, mandant_id) VALUES ($1, $2, $3, $4, $5, $6)`, [
        id, email, d.name.trim(), d.rolle, await hashPasswort(d.passwort), mandantId,
      ]);
    } catch (e) {
      if (/unique|duplicate/i.test((e as Error).message)) throw new EingabeFehler('Diese E-Mail-Adresse ist bereits vergeben.');
      throw e;
    }
    return { id, email, name: d.name.trim(), rolle: d.rolle, aktiv: true, mandantId };
  }

  async aendern(id: string, d: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string; mandantId: string | null }>): Promise<Benutzer | undefined> {
    if (d.rolle && !ROLLEN.includes(d.rolle)) throw new EingabeFehler('Unbekannte Rolle');
    if (d.mandantId && !(await this.mandant(d.mandantId))) throw new EingabeFehler('Unbekannter Mandant');
    if (d.passwort !== undefined && d.passwort.length < 8) throw new EingabeFehler('Passwort muss mindestens 8 Zeichen haben.');
    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (d.name !== undefined) set('name', d.name.trim());
    if (d.rolle !== undefined) set('rolle', d.rolle);
    if (d.aktiv !== undefined) set('aktiv', d.aktiv);
    if (d.passwort !== undefined) set('passwort_hash', await hashPasswort(d.passwort));
    if (d.mandantId !== undefined) set('mandant_id', d.mandantId || null);
    if (sets.length) {
      params.push(id);
      await this.db.query(`UPDATE benutzer SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
    }
    if (d.aktiv === false || d.passwort !== undefined || d.mandantId !== undefined) await this.db.query(`DELETE FROM sitzungen WHERE benutzer_id = $1`, [id]);
    return this.get(id);
  }

  async get(id: string): Promise<Benutzer | undefined> {
    const [b] = await this.db.query<Benutzer>(`SELECT ${SPALTEN} FROM benutzer WHERE id = $1`, [id]);
    return this.mitRechten(b);
  }

  // --- Mandanten -----------------------------------------------------------
  async mandanten(): Promise<Mandant[]> {
    return this.db.query<Mandant>(`SELECT id, name FROM mandanten ORDER BY name`);
  }

  async mandant(id: string): Promise<Mandant | undefined> {
    const [m] = await this.db.query<Mandant>(`SELECT id, name FROM mandanten WHERE id = $1`, [id]);
    return m;
  }

  async mandantSpeichern(m: { id?: string; name: string }): Promise<Mandant> {
    const name = String(m.name ?? '').trim();
    if (!name) throw new EingabeFehler('Bitte einen Namen für den Mandanten angeben.');
    const id = m.id ?? newId('m');
    try {
      await this.db.query(`INSERT INTO mandanten (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = $2`, [id, name]);
    } catch (e) {
      if (/unique|duplicate/i.test((e as Error).message)) throw new EingabeFehler('Diesen Mandanten gibt es bereits.');
      throw e;
    }
    return { id, name };
  }

  /** Löscht einen Mandanten, sofern ihm keine Benutzer, Projekte oder LVs mehr zugeordnet sind. */
  async mandantLoeschen(id: string): Promise<boolean> {
    const [r] = await this.db.query<{ n: number | string }>(
      `SELECT (SELECT count(*) FROM benutzer WHERE mandant_id = $1) + (SELECT count(*) FROM projekte WHERE mandant_id = $1) + (SELECT count(*) FROM lvs WHERE mandant_id = $1) AS n`,
      [id],
    );
    if (Number(r?.n ?? 0) > 0) throw new EingabeFehler('Dem Mandanten sind noch Benutzer, Projekte oder LVs zugeordnet.');
    return (await this.db.query(`DELETE FROM mandanten WHERE id = $1 RETURNING id`, [id])).length > 0;
  }

  /** Prüft Zugangsdaten und legt eine Sitzung an. Gibt das Cookie-Token zurück. */
  async anmelden(email: string, passwort: string): Promise<{ token: string; benutzer: Benutzer } | undefined> {
    const [row] = await this.db.query<Benutzer & { passwort_hash: string }>(
      `SELECT ${SPALTEN}, passwort_hash FROM benutzer WHERE email = $1`,
      [String(email ?? '').trim().toLowerCase()],
    );
    // Auch bei unbekannter E-Mail rechnen, damit die Antwortzeit nichts verrät
    const ok = await pruefePasswort(String(passwort ?? ''), row?.passwort_hash ?? 'scrypt$AAAA$AAAA');
    if (!row || !ok || !row.aktiv) return undefined;
    const token = randomBytes(32).toString('base64url');
    await this.db.query(`DELETE FROM sitzungen WHERE ablauf < now()`);
    await this.db.query(`INSERT INTO sitzungen (token_hash, benutzer_id, ablauf) VALUES ($1, $2, now() + interval '${SESSION_TAGE} days')`, [
      sha256(token), row.id,
    ]);
    const { passwort_hash: _, ...benutzer } = row;
    return { token, benutzer: await this.mitRechten(benutzer) };
  }

  // --- Passwort selbst festlegen, ändern und zurücksetzen ------------------

  /** Eigenes Passwort ändern: das bisherige muss stimmen; andere Sitzungen werden beendet */
  async passwortAendern(id: string, alt: string, neu: string, behalteToken?: string): Promise<void> {
    const [row] = await this.db.query<{ passwort_hash: string }>(`SELECT passwort_hash FROM benutzer WHERE id = $1`, [id]);
    if (!row || !(await pruefePasswort(String(alt ?? ''), row.passwort_hash))) throw new EingabeFehler('Das bisherige Passwort ist falsch.');
    pruefeNeuesPasswort(neu);
    await this.db.query(`UPDATE benutzer SET passwort_hash = $1 WHERE id = $2`, [await hashPasswort(neu), id]);
    await this.db.query(`DELETE FROM sitzungen WHERE benutzer_id = $1 AND token_hash <> $2`, [id, behalteToken ? sha256(behalteToken) : '']);
    await this.db.query(`DELETE FROM passwort_links WHERE benutzer_id = $1`, [id]);
  }

  /** Einmal-Link anlegen (Einladung: 7 Tage, Zurücksetzen: 2 Stunden); ältere Links des Benutzers verfallen */
  async passwortLinkAnlegen(benutzerId: string, zweck: PasswortZweck): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const stunden = zweck === 'einladung' ? 7 * 24 : 2;
    await this.db.query(`DELETE FROM passwort_links WHERE benutzer_id = $1 OR ablauf < now()`, [benutzerId]);
    await this.db.query(`INSERT INTO passwort_links (token_hash, benutzer_id, zweck, ablauf) VALUES ($1, $2, $3, now() + interval '${stunden} hours')`, [sha256(token), benutzerId, zweck]);
    return token;
  }

  /** Zum Link gehörender, aktiver Benutzer (oder undefined, wenn ungültig oder abgelaufen) */
  async passwortLink(token: string): Promise<{ benutzer: Benutzer; zweck: PasswortZweck } | undefined> {
    if (!token) return undefined;
    const [r] = await this.db.query<Benutzer & { zweck: PasswortZweck }>(
      `SELECT ${SPALTEN_B}, l.zweck FROM passwort_links l JOIN benutzer b ON b.id = l.benutzer_id
        WHERE l.token_hash = $1 AND l.ablauf > now() AND b.aktiv`,
      [sha256(String(token))],
    );
    if (!r) return undefined;
    const { zweck, ...benutzer } = r;
    return { benutzer, zweck };
  }

  /** Passwort über den Link setzen, alle Sitzungen beenden und neu anmelden */
  async passwortUeberLink(token: string, neu: string): Promise<{ token: string; benutzer: Benutzer }> {
    const l = await this.passwortLink(token);
    if (!l) throw new EingabeFehler('Der Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen an.');
    pruefeNeuesPasswort(neu);
    await this.db.query(`UPDATE benutzer SET passwort_hash = $1 WHERE id = $2`, [await hashPasswort(neu), l.benutzer.id]);
    await this.db.query(`DELETE FROM passwort_links WHERE benutzer_id = $1`, [l.benutzer.id]);
    await this.db.query(`DELETE FROM sitzungen WHERE benutzer_id = $1`, [l.benutzer.id]);
    const s = await this.anmelden(l.benutzer.email, neu);
    return s!;
  }

  async perEmail(email: string): Promise<Benutzer | undefined> {
    const [b] = await this.db.query<Benutzer>(`SELECT ${SPALTEN} FROM benutzer WHERE email = $1`, [String(email ?? '').trim().toLowerCase()]);
    return b;
  }

  async ausSitzung(token: string | undefined): Promise<Benutzer | undefined> {
    if (!token) return undefined;
    const [b] = await this.db.query<Benutzer>(
      `SELECT ${SPALTEN_B} FROM sitzungen s JOIN benutzer b ON b.id = s.benutzer_id
        WHERE s.token_hash = $1 AND s.ablauf > now() AND b.aktiv`,
      [sha256(token)],
    );
    return this.mitRechten(b);
  }

  async abmelden(token: string | undefined): Promise<void> {
    if (token) await this.db.query(`DELETE FROM sitzungen WHERE token_hash = $1`, [sha256(token)]);
  }

  /**
   * Anmeldung über ein verbundenes Programm: legt den Benutzer an (falls neu)
   * oder gleicht den Namen ab und erzeugt eine Sitzung. Deaktivierte Benutzer
   * bleiben gesperrt.
   */
  async externAnmelden(d: { email: string; name: string; rolle: Rolle }): Promise<{ token: string; benutzer: Benutzer } | undefined> {
    const email = d.email.trim().toLowerCase();
    let [b] = await this.db.query<Benutzer>(`SELECT ${SPALTEN} FROM benutzer WHERE email = $1`, [email]);
    if (!b) {
      b = await this.anlegen({ email, name: d.name || email, rolle: d.rolle, passwort: randomBytes(24).toString('base64url') });
    } else {
      if (!b.aktiv) return undefined;
      // Administrator im verbundenen Programm → auch hier Administrator; sonst bleibt die hiesige Rolle
      const rolle = d.rolle === 'admin' ? 'admin' : b.rolle;
      if (rolle !== b.rolle || (d.name && d.name !== b.name)) b = (await this.aendern(b.id, { rolle, name: d.name || b.name }))!;
    }
    const token = randomBytes(32).toString('base64url');
    await this.db.query(`INSERT INTO sitzungen (token_hash, benutzer_id, ablauf) VALUES ($1, $2, now() + interval '${SESSION_TAGE} days')`, [sha256(token), b.id]);
    return { token, benutzer: b };
  }

  // --- API-Schlüssel für andere Programme ----------------------------------

  /** Legt einen Schlüssel an; das Klartext-Token wird nur hier einmal zurückgegeben. */
  async schluesselAnlegen(benutzer: Benutzer, name: string, rolle: Rolle): Promise<ApiSchluessel & { token: string }> {
    if (!name?.trim()) throw new EingabeFehler('Bitte einen Namen für den Schlüssel angeben.');
    if (!ROLLEN.includes(rolle)) throw new EingabeFehler('Unbekannte Rolle');
    // Ein Schlüssel darf nie mehr als sein Benutzer
    if (ROLLEN.indexOf(rolle) > ROLLEN.indexOf(benutzer.rolle)) throw new EingabeFehler('Der Schlüssel kann höchstens Ihre eigene Rolle haben.');
    const token = `${API_PRAEFIX}${randomBytes(32).toString('base64url')}`;
    const s: ApiSchluessel = { id: newId('key'), name: name.trim(), praefix: token.slice(0, 12), benutzerId: benutzer.id, benutzerName: benutzer.name, rolle, erstelltAm: new Date().toISOString() };
    await this.db.query(`INSERT INTO api_schluessel (id, name, token_hash, praefix, benutzer_id, rolle) VALUES ($1, $2, $3, $4, $5, $6)`,
      [s.id, s.name, sha256(token), s.praefix, s.benutzerId, s.rolle]);
    return { ...s, token };
  }

  /** Schlüssel eines Benutzers, oder alle (für Administratoren ohne Benutzerangabe) */
  async schluesselListe(benutzerId?: string): Promise<ApiSchluessel[]> {
    const rows = await this.db.query<ApiSchluessel & { erstelltAm: Date | string; zuletztGenutzt: Date | string | null }>(
      `SELECT k.id, k.name, k.praefix, k.benutzer_id AS "benutzerId", b.name AS "benutzerName", k.rolle, k.erstellt_am AS "erstelltAm", k.zuletzt_genutzt AS "zuletztGenutzt"
         FROM api_schluessel k JOIN benutzer b ON b.id = k.benutzer_id ${benutzerId ? 'WHERE k.benutzer_id = $1' : ''} ORDER BY k.erstellt_am DESC`,
      benutzerId ? [benutzerId] : [],
    );
    const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());
    return rows.map((r) => ({ ...r, erstelltAm: iso(r.erstelltAm), zuletztGenutzt: r.zuletztGenutzt ? iso(r.zuletztGenutzt) : undefined }));
  }

  async schluesselLoeschen(id: string, benutzerId?: string): Promise<boolean> {
    const r = await this.db.query(`DELETE FROM api_schluessel WHERE id = $1 ${benutzerId ? 'AND benutzer_id = $2' : ''} RETURNING id`, benutzerId ? [id, benutzerId] : [id]);
    return r.length > 0;
  }

  /** Benutzer zu einem API-Schlüssel; die Rolle ist auf die des Schlüssels begrenzt */
  async ausSchluessel(token: string | undefined): Promise<Benutzer | undefined> {
    if (!token?.startsWith(API_PRAEFIX)) return undefined;
    const [b] = await this.db.query<Benutzer & { schluesselRolle: Rolle; schluesselId: string }>(
      `SELECT ${SPALTEN_B}, k.rolle AS "schluesselRolle", k.id AS "schluesselId"
         FROM api_schluessel k JOIN benutzer b ON b.id = k.benutzer_id WHERE k.token_hash = $1 AND b.aktiv`,
      [sha256(token)],
    );
    if (!b) return undefined;
    await this.db.query(`UPDATE api_schluessel SET zuletzt_genutzt = now() WHERE id = $1`, [b.schluesselId]);
    const { schluesselRolle, schluesselId: _, ...benutzer } = b;
    const rolle = ROLLEN[Math.min(ROLLEN.indexOf(b.rolle), ROLLEN.indexOf(schluesselRolle))]!;
    return this.mitRechten({ ...benutzer, rolle });
  }
}

export const API_PRAEFIX = 'asp_';

export interface ApiSchluessel {
  id: string;
  name: string;
  /** Anfang des Tokens zum Wiedererkennen */
  praefix: string;
  benutzerId: string;
  benutzerName?: string;
  rolle: Rolle;
  erstelltAm: string;
  zuletztGenutzt?: string;
}

export class EingabeFehler extends Error {}

function validiere(d: { email: string; name: string; rolle: Rolle; passwort: string }) {
  if (!d.email || !/^[^@\s]+@[^@\s]+$/.test(d.email.trim())) throw new EingabeFehler('Bitte eine gültige E-Mail-Adresse angeben.');
  if (!d.name?.trim()) throw new EingabeFehler('Bitte einen Namen angeben.');
  if (!ROLLEN.includes(d.rolle)) throw new EingabeFehler('Unbekannte Rolle');
  if (!d.passwort || d.passwort.length < 8) throw new EingabeFehler('Passwort muss mindestens 8 Zeichen haben.');
}

export const SESSION_COOKIE = 'ausschreibung_sid';
export const SESSION_MAX_AGE = SESSION_TAGE * 24 * 3600;
