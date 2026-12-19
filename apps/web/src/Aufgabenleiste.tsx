import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AdresslistenDialog, LEISTEN_SCHLUESSEL, QM_EREIGNIS, QuickMenueDialog, qmLesen, qmSchreiben, sortiert, type AdresslistenArt, type LeistenEinstellung } from './QuickMenue';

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
/** Programmname in Titelzeile und Kopf der Aufgabenleiste (eigener Name, keine fremden Marken) */
export const PROGRAMMNAME = 'Ausschreibung';
export interface LeistenGruppe {
  id: string;
  titel: string;
  symbol: string;
  eintraege: LeistenEintrag[];
}

type Einstellung = LeistenEinstellung;

function lesen(schluessel: string): Einstellung {
  try {
    const e = JSON.parse(localStorage.getItem(LEISTEN_SCHLUESSEL(schluessel)) ?? '{}') as Partial<Einstellung>;
    // auf schmalen Bildschirmen startet die Leiste eingeklappt, außer „Immer im Vordergrund“ ist gesetzt
    return { zu: e.zu ?? [], versteckt: e.versteckt ?? [], schmal: e.schmal ?? (window.innerWidth < 760 && !qmLesen().vordergrund), reihenfolge: e.reihenfolge };
  } catch {
    return { zu: [], versteckt: [], schmal: false };
  }
}

export function Aufgabenleiste({ gruppen, schluessel }: { gruppen: LeistenGruppe[]; schluessel: string }) {
  const [e, setE] = useState<Einstellung>(() => lesen(schluessel));
  const [anpassen, setAnpassen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [qm, setQm] = useState(qmLesen);
  const [adressliste, setAdressliste] = useState<{ art: AdresslistenArt; mail?: string } | null>(null);
  // Extras › Quick-Menü anpassen; Profiländerungen; Verknüpfen › Diverse Internetlinks/E-Mailadressen
  useEffect(() => {
    const h = () => setDialog(true);
    const q = () => { setQm(qmLesen()); setE(lesen(schluessel)); };
    const a = (ev: Event) => setAdressliste((ev as CustomEvent<{ art: AdresslistenArt; mail?: string }>).detail);
    window.addEventListener('ausschreibung:leiste-anpassen', h);
    window.addEventListener(QM_EREIGNIS, q);
    window.addEventListener('ausschreibung:adressliste', a);
    return () => { window.removeEventListener('ausschreibung:leiste-anpassen', h); window.removeEventListener(QM_EREIGNIS, q); window.removeEventListener('ausschreibung:adressliste', a); };
  }, [schluessel]);
  const setzen = (n: Einstellung) => { setE(n); localStorage.setItem(LEISTEN_SCHLUESSEL(schluessel), JSON.stringify(n)); };
  const dialoge = <>
    {dialog && <QuickMenueDialog gruppen={gruppen} schluessel={schluessel} einstellung={e} setzen={setzen} onClose={() => setDialog(false)} />}
    {adressliste && <AdresslistenDialog art={adressliste.art} auftraggeberMail={adressliste.mail} onClose={() => setAdressliste(null)} />}
  </>;
  // „Quick Menü anzeigen = Nein“: nur das Symbol zum Einblenden bleibt (wie das Symbol in der Statusleiste)
  if (!qm.anzeigen) {
    return <>
      <nav className="aufgabenleiste ausgeblendet" aria-label="Aufgabenleiste">
        <button className="qm-einblenden" title="Quick-Menü einblenden" aria-label="Quick-Menü einblenden" onClick={() => qmSchreiben({ ...qm, anzeigen: true })}>Q</button>
      </nav>
      {dialoge}
    </>;
  }
  const umschalten = (liste: string[], id: string) => (liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id]);

  if (e.schmal) {
    return (<>
      {dialoge}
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
    </>);
  }

  const alleZu = gruppen.every((g) => e.zu.includes(g.id));
  return (
    <nav className={`aufgabenleiste${qm.ansicht === 'symbol' ? ' symbolansicht' : ''}`} aria-label="Aufgabenleiste">
      {dialoge}
      <div className="leiste-programm">
        <span className="leiste-logo" aria-hidden>▟</span>
        <span className="leiste-programm-name">{PROGRAMMNAME}</span>
        <span className="spacer" />
        <div className="leiste-programm-menue">
          <button className="leiste-dreieck" title="Aufgabenleiste anpassen" aria-label="Aufgabenleiste anpassen">▼</button>
          <div className="leiste-programm-liste">
            <button onClick={() => setzen({ ...e, zu: alleZu ? [] : gruppen.map((g) => g.id) })}>{alleZu ? 'Alle Gruppen öffnen' : 'Alle Gruppen schließen'}</button>
            <button onClick={() => setAnpassen(!anpassen)}>{anpassen ? 'Anpassen beenden' : 'Einträge ein-/ausblenden …'}</button>
            <button onClick={() => setDialog(true)}>Quick-Menü anpassen …</button>
            <button onClick={() => qmSchreiben({ ...qm, ansicht: qm.ansicht === 'symbol' ? 'baum' : 'symbol' })}>{qm.ansicht === 'symbol' ? 'Baumliste' : 'Symbolliste'}</button>
            <button onClick={() => qmSchreiben({ ...qm, anzeigen: false })}>Quick-Menü ausblenden</button>
            <button onClick={() => setzen({ ...e, schmal: true })}>Aufgabenleiste einklappen</button>
          </div>
        </div>
      </div>
      {anpassen && <button className="leiste-fertig" onClick={() => setAnpassen(false)}>Anpassen beenden</button>}
      {gruppen.map((g) => {
        const zu = e.zu.includes(g.id);
        const sichtbar = sortiert(g.eintraege, e.reihenfolge?.[g.id]).filter((x) => anpassen || !e.versteckt.includes(`${g.id}/${x.id}`));
        return (
          <section key={g.id} className={`leiste-gruppe gruppe-${g.id}`}>
            <button className="leiste-titel" aria-expanded={!zu} onClick={() => setzen({ ...e, zu: umschalten(e.zu, g.id) })}>
              <span className="leiste-sym" aria-hidden>{g.symbol}</span>{g.titel}<span className="spacer" /><span className="leiste-dreieck" aria-hidden>{zu ? '▼' : '▲'}</span>
            </button>
            {!zu && (
              <ul>
                {sichtbar.map((x) => {
                  const key = `${g.id}/${x.id}`;
                  const quick = x.id.startsWith('quick');
                  return (
                    <li key={x.id}>
                      {anpassen && <input type="checkbox" aria-label={`${x.text} anzeigen`} checked={!e.versteckt.includes(key)} onChange={() => setzen({ ...e, versteckt: umschalten(e.versteckt, key) })} />}
                      <button className={`${x.aktiv ? 'aktiv' : ''}${quick ? ' quick' : ''}`} disabled={x.gesperrt || anpassen} title={x.titel} onClick={x.onClick}><span className="leiste-pfeil" aria-hidden>{quick ? '➜' : '▶'}</span>{x.text}</button>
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
            <button role="menuitem" className={p.trenner ? 'mit-trenner' : ''} onMouseDown={(e) => e.preventDefault()} disabled={p.gesperrt || (!!p.unter && !hatUnter)}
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
            onMouseEnter={() => offen && setOffen(m.titel)}><u>{m.titel.slice(0, 1)}</u>{m.titel.slice(1)}</button>
          {offen === m.titel && <MenueListe punkte={m.punkte} schliessen={() => setOffen(null)} />}
        </div>
      ))}
    </nav>
  );
}

/** Fenster-Titelzeile wie in einer klassischen Windows-Anwendung: „Programm - [Fenster]“ */
export function Titelzeile({ fenster, children }: { fenster?: string; children?: ReactNode }) {
  useEffect(() => { document.title = fenster ? `${PROGRAMMNAME} - [${fenster}]` : PROGRAMMNAME; }, [fenster]);
  return (
    <div className="titelzeile">
      <span className="titel-logo" aria-hidden>▟</span>
      <span className="titel-text">{PROGRAMMNAME}{fenster ? `  - [${fenster}]` : ''}</span>
      <span className="spacer" />
      {children}
    </div>
  );
}

/** Menüzeile eines Unterfensters (z.B. Prognosemengen erfassen): erscheint im Menüplatz des LV-Fensters */
export function FensterMenue({ menues }: { menues: ({ titel: string; punkte: (MenuePunkt | null | false | undefined)[] } | false | null | undefined)[] }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById('fenster-menue')); }, []);
  return slot ? createPortal(<Menuezeile menues={menues} />, slot) : null;
}
