import type { ReactNode } from 'react';
import type { RichNode, RichText } from '@ausschreibung/core';

const TAGS: Record<string, string> = { p: 'p', b: 'strong', i: 'em', u: 'u', sup: 'sup', sub: 'sub', ul: 'ul', ol: 'ol', li: 'li', h3: 'h4' };

function render(nodes: RichNode[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}.${i}`;
    if (typeof n === 'string') return n;
    if (n.tag === 'br') return <br key={k} />;
    if (n.tag === 'al') return <span key={k} className="luecke al" title="Ausschreiberlücke">{render(n.children, k)}</span>;
    if (n.tag === 'bl' || n.tag === 'blo')
      return (
        <span key={k} className="luecke bl" title={n.tag === 'blo' ? 'Bieterlücke (optional)' : 'Bieterlücke'}>
          {n.children.length ? render(n.children, k) : ' '.repeat(16)}
        </span>
      );
    const Tag = (TAGS[n.tag] ?? 'span') as 'span';
    return <Tag key={k}>{render(n.children, k)}</Tag>;
  });
}

export function RichTextView({ value }: { value?: RichText }) {
  if (!value?.length) return <p className="muted">–</p>;
  return <div className="richtext">{render(value)}</div>;
}
