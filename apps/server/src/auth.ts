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
    return this.db.query<Benutzer>(`SELECT id, email, name, rolle, aktiv FROM benutzer ORDER BY name`);
  }

  async anlegen(d: { email: string; name: string; rolle: Rolle; passwort: string }): Promise<Benutzer> {
    validiere(d);
    const id = newId('u');
    const email = d.email.trim().toLowerCase();
    try {
      await this.db.query(`INSERT INTO benutzer (id, email, name, rolle, passwort_hash) VALUES ($1, $2, $3, $4, $5)`, [
        id, email, d.name.trim(), d.rolle, await hashPasswort(d.passwort),
      ]);
    } catch (e) {
      if (/unique|duplicate/i.test((e as Error).message)) throw new EingabeFehler('Diese E-Mail-Adresse ist bereits vergeben.');
      throw e;
    }
    return { id, email, name: d.name.trim(), rolle: d.rolle, aktiv: true };
  }

  async aendern(id: string, d: Partial<{ name: string; rolle: Rolle; aktiv: boolean; passwort: string }>): Promise<Benutzer | undefined> {
    if (d.rolle && !ROLLEN.includes(d.rolle)) throw new EingabeFehler('Unbekannte Rolle');
    if (d.passwort !== undefined && d.passwort.length < 8) throw new EingabeFehler('Passwort muss mindestens 8 Zeichen haben.');
    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (d.name !== undefined) set('name', d.name.trim());
    if (d.rolle !== undefined) set('rolle', d.rolle);
    if (d.aktiv !== undefined) set('aktiv', d.aktiv);
    if (d.passwort !== undefined) set('passwort_hash', await hashPasswort(d.passwort));
    if (sets.length) {
      params.push(id);
      await this.db.query(`UPDATE benutzer SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
    }
    if (d.aktiv === false || d.passwort !== undefined) await this.db.query(`DELETE FROM sitzungen WHERE benutzer_id = $1`, [id]);
    const [b] = await this.db.query<Benutzer>(`SELECT id, email, name, rolle, aktiv FROM benutzer WHERE id = $1`, [id]);
    return b;
  }

  /** Prüft Zugangsdaten und legt eine Sitzung an. Gibt das Cookie-Token zurück. */
  async anmelden(email: string, passwort: string): Promise<{ token: string; benutzer: Benutzer } | undefined> {
    const [row] = await this.db.query<Benutzer & { passwort_hash: string }>(
      `SELECT id, email, name, rolle, aktiv, passwort_hash FROM benutzer WHERE email = $1`,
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
      `SELECT b.id, b.email, b.name, b.rolle, b.aktiv FROM sitzungen s JOIN benutzer b ON b.id = s.benutzer_id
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
