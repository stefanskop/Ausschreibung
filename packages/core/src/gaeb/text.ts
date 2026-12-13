/**
 * Umwandlung der GAEB-Textformatierung (tgFText: p/span mit CSS-Stil,
 * TextComplement für Ausschreiber- und Bieterergänzungen) in das interne
 * RichText-Modell und zurück.
 */
import type { RichElement, RichNode, RichText } from '../model.js';
import { childElements, el, textOf, type XmlChild, type XmlElement } from '../xml/tree.js';

// ---------------------------------------------------------------------------
// GAEB → RichText

const STIL: [RegExp, string][] = [
  [/font-weight\s*:\s*(bold|[6-9]00)/i, 'b'],
  [/font-style\s*:\s*italic/i, 'i'],
  [/text-decoration\s*:[^;]*underline/i, 'u'],
  [/vertical-align\s*:\s*super/i, 'sup'],
  [/vertical-align\s*:\s*sub/i, 'sub'],
];

function inlineAus(children: XmlChild[]): RichNode[] {
  const out: RichNode[] = [];
  for (const c of children) {
    if (typeof c === 'string') { out.push(c); continue; }
    switch (c.name) {
      case 'br': out.push({ tag: 'br', children: [] }); break;
      case 'span': case 'font': case 'a': {
        let inhalt: RichNode[] = inlineAus(c.children);
        const stil = c.attrs.style ?? '';
        for (const [re, tag] of STIL) if (re.test(stil)) inhalt = [{ tag, children: inhalt }];
        out.push(...inhalt);
        break;
      }
      case 'b': case 'strong': out.push({ tag: 'b', children: inlineAus(c.children) }); break;
      case 'i': case 'em': out.push({ tag: 'i', children: inlineAus(c.children) }); break;
      case 'u': out.push({ tag: 'u', children: inlineAus(c.children) }); break;
      case 'sup': case 'sub': out.push({ tag: c.name, children: inlineAus(c.children) }); break;
      case 'image': break; // Grafiken werden (noch) nicht übernommen
      default: out.push(...inlineAus(c.children));
    }
  }
  return out;
}

function tabelleAlsAbsaetze(t: XmlElement): RichElement[] {
  const zeilen: RichElement[] = [];
  const sammeln = (e: XmlElement) => {
    for (const c of childElements(e)) {
      if (c.name === 'tr') {
        const zellen = childElements(c).filter((z) => z.name === 'td' || z.name === 'th').map((z) => (textOf(z) ?? '').trim());
        zeilen.push({ tag: 'p', children: [zellen.join(' | ')] });
      } else sammeln(c);
    }
  };
  sammeln(t);
  return zeilen;
}

/** Inhalt eines Text-Elements (p, table, …) als Blöcke */
function bloeckeAus(text: XmlElement): RichElement[] {
  const out: RichElement[] = [];
  let lose: RichNode[] = [];
  const flush = () => { if (lose.some((n) => typeof n !== 'string' || n.trim())) out.push({ tag: 'p', children: lose }); lose = []; };
  for (const c of text.children) {
    if (typeof c === 'string') { lose.push(c); continue; }
    if (c.name === 'p' || c.name === 'div' || /^h\d$/.test(c.name)) {
      flush();
      const inhalt = inlineAus(c.children);
      out.push({ tag: 'p', children: /^h\d$/.test(c.name) ? [{ tag: 'b', children: inhalt }] : inhalt });
    } else if (c.name === 'table') { flush(); out.push(...tabelleAlsAbsaetze(c)); }
    else if (c.name === 'ul' || c.name === 'ol') { flush(); for (const li of childElements(c, 'li')) out.push({ tag: 'p', children: ['– ', ...inlineAus(li.children)] }); }
    else lose.push(...inlineAus([c]));
  }
  flush();
  return out;
}

function ergaenzungAus(tc: XmlElement): RichNode[] {
  const art = tc.attrs.Kind === 'Bidder' ? 'bl' : 'al';
  const vor = childElements(tc, 'ComplCaption').flatMap((c) => inlineAus(c.children));
  const nach = childElements(tc, 'ComplTail').flatMap((c) => inlineAus(c.children));
  const body = childElements(tc, 'ComplBody').flatMap((c) => inlineAus(c.children));
  const wert = body.map((n) => (typeof n === 'string' ? n : textOf({ name: n.tag, attrs: {}, children: n.children as XmlChild[] }) ?? '')).join('').trim();
  const luecke: RichElement = { tag: art, children: wert ? [wert] : [] };
  const sep = (a: RichNode[]) => (a.length ? [...a, ' '] : []);
  return [...sep(vor), luecke, ...(nach.length ? [' ', ...nach] : [])];
}

/**
 * DetailTxt (bzw. ein Element mit Text-/TextComplement-Kindern) → RichText.
 * Ergänzungen stehen im Fließtext: sie werden an den letzten Absatz angehängt,
 * und der erste Absatz des folgenden Textes wird daran fortgesetzt.
 */
export function gaebTextLesen(detail: XmlElement | undefined): RichText {
  if (!detail) return [];
  const out: RichElement[] = [];
  let fortsetzen = false;
  for (const c of childElements(detail)) {
    if (c.name === 'Text' || c.name === 'TextOutlTxt') {
      const b = bloeckeAus(c);
      if (fortsetzen && b.length && out.length) {
        const letzter = out[out.length - 1]!;
        letzter.children.push(...b.shift()!.children);
      }
      out.push(...b);
      fortsetzen = false;
    } else if (c.name === 'TextComplement') {
      if (!out.length) out.push({ tag: 'p', children: [] });
      const letzter = out[out.length - 1]!;
      const vorher = letzter.children[letzter.children.length - 1];
      if (letzter.children.length && !(typeof vorher === 'string' && /\s$/.test(vorher))) letzter.children.push(' ');
      letzter.children.push(...ergaenzungAus(c));
      fortsetzen = true;
    } else if (c.name === 'p' || c.name === 'table') {
      out.push(...bloeckeAus({ name: 'Text', attrs: {}, children: [c] }));
    }
  }
  return out;
}

/** Einfacher Text aus tgMLText/tgFText (p/span), z.B. LblTx oder Kurztext */
export function gaebKurztext(e: XmlElement | undefined): string | undefined {
  if (!e) return undefined;
  const teile: string[] = [];
  const lauf = (x: XmlElement) => {
    for (const c of x.children) {
      if (typeof c === 'string') teile.push(c);
      else if (c.name === 'br') teile.push(' ');
      else { const block = c.name === 'p' || c.name === 'div'; if (block && teile.length) teile.push(' '); lauf(c); }
    }
  };
  lauf(e);
  const t = teile.join('').replace(/[\r\n\t]+/g, ' ').trim();
  return t || undefined;
}

// ---------------------------------------------------------------------------
// RichText → GAEB

const STIL_CSS: Record<string, string> = {
  b: 'font-weight:bold;', i: 'font-style:italic;', u: 'text-decoration:underline;',
  sup: 'vertical-align:super;', sub: 'vertical-align:sub;',
};

interface Lauf { text: string; stil: string }

function plain(nodes: RichNode[]): string {
  return nodes.map((n) => (typeof n === 'string' ? n : plain(n.children))).join('');
}

/**
 * Schreibt RichText als Folge von Text- und TextComplement-Elementen (Inhalt von DetailTxt).
 * `mitText = false` liefert nur die Bieterergänzungen (für X84).
 */
export function gaebTextSchreiben(rt: RichText | undefined, opt: { nurBieter?: boolean; zaehler?: { n: number } } = {}): XmlElement[] {
  const out: XmlElement[] = [];
  const zaehler = opt.zaehler ?? { n: 0 };
  let text: XmlElement | undefined;
  let absatz: XmlElement | undefined;
  /** Nach einer Ergänzung wird der folgende Text beim Lesen an den Absatz angehängt; ein neuer Absatz braucht daher einen leeren Absatz als Trenner. */
  let nachErgaenzung = false;
  const neuerAbsatz = (block = false) => {
    if (opt.nurBieter) return;
    if (!text) {
      text = el('Text'); out.push(text);
      if (block && nachErgaenzung) text.children.push(el('p'));
    }
    nachErgaenzung = false;
    absatz = el('p');
    text.children.push(absatz);
  };
  const laufSchreiben = (l: Lauf) => {
    if (opt.nurBieter || !l.text) return;
    if (!absatz) neuerAbsatz();
    absatz!.children.push(el('span', l.stil ? { style: l.stil } : {}, [l.text]));
  };
  const ergaenzung = (n: RichElement) => {
    const bieter = n.tag === 'bl' || n.tag === 'blo';
    zaehler.n++;
    const wert = plain(n.children).trim();
    if (opt.nurBieter && !bieter) return;
    const tc = el('TextComplement', { Kind: bieter ? 'Bidder' : 'Owner', MarkLbl: String(zaehler.n) });
    tc.children.push(el('ComplBody', {}, wert ? [el('span', {}, [wert])] : []));
    out.push(tc);
    // Text nach der Ergänzung beginnt in einem neuen Text-Element
    text = undefined;
    absatz = undefined;
    nachErgaenzung = true;
  };
  const inline = (nodes: RichNode[], stil: string) => {
    for (const n of nodes) {
      if (typeof n === 'string') { laufSchreiben({ text: n, stil }); continue; }
      if (n.tag === 'br') { if (!opt.nurBieter) { if (!absatz) neuerAbsatz(); absatz!.children.push(el('br')); } continue; }
      if (n.tag === 'al' || n.tag === 'bl' || n.tag === 'blo') { ergaenzung(n); continue; }
      inline(n.children, stil + (STIL_CSS[n.tag] ?? ''));
    }
  };
  const block = (n: RichNode) => {
    if (typeof n === 'string') { if (n.trim()) { neuerAbsatz(true); inline([n], ''); } return; }
    if (n.tag === 'ul' || n.tag === 'ol') { for (const li of n.children) block(typeof li === 'string' ? li : { ...li, tag: 'li' }); return; }
    neuerAbsatz(true);
    if (n.tag === 'li') laufSchreiben({ text: '- ', stil: '' });
    if (/^h\d$/.test(n.tag)) inline(n.children, STIL_CSS.b!);
    else inline(n.children, '');
  };
  for (const n of rt ?? []) block(n);
  return out;
}

/** tgMLText: <p><span>text</span></p> */
export function gaebMlText(name: string, text: string | undefined): XmlElement {
  return el(name, {}, text ? [el('p', {}, [el('span', {}, [text])])] : []);
}
