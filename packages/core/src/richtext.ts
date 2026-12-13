/**
 * Hilfsfunktionen für formatierten Text (Langtexte/Vorbemerkungen).
 */
import type { RichNode, RichText } from './model.js';

const BLOCK = new Set(['p', 'li', 'h1', 'h2', 'h3']);

/** Klartext mit Zeilenumbrüchen (für Excel, Suche, Vorschau). */
export function toPlainText(rt: RichText | undefined): string {
  if (!rt) return '';
  const lines: string[] = [];
  let cur = '';
  const walk = (nodes: RichNode[]) => {
    for (const n of nodes) {
      if (typeof n === 'string') { cur += n.replace(/\s*\r?\n\s*/g, ' '); continue; }
      if (n.tag === 'br') { lines.push(cur); cur = ''; continue; }
      if (BLOCK.has(n.tag)) {
        const prefixOnly = cur === '- ';
        if (cur && !prefixOnly) { lines.push(cur); cur = ''; }
        if (n.tag === 'li') cur = '- ';
        walk(n.children);
        if (cur !== '') { lines.push(cur); cur = ''; }
        continue;
      }
      if (n.tag === 'bl' || n.tag === 'blo') { cur += n.children.length ? textContent(n.children) : '..........'; continue; }
      walk(n.children);
    }
  };
  walk(rt);
  if (cur) lines.push(cur);
  return lines.map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').trim();
}

export function textContent(nodes: RichNode[]): string {
  return nodes.map((n) => (typeof n === 'string' ? n : textContent(n.children))).join('');
}

/** Klartext → RichText (ein Absatz je Zeile). */
export function fromPlainText(text: string): RichText {
  return text.split(/\r?\n/).map((line) => (line === '' ? { tag: 'p', children: [] } : { tag: 'p', children: [line] }));
}

/** Alle Bieterlücken (bl/blo) einer Position, z.B. für die Angebotsprüfung. */
export function bieterluecken(rt: RichText | undefined): { optional: boolean; wert: string }[] {
  const out: { optional: boolean; wert: string }[] = [];
  const walk = (nodes: RichNode[]) => {
    for (const n of nodes) {
      if (typeof n === 'string') continue;
      if (n.tag === 'bl' || n.tag === 'blo') out.push({ optional: n.tag === 'blo', wert: textContent(n.children) });
      walk(n.children);
    }
  };
  walk(rt ?? []);
  return out;
}
