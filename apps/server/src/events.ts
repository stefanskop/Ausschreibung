/**
 * Live-Aktualisierung per Server-Sent Events: Wer hat ein LV geöffnet,
 * und wer hat gerade gespeichert.
 */
import type { FastifyReply } from 'fastify';

export interface Teilnehmer {
  verbindung: string;
  benutzerId?: string;
  name: string;
  /** Positionen, die dieser Teilnehmer gerade bearbeitet (Sperre) */
  positionen?: string[];
}

export type LvEvent =
  | { typ: 'gespeichert'; version: number; von?: string; verbindung?: string }
  | { typ: 'geloescht'; von?: string }
  | { typ: 'anwesend'; teilnehmer: Teilnehmer[] };

interface Client extends Teilnehmer { reply: FastifyReply }

export class EventHub {
  private rooms = new Map<string, Set<Client>>();

  join(lvId: string, t: Teilnehmer, reply: FastifyReply): () => void {
    const room = this.rooms.get(lvId) ?? new Set<Client>();
    this.rooms.set(lvId, room);
    const client: Client = { ...t, reply };
    room.add(client);
    this.anwesenheit(lvId);
    const ping = setInterval(() => reply.raw.write(': ping\n\n'), 25_000);
    return () => {
      clearInterval(ping);
      room.delete(client);
      if (room.size === 0) this.rooms.delete(lvId);
      else this.anwesenheit(lvId);
    };
  }

  publish(lvId: string, event: LvEvent): void {
    const room = this.rooms.get(lvId);
    if (!room) return;
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const c of room) c.reply.raw.write(data);
  }

  teilnehmer(lvId: string): Teilnehmer[] {
    return [...(this.rooms.get(lvId) ?? [])].map(({ verbindung, benutzerId, name, positionen }) => ({ verbindung, benutzerId, name, positionen }));
  }

  /**
   * Sperrt Positionen für eine Verbindung (ersetzt deren bisherige Sperren).
   * Positionen, die bereits jemand anderer bearbeitet, werden nicht gesperrt
   * und mit dem Namen des Bearbeiters zurückgegeben. Sperren enden automatisch,
   * wenn die Verbindung getrennt wird.
   */
  sperren(lvId: string, verbindung: string, positionen: string[]): { ok: boolean; belegt: Record<string, string> } {
    const room = this.rooms.get(lvId);
    const ich = room && [...room].find((c) => c.verbindung === verbindung);
    if (!room || !ich) return { ok: false, belegt: {} };
    const belegt: Record<string, string> = {};
    for (const c of room) {
      if (c === ich) continue;
      for (const p of c.positionen ?? []) if (positionen.includes(p)) belegt[p] = c.name;
    }
    const neu = positionen.filter((p) => !(p in belegt));
    const vorher = (ich.positionen ?? []).join();
    ich.positionen = neu;
    if (vorher !== neu.join()) this.anwesenheit(lvId);
    return { ok: true, belegt };
  }

  private anwesenheit(lvId: string) {
    this.publish(lvId, { typ: 'anwesend', teilnehmer: this.teilnehmer(lvId) });
  }
}
