/**
 * Webhooks: andere Programme (z.B. ein Projektmanagement) werden bei Änderungen
 * per HTTP-POST benachrichtigt. Jede Nachricht ist mit HMAC-SHA256 signiert
 * (Kopfzeile X-Ausschreibung-Signatur: sha256=<hex>), damit der Empfänger die
 * Herkunft prüfen kann.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { newId } from '@ausschreibung/core';
import type { Db } from './db.js';

export const EREIGNISSE = {
  'projekt.angelegt': 'Projekt angelegt',
  'projekt.geaendert': 'Projektdaten oder Projektmodul geändert',
  'projekt.geloescht': 'Projekt gelöscht',
  'lv.angelegt': 'LV angelegt oder eingelesen',
  'lv.geaendert': 'LV gespeichert',
  'lv.geloescht': 'LV gelöscht',
  'auftrag.erteilt': 'Auftrags-LV aus der Vergabe erstellt',
  'bim.eingelesen': 'BIM-Modell eingelesen',
} as const;
export type Ereignis = keyof typeof EREIGNISSE;

export interface Webhook {
  id: string;
  url: string;
  /** Ereignisse, oder ['*'] für alle */
  ereignisse: string[];
  /** Geheimnis für die Signatur */
  geheimnis: string;
  aktiv: boolean;
  beschreibung?: string;
  /** Nur Ereignisse dieses Mandanten; ohne = alle */
  mandantId?: string;
  erstelltAm: string;
  letzterVersand?: string;
  letzterStatus?: string;
}

export interface WebhookRepository {
  liste(): Promise<Webhook[]>;
  speichern(w: Webhook): Promise<void>;
  loeschen(id: string): Promise<boolean>;
  status(id: string, status: string): Promise<void>;
}

export class FileWebhookRepository implements WebhookRepository {
  constructor(private datei: string) {}
  private async lesen(): Promise<Webhook[]> {
    try { return JSON.parse(await readFile(this.datei, 'utf8')) as Webhook[]; } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }
  private async schreiben(l: Webhook[]) {
    await mkdir(dirname(this.datei), { recursive: true });
    await writeFile(this.datei, JSON.stringify(l, null, 2));
  }
  liste() { return this.lesen(); }
  async speichern(w: Webhook) {
    const l = await this.lesen();
    const i = l.findIndex((x) => x.id === w.id);
    if (i >= 0) l[i] = w; else l.push(w);
    await this.schreiben(l);
  }
  async loeschen(id: string) {
    const l = await this.lesen();
    const n = l.filter((x) => x.id !== id);
    await this.schreiben(n);
    return n.length < l.length;
  }
  async status(id: string, status: string) {
    const l = await this.lesen();
    const w = l.find((x) => x.id === id);
    if (!w) return;
    w.letzterStatus = status;
    w.letzterVersand = new Date().toISOString();
    await this.schreiben(l);
  }
}

interface Row {
  id: string; url: string; ereignisse: string[] | string; geheimnis: string; aktiv: boolean; beschreibung: string | null;
  mandant_id: string | null; erstellt_am: Date | string; letzter_versand: Date | string | null; letzter_status: string | null;
}
const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

export class PgWebhookRepository implements WebhookRepository {
  constructor(private db: Db) {}
  async liste() {
    return (await this.db.query<Row>(`SELECT * FROM webhooks ORDER BY erstellt_am`)).map((r) => ({
      id: r.id, url: r.url, ereignisse: typeof r.ereignisse === 'string' ? JSON.parse(r.ereignisse) : r.ereignisse, geheimnis: r.geheimnis,
      aktiv: r.aktiv, beschreibung: r.beschreibung ?? undefined, mandantId: r.mandant_id ?? undefined, erstelltAm: iso(r.erstellt_am),
      letzterVersand: r.letzter_versand ? iso(r.letzter_versand) : undefined, letzterStatus: r.letzter_status ?? undefined,
    }));
  }
  async speichern(w: Webhook) {
    await this.db.query(
      `INSERT INTO webhooks (id, url, ereignisse, geheimnis, aktiv, beschreibung, mandant_id) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET url = $2, ereignisse = $3::jsonb, geheimnis = $4, aktiv = $5, beschreibung = $6, mandant_id = $7`,
      [w.id, w.url, JSON.stringify(w.ereignisse), w.geheimnis, w.aktiv, w.beschreibung ?? null, w.mandantId ?? null]);
  }
  async loeschen(id: string) {
    return (await this.db.query(`DELETE FROM webhooks WHERE id = $1 RETURNING id`, [id])).length > 0;
  }
  async status(id: string, status: string) {
    await this.db.query(`UPDATE webhooks SET letzter_status = $2, letzter_versand = now() WHERE id = $1`, [id, status]);
  }
}

export function neuerWebhook(d: { url: string; ereignisse?: string[]; beschreibung?: string; mandantId?: string }): Webhook {
  return {
    id: newId('wh'), url: d.url, ereignisse: d.ereignisse?.length ? d.ereignisse : ['*'], geheimnis: randomBytes(24).toString('base64url'),
    aktiv: true, beschreibung: d.beschreibung, mandantId: d.mandantId, erstelltAm: new Date().toISOString(),
  };
}

/** Prüft URL und Ereignisse; gibt eine Fehlermeldung zurück */
export function webhookPruefen(d: { url?: string; ereignisse?: string[] }): string | undefined {
  let u: URL;
  try { u = new URL(d.url ?? ''); } catch { return 'Bitte eine gültige Adresse (https://…) angeben.'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'Nur http- und https-Adressen sind möglich.';
  const unbekannt = (d.ereignisse ?? []).filter((e) => e !== '*' && !(e in EREIGNISSE));
  if (unbekannt.length) return `Unbekannte Ereignisse: ${unbekannt.join(', ')}`;
  return undefined;
}

export function signatur(geheimnis: string, body: string): string {
  return `sha256=${createHmac('sha256', geheimnis).update(body).digest('hex')}`;
}

export interface WebhookNachricht {
  id: string;
  ereignis: string;
  zeitpunkt: string;
  daten: Record<string, unknown>;
}

/** Versendet Ereignisse an alle passenden Webhooks (im Hintergrund, mit Wiederholung). */
export class WebhookVersand {
  /** Laufende Zustellungen (für Tests und geordnetes Beenden) */
  private offen = new Set<Promise<void>>();

  constructor(private repo: WebhookRepository, private optionen: { wartezeiten?: number[]; timeoutMs?: number; log?: (msg: string) => void } = {}) {}

  ausloesen(ereignis: Ereignis, daten: Record<string, unknown>, mandantId?: string): void {
    const p = this.verteilen(ereignis, daten, mandantId).catch((e) => this.optionen.log?.(`Webhook-Fehler: ${(e as Error).message}`));
    this.offen.add(p);
    void p.finally(() => this.offen.delete(p));
  }

  /** Wartet, bis alle laufenden Zustellungen fertig sind */
  async fertig(): Promise<void> {
    while (this.offen.size) await Promise.allSettled([...this.offen]);
  }

  private async verteilen(ereignis: string, daten: Record<string, unknown>, mandantId?: string) {
    const hooks = (await this.repo.liste()).filter((w) => w.aktiv
      && (w.ereignisse.includes('*') || w.ereignisse.includes(ereignis))
      && (!w.mandantId || w.mandantId === mandantId));
    const nachricht: WebhookNachricht = { id: randomUUID(), ereignis, zeitpunkt: new Date().toISOString(), daten };
    await Promise.all(hooks.map((w) => this.zustellen(w, nachricht)));
  }

  /** Stellt eine Nachricht zu; gibt den Status zurück (auch für „Test senden“) */
  async zustellen(w: Webhook, n: WebhookNachricht): Promise<string> {
    const body = JSON.stringify(n);
    const warten = this.optionen.wartezeiten ?? [2000, 10000];
    let status = '';
    for (let versuch = 0; versuch <= warten.length; versuch++) {
      if (versuch > 0) await new Promise((r) => setTimeout(r, warten[versuch - 1]));
      try {
        const res = await fetch(w.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'user-agent': 'Ausschreibung-Webhook/1',
            'x-ausschreibung-ereignis': n.ereignis,
            'x-ausschreibung-zustellung': n.id,
            'x-ausschreibung-signatur': signatur(w.geheimnis, body),
          },
          body,
          signal: AbortSignal.timeout(this.optionen.timeoutMs ?? 10000),
        });
        status = `${res.status}`;
        if (res.ok) break;
        if (res.status < 500 && res.status !== 429) break;
      } catch (e) {
        status = `Fehler: ${(e as Error).message}`;
      }
    }
    await this.repo.status(w.id, status).catch(() => undefined);
    return status;
  }
}
