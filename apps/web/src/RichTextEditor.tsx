/**
 * Editor für Langtexte und Vorbemerkungen im ÖNORM-Textmodell.
 *
 * Unterstützt: Absätze, Zeilenumbruch, fett/kursiv/unterstrichen,
 * hoch-/tiefgestellt, Aufzählungen sowie Ausschreiberlücken (al),
 * Bieterlücken (bl) und optionale Bieterlücken (blo).
 *
 * Intern ein contentEditable-Bereich; beim Verlassen wird das DOM in das
 * RichText-Modell zurückgewandelt und normalisiert.
 */
import { useEffect, useRef } from 'react';
import type { RichNode, RichText } from '@ausschreibung/core';

const TAG_TO_HTML: Record<string, string> = { p: 'p', b: 'strong', i: 'em', u: 'u', sup: 'sup', sub: 'sub', ul: 'ul', ol: 'ol', li: 'li', h3: 'h4', br: 'br' };
const LUECKEN = { al: 'Ausschreiberlücke', bl: 'Bieterlücke', blo: 'Bieterlücke (optional)' } as const;

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** RichText → HTML für den Editor */
export function toEditorHtml(nodes: RichNode[]): string {
  return nodes
    .map((n) => {
      if (typeof n === 'string') return esc(n);
      if (n.tag === 'br') return '<br>';
      if (n.tag in LUECKEN) {
        const inner = toEditorHtml(n.children);
        // Bieterlücken sind für den Ausschreiber leer und nicht editierbar
        return n.tag === 'al'
          ? `<span class="luecke al" data-luecke="al" title="${LUECKEN.al}">${inner || '&nbsp;'}</span>`
          : `<span class="luecke bl" data-luecke="${n.tag}" contenteditable="false" title="${LUECKEN[n.tag as 'bl']}">${inner || ' '.repeat(12)}</span>`;
      }
      const t = TAG_TO_HTML[n.tag] ?? 'span';
      // Leere Absätze brauchen einen <br>, damit der Cursor hineinpasst
      const inner = toEditorHtml(n.children);
      return `<${t}>${inner || (t === 'p' ? '<br>' : '')}</${t}>`;
    })
    .join('');
}

const BLOCK = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4']);
const INLINE: Record<string, string> = { STRONG: 'b', B: 'b', EM: 'i', I: 'i', U: 'u', SUP: 'sup', SUB: 'sub' };

function inline(node: Node): RichNode[] {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ? [node.nodeValue.replace(/ /g, ' ')] : [];
  if (!(node instanceof HTMLElement)) return [];
  if (node.tagName === 'BR') return [{ tag: 'br', children: [] }];
  const luecke = node.dataset.luecke;
  if (luecke === 'bl' || luecke === 'blo') return [{ tag: luecke, children: [] }];
  const kinder = [...node.childNodes].flatMap(inline);
  if (luecke === 'al') return [{ tag: 'al', children: trimNbsp(kinder) }];
  const tag = INLINE[node.tagName];
  // Browser erzeugen teils <span style="font-weight:bold">
  if (!tag && node.tagName === 'SPAN') {
    const st = node.style;
    if (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600) return [{ tag: 'b', children: kinder }];
    if (st.fontStyle === 'italic') return [{ tag: 'i', children: kinder }];
  }
  return tag ? [{ tag, children: kinder }] : kinder;
}

function trimNbsp(nodes: RichNode[]): RichNode[] {
  return nodes.filter((n) => typeof n !== 'string' || n.trim() !== '');
}

/** DOM des Editors → RichText (nur Blockelemente auf oberster Ebene) */
export function fromEditorDom(root: HTMLElement): RichText {
  const out: RichNode[] = [];
  let lose: RichNode[] = [];
  const flush = () => {
    if (lose.length) out.push({ tag: 'p', children: lose });
    lose = [];
  };
  const absatz = (el: HTMLElement): RichNode => {
    let kinder = [...el.childNodes].flatMap(inline);
    // abschließendes <br> eines Absatzes ist nur Platzhalter des Browsers
    if (kinder.length && typeof kinder[kinder.length - 1] !== 'string' && (kinder[kinder.length - 1] as { tag: string }).tag === 'br') kinder = kinder.slice(0, -1);
    return { tag: el.tagName === 'H4' ? 'h3' : 'p', children: kinder };
  };
  const liste = (el: HTMLElement): RichNode => ({
    tag: el.tagName === 'OL' ? 'ol' : 'ul',
    children: [...el.children]
      .filter((c) => c.tagName === 'LI')
      .map((li) => {
        const bloecke = [...li.childNodes].some((c) => c instanceof HTMLElement && BLOCK.has(c.tagName));
        // ÖNORM-Konvention: <li><p>…</p></li>
        return { tag: 'li', children: bloecke ? fromEditorDom(li as HTMLElement) : [absatz(li as HTMLElement)] };
      }),
  });
  for (const n of root.childNodes) {
    if (n instanceof HTMLElement && BLOCK.has(n.tagName)) {
      flush();
      if (n.tagName === 'UL' || n.tagName === 'OL') out.push(liste(n));
      else if (n.tagName === 'LI') out.push({ tag: 'ul', children: [{ tag: 'li', children: [absatz(n)] }] });
      else if (n.tagName === 'DIV' && [...n.children].some((c) => BLOCK.has(c.tagName))) out.push(...fromEditorDom(n));
      else out.push(absatz(n));
    } else {
      lose.push(...inline(n));
    }
  }
  flush();
  return out;
}

export function RichTextEditor({
  value,
  onChange,
  minHeight = 160,
  readOnly = false,
}: {
  value: RichText | undefined;
  onChange: (rt: RichText) => void;
  minHeight?: number;
  readOnly?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const aktuell = useRef<string>('');

  useEffect(() => {
    const html = toEditorHtml(value?.length ? value : [{ tag: 'p', children: [] }]);
    // Nur neu setzen, wenn sich der Wert von außen geändert hat (sonst springt der Cursor)
    if (ref.current && html !== aktuell.current) {
      ref.current.innerHTML = html;
      aktuell.current = html;
    }
  }, [value]);

  const uebernehmen = () => {
    if (!ref.current) return;
    const rt = fromEditorDom(ref.current);
    aktuell.current = toEditorHtml(rt.length ? rt : [{ tag: 'p', children: [] }]);
    onChange(rt);
  };

  const cmd = (command: string) => {
    ref.current?.focus();
    document.execCommand(command);
  };

  const luecke = (art: 'al' | 'bl' | 'blo') => {
    ref.current?.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !ref.current?.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    const span = document.createElement('span');
    span.dataset.luecke = art;
    span.className = `luecke ${art === 'al' ? 'al' : 'bl'}`;
    span.title = LUECKEN[art];
    if (art === 'al') {
      span.textContent = range.toString() || ' ';
      range.deleteContents();
    } else {
      span.contentEditable = 'false';
      span.textContent = ' '.repeat(12);
      range.collapse(false);
    }
    range.insertNode(span);
    // Cursor hinter die Lücke setzen
    const after = document.createRange();
    after.setStartAfter(span);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
    uebernehmen();
  };

  return (
    <div className={`rte ${readOnly ? 'ro' : ''}`}>
      {!readOnly && (
        <div className="rte-toolbar" onMouseDown={(e) => e.preventDefault()}>
          <button type="button" title="Fett (Strg+B)" onClick={() => cmd('bold')}><b>F</b></button>
          <button type="button" title="Kursiv (Strg+I)" onClick={() => cmd('italic')}><i>K</i></button>
          <button type="button" title="Unterstrichen (Strg+U)" onClick={() => cmd('underline')}><u>U</u></button>
          <button type="button" title="Hochgestellt (z.B. m²)" onClick={() => cmd('superscript')}>x²</button>
          <button type="button" title="Tiefgestellt" onClick={() => cmd('subscript')}>x₂</button>
          <button type="button" title="Aufzählung" onClick={() => cmd('insertUnorderedList')}>• Liste</button>
          <span className="sep" />
          <button type="button" title="Markierten Text als Ausschreiberlücke kennzeichnen" onClick={() => luecke('al')}>Ausschreiberlücke</button>
          <button type="button" title="Bieterlücke einfügen (vom Bieter auszufüllen)" onClick={() => luecke('bl')}>Bieterlücke</button>
          <button type="button" title="Optionale Bieterlücke einfügen" onClick={() => luecke('blo')}>Bieterlücke opt.</button>
        </div>
      )}
      <div
        ref={ref}
        className="rte-body richtext"
        contentEditable={!readOnly}
        suppressContentEditableWarning
        style={{ minHeight }}
        onBlur={uebernehmen}
        onInput={() => { /* Übernahme beim Verlassen */ }}
        onKeyDown={(e) => {
          // Bieterlücke als Ganzes löschen
          if ((e.key === 'Backspace' || e.key === 'Delete') && window.getSelection()?.isCollapsed) {
            const sel = window.getSelection()!;
            const node = sel.anchorNode;
            const nachbar = e.key === 'Backspace'
              ? (node?.nodeType === 3 && sel.anchorOffset === 0 ? node.previousSibling : node?.childNodes[sel.anchorOffset - 1])
              : (node?.nodeType === 3 && sel.anchorOffset === node.nodeValue?.length ? node.nextSibling : node?.childNodes[sel.anchorOffset]);
            if (nachbar instanceof HTMLElement && (nachbar.dataset.luecke === 'bl' || nachbar.dataset.luecke === 'blo')) {
              e.preventDefault();
              nachbar.remove();
            }
          }
        }}
      />
    </div>
  );
}
