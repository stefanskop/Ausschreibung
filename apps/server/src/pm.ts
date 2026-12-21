/**
 * Anbindung an das Projektmanagement (Protokollwesen / Kostenverfolgung):
 *
 *  - Anmeldung: Die eingebettete Oberfläche bekommt vom Projektmanagement dessen
 *    Anmelde-Token (postMessage). Der Server prüft es dort über /api/me und legt
 *    eine eigene Sitzung an – kein zweites Passwort nötig.
 *  - Firmen: Das Adressbuch des Projektmanagements (/api/companies) steht bei
 *    Bietern und Projektpartnern zur Auswahl.
 *
 * Das Token des Projektmanagements wird nur im Arbeitsspeicher gehalten
 * (je Sitzung), nie gespeichert.
 */
import type { Rolle } from './auth.js';

export interface PmBenutzer { email: string; name: string; rolle: Rolle }

export interface PmFirma {
  id: string;
  name: string;
  adresse?: string;
  uid?: string;
  telefon?: string;
  email?: string;
  kontakte: { name: string; funktion?: string; telefon?: string; email?: string }[];
}

export class PmVerbindung {
  private tokens = new Map<string, { token: string; bis: number }>();

  /** @param url Adresse des Projektmanagements vom Server aus (z.B. http://protokollwesen:8080) */
  /** Adressen, unter denen das Projektmanagement im Browser läuft (für Einbetten und Nachrichten) */
  readonly origins: string[];
  constructor(readonly url: string, origin: string | string[], private abruf: typeof fetch = fetch) {
    // Adressen ohne „http://“ ergänzen; unlesbare Einträge überspringen statt den Start abzubrechen
    this.origins = (Array.isArray(origin) ? origin : origin.split(/[\s,]+/)).filter(Boolean).flatMap((o) => {
      try { return [new URL(/^https?:\/\//i.test(o) ? o : `http://${o}`).origin]; } catch { return []; }
    });
    if (!this.origins.length) this.origins = [new URL(url).origin];
  }
  get origin(): string { return this.origins[0]!; }

  private async get<T>(pfad: string, token: string): Promise<{ status: number; daten?: T }> {
    const res = await this.abruf(new URL(pfad, this.url), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return { status: res.status };
    return { status: res.status, daten: (await res.json()) as T };
  }

  /** Prüft ein Token des Projektmanagements; liefert den Benutzer oder einen Grund */
  async pruefen(token: string): Promise<PmBenutzer | { fehler: string }> {
    let r: Awaited<ReturnType<PmVerbindung['get']>>;
    try {
      r = await this.get<{ user?: { email: string; name: string; role: string; active: boolean }; security?: { mustSetup?: boolean } }>('/api/me', token);
    } catch (e) {
      return { fehler: `Projektmanagement nicht erreichbar (${(e as Error).message})` };
    }
    const d = r.daten as { user?: { email: string; name: string; role: string; active: boolean }; security?: { mustSetup?: boolean } } | undefined;
    if (r.status === 401 || !d?.user) return { fehler: 'Die Anmeldung im Projektmanagement ist abgelaufen.' };
    if (d.security?.mustSetup) return { fehler: 'Bitte zuerst im Projektmanagement die Zwei-Faktor-Anmeldung einrichten.' };
    if (!d.user.active) return { fehler: 'Das Konto ist im Projektmanagement deaktiviert.' };
    return { email: d.user.email, name: d.user.name, rolle: d.user.role === 'admin' ? 'admin' : 'bearbeiter' };
  }

  merken(sitzung: string, token: string) {
    this.tokens.set(sitzung, { token, bis: Date.now() + 12 * 3600_000 });
  }

  vergessen(sitzung: string) { this.tokens.delete(sitzung); }

  /** Firmen mit Kontakten aus dem Projektmanagement (mit dem Token der Sitzung) */
  async firmen(sitzung: string): Promise<PmFirma[] | undefined> {
    const t = this.tokens.get(sitzung);
    if (!t || t.bis < Date.now()) return undefined;
    const r = await this.get<{ items: { id: string; name: string; address?: string; uid?: string; phone?: string; email?: string; contacts?: { name: string; function?: string; phone?: string; email?: string }[] }[] }>('/api/companies', t.token).catch(() => undefined);
    if (!r?.daten) return undefined;
    return r.daten.items.map((c) => ({
      id: c.id, name: c.name, adresse: c.address || undefined, uid: c.uid || undefined, telefon: c.phone || undefined, email: c.email || undefined,
      kontakte: (c.contacts ?? []).map((k) => ({ name: k.name, funktion: k.function || undefined, telefon: k.phone || undefined, email: k.email || undefined })),
    }));
  }
}
