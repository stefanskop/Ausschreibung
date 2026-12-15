/**
 * Kleiner, namespace-bereinigter XML-Baum.
 *
 * Alle ÖNORM-Formate (ONLV, ONLB, …) verwenden ein einziges Namespace mit
 * Präfix "on:". Wir arbeiten intern nur mit lokalen Namen und merken uns
 * Namespace/Präfix für den Export.
 */
import { SaxesParser, type SaxesAttributeNS } from 'saxes';

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlChild[];
}
export type XmlChild = XmlElement | string;

/** Elemente mit gemischtem Inhalt (Fließtext): Leerzeichen sind hier signifikant. */
export const MIXED_CONTENT = new Set([
  'p', 'li', 'h1', 'h2', 'h3', 'al', 'bl', 'blo', 'b', 'i', 'u', 'sup', 'sub',
  'stichwort', 'stichwort-kurz', 'stichwort-luecke', 'ueberschrift',
  // GAEB
  'span', 'ComplBody', 'ComplCaption', 'ComplTail',
]);

const BLOCK_CHILDREN = new Set(['p', 'ul', 'ol', 'li', 'h1', 'h2', 'h3']);

/** Gemischter Inhalt, außer das Element enthält Blockelemente (z.B. <li><p>…</p></li>). */
export function isMixed(name: string, childNames: Iterable<string>): boolean {
  if (!MIXED_CONTENT.has(name)) return false;
  for (const c of childNames) if (BLOCK_CHILDREN.has(c)) return false;
  return true;
}

export interface ParsedXml {
  root: XmlElement;
  /** Namespace-URI des Wurzelelements, z.B. http://www.oenorm.at/schema/A2063/2015-07-15 */
  namespace: string;
  /** Alle Namespace-Deklarationen und sonstigen Attribute des Wurzelelements. */
  rootDeclarations: Record<string, string>;
}

/**
 * Streamender Parser (SAX): baut den Baum direkt auf, ohne vorher ein komplettes DOM anzulegen.
 * Spart bei großen Leistungsbüchern (z.B. LB-HB, ~10 MB) ein Vielfaches an Arbeitsspeicher.
 */
export function parseXml(text: string): ParsedXml {
  // BOM entfernen
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const parser = new SaxesParser({ xmlns: true });
  interface Offen { el: XmlElement; roh: XmlChild[] }
  const stapel: Offen[] = [];
  let root: XmlElement | undefined;
  let namespace = '';
  const rootDeclarations: Record<string, string> = {};
  let fehler: string | undefined;
  parser.on('error', (e) => { if (!fehler) fehler = e.message; });
  parser.on('opentag', (tag) => {
    const attrs: Record<string, string> = {};
    for (const a of Object.values(tag.attributes) as SaxesAttributeNS[]) {
      if (!stapel.length) rootDeclarations[a.name] = a.value;
      if (a.name === 'xmlns' || a.name.startsWith('xmlns:') || a.name.startsWith('xsi:')) continue;
      attrs[a.local || a.name] = a.value;
    }
    const el: XmlElement = { name: tag.local || tag.name, attrs, children: [] };
    if (!stapel.length) { root = el; namespace = tag.uri ?? ''; }
    else stapel[stapel.length - 1]!.roh.push(el);
    stapel.push({ el, roh: [] });
  });
  const textNeu = (t: string) => { const o = stapel[stapel.length - 1]; if (o) o.roh.push(t); };
  parser.on("text", textNeu);
  parser.on("cdata", textNeu);
  parser.on('closetag', () => {
    const { el, roh } = stapel.pop()!;
    const namen: string[] = [];
    for (const c of roh) if (typeof c !== 'string') namen.push(c.name);
    const mixed = isMixed(el.name, namen);
    const children = el.children;
    let vorher: 'text' | 'el' | undefined;
    for (const c of roh) {
      if (typeof c !== 'string') { children.push(c); vorher = 'el'; continue; }
      if (!mixed && c.trim() === '') continue;
      if (vorher === 'text') children[children.length - 1] += c;
      else children.push(c);
      vorher = 'text';
    }
    if (!mixed && children.length === 1 && typeof children[0] === 'string') children[0] = children[0].replace(/\r\n/g, '\n');
  });
  try {
    parser.write(text).close();
  } catch (e) {
    fehler ??= (e as Error).message;
  }
  if (fehler) throw new Error(`Ungültiges XML: ${fehler}`);
  if (!root) throw new Error('Ungültiges XML: kein Wurzelelement');
  return { root, namespace, rootDeclarations };
}

// ---------------------------------------------------------------------------
// Zugriffshilfen

export function el(name: string, attrs: Record<string, string> = {}, children: XmlChild[] = []): XmlElement {
  return { name, attrs, children };
}

export function textEl(name: string, value: string | undefined): XmlElement | undefined {
  if (value === undefined) return undefined;
  return { name, attrs: {}, children: value === '' ? [] : [value] };
}

export function childElements(e: XmlElement, name?: string): XmlElement[] {
  return e.children.filter((c): c is XmlElement => typeof c !== 'string' && (!name || c.name === name));
}

export function child(e: XmlElement, name: string): XmlElement | undefined {
  return e.children.find((c): c is XmlElement => typeof c !== 'string' && c.name === name);
}

export function textOf(e: XmlElement | undefined): string | undefined {
  if (!e) return undefined;
  return e.children.map((c) => (typeof c === 'string' ? c : textOf(c) ?? '')).join('');
}

export function childText(e: XmlElement, name: string): string | undefined {
  return textOf(child(e, name));
}

// ---------------------------------------------------------------------------
// Serialisierung

/** Präfix, unter dem das ÖNORM-Namespace deklariert ist ('' = Standard-Namespace). */
export function prefixFuer(rootDeclarations: Record<string, string>, namespace: string): string {
  const k = Object.keys(rootDeclarations).find((x) => x.startsWith('xmlns:') && rootDeclarations[x] === namespace);
  return k ? k.slice(6) : '';
}

export interface SerializeOptions {
  prefix: string;
  namespace: string;
  rootDeclarations?: Record<string, string>;
  newline?: string;
  indent?: string;
  bom?: boolean;
}

export function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

export function serializeXml(root: XmlElement, opts: SerializeOptions): string {
  const nl = opts.newline ?? '\r\n';
  const ind = opts.indent ?? '  ';
  const p = opts.prefix ? `${opts.prefix}:` : '';
  const out: string[] = [];
  out.push(`${opts.bom === false ? '' : '﻿'}<?xml version="1.0" encoding="utf-8"?>`);

  const decl = opts.rootDeclarations ?? {
    xmlns: opts.namespace,
    ...(opts.prefix ? { [`xmlns:${opts.prefix}`]: opts.namespace } : {}),
  };

  const attrsToString = (attrs: Record<string, string>) =>
    Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
      .join('');

  const inline = (e: XmlElement): string => {
    const open = `<${p}${e.name}${attrsToString(e.attrs)}`;
    if (e.children.length === 0) return `${open} />`;
    return `${open}>${e.children.map((c) => (typeof c === 'string' ? escapeText(c) : inline(c))).join('')}</${p}${e.name}>`;
  };

  const block = (e: XmlElement, depth: number, extraAttrs?: Record<string, string>) => {
    const pad = ind.repeat(depth);
    const attrs = attrsToString({ ...(extraAttrs ?? {}), ...e.attrs });
    const hasText = e.children.some((c) => typeof c === 'string');
    const mixed = isMixed(e.name, e.children.filter((c): c is XmlElement => typeof c !== 'string').map((c) => c.name));
    if (mixed || hasText) {
      // Wie AUER: leere Textelemente als <x></x>, leere Strukturelemente als <x />
      if (e.children.length === 0 && !MIXED_CONTENT.has(e.name)) {
        out.push(`${pad}<${p}${e.name}${attrs}></${p}${e.name}>`);
        return;
      }
      const body = e.children.map((c) => (typeof c === 'string' ? escapeText(c) : inline(c))).join('');
      out.push(body === '' ? `${pad}<${p}${e.name}${attrs} />` : `${pad}<${p}${e.name}${attrs}>${body}</${p}${e.name}>`);
      return;
    }
    if (e.children.length === 0) {
      out.push(`${pad}<${p}${e.name}${attrs} />`);
      return;
    }
    out.push(`${pad}<${p}${e.name}${attrs}>`);
    for (const c of e.children) block(c as XmlElement, depth + 1);
    out.push(`${pad}</${p}${e.name}>`);
  };

  block(root, 0, decl);
  return out.join(nl) + nl;
}
