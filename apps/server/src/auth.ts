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
}

export interface Mandant {
  id: string;
  name: string;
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

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const SESSION_TAGE = 14;

export class BenutzerService {
  constructor(private db: Db) {}

  async anzahl(): Promise<number> {
    const [r] = await this.db.query<{ n: number | string }>(`SELECT count(*) AS n FROM benutzer`);
    return Number(r?.n ?? 0);
  }

  async liste(): Promise<Benutzer[]> {
    return this.db.query<Benutzer>(`SELECT id, email, name, rolle, aktiv, mandant_id AS "mandantId" FROM benutzer ORDER BY name`);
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
    const [b] = await this.db.query<Benutzer>(`SELECT id, email, name, rolle, aktiv, mandant_id AS "mandantId" FROM benutzer WHERE id = $1`, [id]);
    return b;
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
      `SELECT id, email, name, rolle, aktiv, mandant_id AS "mandantId", passwort_hash FROM benutzer WHERE email = $1`,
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
    return { token, benutzer };
  }

  async ausSitzung(token: string | undefined): Promise<Benutzer | undefined> {
    if (!token) return undefined;
    const [b] = await this.db.query<Benutzer>(
      `SELECT b.id, b.email, b.name, b.rolle, b.aktiv, b.mandant_id AS "mandantId" FROM sitzungen s JOIN benutzer b ON b.id = s.benutzer_id
        WHERE s.token_hash = $1 AND s.ablauf > now() AND b.aktiv`,
      [sha256(token)],
    );
    return b;
  }

  async abmelden(token: string | undefined): Promise<void> {
    if (token) await this.db.query(`DELETE FROM sitzungen WHERE token_hash = $1`, [sha256(token)]);
  }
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
