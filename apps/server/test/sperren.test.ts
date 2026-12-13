import { describe, expect, it } from 'vitest';
import type { FastifyReply } from 'fastify';
import { EventHub } from '../src/events.js';

const fakeReply = () => {
  const out: string[] = [];
  return { out, reply: { raw: { write: (s: string) => { out.push(s); return true; } } } as unknown as FastifyReply };
};

describe('Positionssperren', () => {
  it('sperrt Positionen je Verbindung und gibt sie beim Trennen frei', () => {
    const hub = new EventHub();
    const a = fakeReply(), b = fakeReply();
    const leaveA = hub.join('lv1', { verbindung: 'A', name: 'Stefan' }, a.reply);
    const leaveB = hub.join('lv1', { verbindung: 'B', name: 'Maria' }, b.reply);

    expect(hub.sperren('lv1', 'A', ['p1', 'p2']).belegt).toEqual({});
    expect(hub.sperren('lv1', 'B', ['p2', 'p3']).belegt).toEqual({ p2: 'Stefan' });
    const letzte = JSON.parse(b.out.at(-1)!.replace(/^data: /, ''));
    expect(letzte.typ).toBe('anwesend');
    expect(letzte.teilnehmer.find((t: { verbindung: string }) => t.verbindung === 'B').positionen).toEqual(['p3']);

    leaveA();
    expect(hub.sperren('lv1', 'B', ['p2']).belegt).toEqual({});
    expect(hub.sperren('lv1', 'X', ['p9']).ok).toBe(false);
    leaveB();
  });
});
