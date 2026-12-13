/**
 * Kleiner, namespace-bereinigter XML-Baum.
 *
 * Alle ÖNORM-Formate (ONLV, ONLB, …) verwenden ein einziges Namespace mit
 * Präfix "on:". Wir arbeiten intern nur mit lokalen Namen und merken uns
 * Namespace/Präfix für den Export.
 */
import { DOMParser } from '@xmldom/xmldom';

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

export function parseXml(text: string): ParsedXml {
  // BOM entfernen
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const errors: string[] = [];
  const doc = new DOMParser({
    onError: (level, msg) => {
      if (level !== 'warning') errors.push(msg);
    },
  }).parseFromString(text, 'text/xml');
  if (errors.length) throw new Error(`Ungültiges XML: ${errors[0]}`);
  const rootNode = doc.documentElement;
  if (!rootNode) throw new Error('Ungültiges XML: kein Wurzelelement');

  const rootDeclarations: Record<string, string> = {};
  for (let i = 0; i < rootNode.attributes.length; i++) {
    const a = rootNode.attributes.item(i)!;
    rootDeclarations[a.name] = a.value;
  }
  return {
    root: convert(rootNode as unknown as Element),
    namespace: rootNode.namespaceURI ?? '',
    rootDeclarations,
  };
}

function convert(el: Element): XmlElement {
  const name = el.localName ?? el.nodeName;
  const attrs: Record<string, string> = {};
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes.item(i)!;
    if (a.name === 'xmlns' || a.name.startsWith('xmlns:') || a.name.startsWith('xsi:')) continue;
    attrs[a.localName ?? a.name] = a.value;
  }
  const elementNames: string[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) elementNames.push((n as Element).localName ?? n.nodeName);
  const mixed = isMixed(name, elementNames);
  const children: XmlChild[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1) children.push(convert(n as Element));
    else if (n.nodeType === 3 || n.nodeType === 4) {
      const v = n.nodeValue ?? '';
      if (!mixed && v.trim() === '') continue;
      const last = children[children.length - 1];
      if (typeof last === 'string') children[children.length - 1] = last + v;
      else children.push(v);
    }
  }
  // Nicht-gemischte Elemente mit Text: Zeilenumbrüche/Einrückung um den Text entfernen
  if (!mixed && children.length === 1 && typeof children[0] === 'string') {
    children[0] = children[0].replace(/\r\n/g, '\n');
  }
  return { name, attrs, children };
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
