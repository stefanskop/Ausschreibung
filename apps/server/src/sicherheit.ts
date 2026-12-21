/**
 * Schutz für den Betrieb über eine öffentliche Adresse (Reverse Proxy, HTTPS).
 *
 * - Bremse: sperrt nach wiederholten Fehlversuchen (Anmeldung, Passwort-Links)
 * - lokale Adressen: Ersteinrichtung und Einzelplatz nur aus dem eigenen Netz
 * - Proxy: nur Weiterleitungen aus privaten Netzen (z. B. der Reverse Proxy der NAS) werden vertraut
 */
import { isIP } from 'node:net';

/** Netze, deren X-Forwarded-For/-Proto übernommen werden (der Reverse Proxy läuft auf der NAS bzw. im Docker-Netz) */
export const VERTRAUTE_PROXYS = ['loopback', 'linklocal', 'uniquelocal', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];

/** Loopback und private Adressen (IPv4, IPv6, IPv4-in-IPv6) */
export function istLokaleAdresse(ip: string | undefined): boolean {
  if (!ip) return false;
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number) as [number, number];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80:');
}

interface Eintrag { fehl: number; seit: number; gesperrtBis: number }

/**
 * Zählt Fehlversuche je Schlüssel (z. B. „ip:1.2.3.4“, „mail:x@y.at“).
 * Ab `max` Fehlversuchen innerhalb von `fensterMs` wird der Schlüssel gesperrt;
 * jede weitere Sperre dauert doppelt so lange (höchstens `maxSperreMs`).
 */
export class Bremse {
  private eintraege = new Map<string, Eintrag & { sperren: number }>();
  constructor(private o: { max: number; fensterMs: number; sperreMs: number; maxSperreMs: number }, private jetzt = () => Date.now()) {}

  /** Restliche Sperrzeit in Sekunden (0 = frei) */
  gesperrt(...schluessel: string[]): number {
    const t = this.jetzt();
    let s = 0;
    for (const k of schluessel) {
      const e = this.eintraege.get(k);
      if (e && e.gesperrtBis > t) s = Math.max(s, Math.ceil((e.gesperrtBis - t) / 1000));
    }
    return s;
  }

  fehlschlag(...schluessel: string[]): void {
    const t = this.jetzt();
    for (const k of schluessel) {
      let e = this.eintraege.get(k);
      if (!e || t - e.seit > this.o.fensterMs) e = { fehl: 0, seit: t, gesperrtBis: e?.gesperrtBis ?? 0, sperren: e && t - e.seit < 24 * 3600_000 ? e.sperren : 0 };
      e.fehl++;
      if (e.fehl >= this.o.max) {
        e.gesperrtBis = t + Math.min(this.o.sperreMs * 2 ** e.sperren, this.o.maxSperreMs);
        e.sperren++;
        e.fehl = 0;
        e.seit = t;
      }
      this.eintraege.set(k, e);
    }
    this.aufraeumen(t);
  }

  erfolg(...schluessel: string[]): void {
    for (const k of schluessel) this.eintraege.delete(k);
  }

  private aufraeumen(t: number) {
    if (this.eintraege.size < 10_000) return;
    for (const [k, e] of this.eintraege) if (e.gesperrtBis < t && t - e.seit > this.o.fensterMs) this.eintraege.delete(k);
  }
}
