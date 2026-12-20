import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Spaltenbreiten einer Tabelle mit der Maus ändern (wie im Original): am rechten Rand einer Spaltenüberschrift ziehen,
 * Doppelklick auf den Rand stellt die automatische Breite wieder her. Die Breiten werden je Tabelle (id) und
 * Spaltenüberschrift im Browser gespeichert. Das Ereignis „spaltenbreiten:zuruecksetzen“ (detail = id) löscht alle.
 */
const RAND = 6;
const lesen = (key: string): Record<string, number> => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, number>; } catch { return {}; } };

export function useSpaltenbreiten(box: RefObject<HTMLElement | null>, id: string) {
  const KEY = `spaltenbreiten.${id}`;
  const breiten = useRef<Record<string, number>>(lesen(KEY));
  const style = useRef<HTMLStyleElement | null>(null);
  const cls = `spb-${id.replace(/[^a-z0-9_-]/gi, '')}`;

  const kopfzellen = (): HTMLTableCellElement[] => {
    const t = box.current?.querySelector('table');
    const zeilen = t?.tHead?.rows;
    return zeilen?.length ? [...zeilen[zeilen.length - 1]!.cells] : [];
  };
  const name = (th: HTMLTableCellElement, i: number) => th.dataset.spalte ?? (th.textContent?.trim() || `#${i}`);
  const anwenden = () => {
    const t = box.current?.querySelector('table');
    if (!t || !style.current) return;
    t.classList.add(cls);
    // mit festen Breiten nicht mehr auf die Fensterbreite strecken, damit die übrigen Spalten ihre Breite behalten
    const fest = Object.keys(breiten.current).length ? `table.${cls} { width: auto !important; }\n` : '';
    style.current.textContent = fest + kopfzellen().map((th, i) => {
      const b = breiten.current[name(th, i)];
      return b ? `table.${cls} > * > tr > :nth-child(${i + 1}) { width: ${b}px !important; min-width: ${b}px !important; max-width: ${b}px !important; }` : '';
    }).join('\n');
  };

  useEffect(() => {
    const s = document.createElement('style');
    document.head.appendChild(s);
    style.current = s;
    anwenden();
    // Ereignisse am Dokument: die Tabelle darf später erscheinen (Register, Ladezustand)
    const amRand = (e: PointerEvent | MouseEvent) => {
      const th = (e.target as HTMLElement).closest('th') as HTMLTableCellElement | null;
      if (!th || !box.current?.contains(th) || !kopfzellen().includes(th)) return undefined;
      const r = th.getBoundingClientRect();
      return r.right - e.clientX <= RAND && r.right - e.clientX >= -2 ? th : undefined;
    };
    const bewegen = (e: PointerEvent) => {
      const th = (e.target as HTMLElement).closest('th');
      if (th && box.current?.contains(th)) th.style.cursor = amRand(e) ? 'col-resize' : '';
    };
    const druecken = (e: PointerEvent) => {
      const th = amRand(e);
      if (!th || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const i = kopfzellen().indexOf(th), n = name(th, i);
      const start = e.clientX, w0 = th.getBoundingClientRect().width;
      const ziehen = (ev: PointerEvent) => { breiten.current = { ...breiten.current, [n]: Math.max(24, Math.round(w0 + ev.clientX - start)) }; anwenden(); };
      const los = () => {
        window.removeEventListener('pointermove', ziehen); window.removeEventListener('pointerup', los);
        document.body.classList.remove('spalte-ziehen');
        localStorage.setItem(KEY, JSON.stringify(breiten.current));
      };
      document.body.classList.add('spalte-ziehen');
      window.addEventListener('pointermove', ziehen); window.addEventListener('pointerup', los);
    };
    const doppel = (e: MouseEvent) => {
      const th = amRand(e);
      if (!th) return;
      e.preventDefault(); e.stopPropagation();
      const { [name(th, kopfzellen().indexOf(th))]: _, ...rest } = breiten.current;
      breiten.current = rest; localStorage.setItem(KEY, JSON.stringify(rest)); anwenden();
    };
    const zurueck = (e: Event) => { if ((e as CustomEvent<string>).detail === id) { breiten.current = {}; localStorage.removeItem(KEY); anwenden(); } };
    document.addEventListener('pointermove', bewegen);
    document.addEventListener('pointerdown', druecken, true);
    document.addEventListener('dblclick', doppel, true);
    window.addEventListener('spaltenbreiten:zuruecksetzen', zurueck);
    return () => {
      document.removeEventListener('pointermove', bewegen);
      document.removeEventListener('pointerdown', druecken, true);
      document.removeEventListener('dblclick', doppel, true);
      window.removeEventListener('spaltenbreiten:zuruecksetzen', zurueck);
      s.remove(); style.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // Spalten können ein- und ausgeblendet werden: Zuordnung nach jedem Rendern erneuern
  useLayoutEffect(() => { anwenden(); });
}
