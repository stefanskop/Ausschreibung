/**
 * Live-Aktualisierung per Server-Sent Events: Wer hat ein LV geöffnet,
 * und wer hat gerade gespeichert.
 */
import type { FastifyReply } from 'fastify';

export interface Teilnehmer {
  verbindung: string;
  benutzerId?: string;
  name: string;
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
    return [...(this.rooms.get(lvId) ?? [])].map(({ verbindung, benutzerId, name }) => ({ verbindung, benutzerId, name }));
  }

  private anwesenheit(lvId: string) {
    this.publish(lvId, { typ: 'anwesend', teilnehmer: this.teilnehmer(lvId) });
  }
}
