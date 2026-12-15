import { useState } from 'react';

/**
 * Aufgabenleiste: senkrechte, nach Arbeitsbereichen gegliederte Befehlsliste am linken Rand.
 * Gruppen lassen sich einklappen, einzelne Einträge ausblenden („Anpassen“), die ganze Leiste
 * auf eine schmale Spalte reduzieren. Einstellungen werden im Browser gespeichert.
 */
export interface LeistenEintrag {
  id: string;
  text: string;
  titel?: string;
  aktiv?: boolean;
  /** ausgegraut, z.B. weil die LV-Art die Funktion nicht kennt */
  gesperrt?: boolean;
  onClick: () => void;
}
export interface LeistenGruppe {
  id: string;
  titel: string;
  symbol: string;
  eintraege: LeistenEintrag[];
}

interface Einstellung { zu: string[]; versteckt: string[]; schmal: boolean }

function lesen(schluessel: string): Einstellung {
  try {
    const e = JSON.parse(localStorage.getItem(`ausschreibung.leiste.${schluessel}`) ?? '{}') as Partial<Einstellung>;
    // auf schmalen Bildschirmen startet die Leiste eingeklappt
    return { zu: e.zu ?? [], versteckt: e.versteckt ?? [], schmal: e.schmal ?? window.innerWidth < 760 };
  } catch {
    return { zu: [], versteckt: [], schmal: false };
  }
}

export function Aufgabenleiste({ gruppen, schluessel }: { gruppen: LeistenGruppe[]; schluessel: string }) {
  const [e, setE] = useState<Einstellung>(() => lesen(schluessel));
  const [anpassen, setAnpassen] = useState(false);
  const setzen = (n: Einstellung) => { setE(n); localStorage.setItem(`ausschreibung.leiste.${schluessel}`, JSON.stringify(n)); };
  const umschalten = (liste: string[], id: string) => (liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id]);

  if (e.schmal) {
    return (
      <nav className="aufgabenleiste schmal" aria-label="Aufgabenleiste">
        <button className="leiste-knopf" title="Aufgabenleiste ausklappen" onClick={() => setzen({ ...e, schmal: false })}>»</button>
        {gruppen.map((g) => {
          const aktiv = g.eintraege.find((x) => x.aktiv);
          const erster = g.eintraege.find((x) => !x.gesperrt && !e.versteckt.includes(`${g.id}/${x.id}`));
          return (
            <button key={g.id} className={`leiste-symbol${aktiv ? ' aktiv' : ''}`} title={`${g.titel}${aktiv ? `: ${aktiv.text}` : ''}`} disabled={!erster} onClick={() => erster?.onClick()}>{g.symbol}</button>
          );
        })}
      </nav>
    );
  }

  return (
    <nav className="aufgabenleiste" aria-label="Aufgabenleiste">
      <div className="leiste-kopf">
        <button className="leiste-knopf" title={anpassen ? 'Anpassen beenden' : 'Einträge ein- oder ausblenden'} onClick={() => setAnpassen(!anpassen)}>{anpassen ? 'Fertig' : 'Anpassen'}</button>
        <span className="spacer" />
        <button className="leiste-knopf" title="Aufgabenleiste einklappen" onClick={() => setzen({ ...e, schmal: true })}>«</button>
      </div>
      {gruppen.map((g) => {
        const zu = e.zu.includes(g.id);
        const sichtbar = g.eintraege.filter((x) => anpassen || !e.versteckt.includes(`${g.id}/${x.id}`));
        return (
          <section key={g.id} className="leiste-gruppe">
            <button className="leiste-titel" aria-expanded={!zu} onClick={() => setzen({ ...e, zu: umschalten(e.zu, g.id) })}>
              <span className="leiste-sym" aria-hidden>{g.symbol}</span>{g.titel}<span className="spacer" /><span aria-hidden>{zu ? '▸' : '▾'}</span>
            </button>
            {!zu && (
              <ul>
                {sichtbar.map((x) => {
                  const key = `${g.id}/${x.id}`;
                  return (
                    <li key={x.id}>
                      {anpassen && <input type="checkbox" aria-label={`${x.text} anzeigen`} checked={!e.versteckt.includes(key)} onChange={() => setzen({ ...e, versteckt: umschalten(e.versteckt, key) })} />}
                      <button className={`${x.aktiv ? 'aktiv' : ''}${x.id.startsWith('quick') ? ' quick' : ''}`} disabled={x.gesperrt || anpassen} title={x.titel} onClick={x.onClick}><span className="leiste-pfeil" aria-hidden>›</span>{x.text}</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </nav>
  );
}

/** Klassische Menüzeile mit Aufklappmenüs und Untermenüs (Projekt, Bearbeiten › Leistungsverzeichnis …) */
export interface MenuePunkt { text: string; kurz?: string; gesperrt?: boolean; onClick?: () => void; trenner?: boolean; unter?: (MenuePunkt | null | false | undefined)[] }
type Punkte = (MenuePunkt | null | false | undefined)[];
const echte = (p: Punkte) => p.filter((x): x is MenuePunkt => !!x);

function MenueListe({ punkte, schliessen, unter }: { punkte: Punkte; schliessen: () => void; unter?: boolean }) {
  const [offen, setOffen] = useState<number | null>(null);
  return (
    <div className={`menue-liste${unter ? ' unter' : ''}`} role="menu">
      {echte(punkte).map((p, i) => {
        const hatUnter = !!p.unter && echte(p.unter).length > 0;
        return (
          <div key={`${p.text}-${i}`} className="menue-punkt" onMouseEnter={() => setOffen(hatUnter ? i : null)}>
            <button role="menuitem" className={p.trenner ? 'mit-trenner' : ''} disabled={p.gesperrt || (!!p.unter && !hatUnter)}
              aria-haspopup={hatUnter || undefined} aria-expanded={hatUnter ? offen === i : undefined}
              onClick={() => { if (hatUnter) { setOffen(offen === i ? null : i); return; } schliessen(); p.onClick?.(); }}>
              <span>{p.text}</span>{p.kurz && <span className="muted">{p.kurz}</span>}{p.unter && <span className="muted" aria-hidden>›</span>}
            </button>
            {hatUnter && offen === i && <MenueListe punkte={p.unter!} schliessen={schliessen} unter />}
          </div>
        );
      })}
    </div>
  );
}

export function Menuezeile({ menues: alle }: { menues: ({ titel: string; punkte: Punkte } | false | null | undefined)[] }) {
  const menues = alle.filter((m): m is { titel: string; punkte: Punkte } => !!m);
  const [offen, setOffen] = useState<string | null>(null);
  return (
    <nav className="menuezeile" role="menubar" onMouseLeave={() => setOffen(null)}>
      {menues.map((m) => (
        <div key={m.titel} className={`menue${offen === m.titel ? ' offen' : ''}`}>
          <button role="menuitem" aria-haspopup="true" aria-expanded={offen === m.titel}
            onClick={() => setOffen(offen === m.titel ? null : m.titel)}
            onMouseEnter={() => offen && setOffen(m.titel)}>{m.titel}</button>
          {offen === m.titel && <MenueListe punkte={m.punkte} schliessen={() => setOffen(null)} />}
        </div>
      ))}
    </nav>
  );
}
