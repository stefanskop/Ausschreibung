import { qmLesen } from './QuickMenue';
import { NeuesProjektDialog } from './NeuesProjektDialog';
import { Aufgabenleiste, Menuezeile, Titelzeile, type LeistenEintrag } from './Aufgabenleiste';
import { MobilAufmass } from './MobilAufmass';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, type AuthStatus, type Benutzer, type LvSummary, type Mandant, type Projekt, type ProjektDaten } from './api';
import { LvEditor } from './LvEditor';
import { Anmeldung } from './Anmeldung';
import { PasswortAendernDialog, PasswortFestlegen } from './Passwort';
import { Benutzerverwaltung } from './Benutzerverwaltung';
import { Kosten } from './Kosten';
import { BautagebuchSeite } from './Bautagebuch';
import { PartnerSeite } from './Partner';
import { ProjektkontoSeite } from './Projektkonto';
import { Schnittstellen } from './Schnittstellen';
import { Stammdaten } from './Stammdaten';
import { Angebotsbuch } from './Angebotsbuch';
import { Haftbriefe } from './Haftbriefe';
import { ProjektOeffnenDialog, Willkommen } from './ProjektOeffnen';

export const BenutzerContext = createContext<Benutzer | null>(null);
export const useBenutzer = () => useContext(BenutzerContext);
export const darfBearbeiten = (b: Benutzer | null) => !b || b.rolle !== 'leser';

export type ProjektModulSeite = 'kosten' | 'bautagebuch' | 'partner' | 'konto';
export const PROJEKT_MODUL_TITEL: Record<ProjektModulSeite, string> = { kosten: 'Kosten & Budget', bautagebuch: 'Bautagebuch', partner: 'Projektpartner', konto: 'Projektkonto' };
type StartTab = 'willkommen' | 'lv' | 'lb';
type Seite = { typ: 'start'; tab: StartTab } | { typ: 'lv'; id: string; start?: string } | { typ: 'mobil'; id: string } | { typ: 'benutzer' } | { typ: 'schnittstellen' } | { typ: 'stammdaten' } | { typ: 'angebotsbuch' } | { typ: 'haftbriefe' } | { typ: 'projekt'; projektId: string; modul: ProjektModulSeite };

function seiteAusUrl(): Seite {
  const q = new URLSearchParams(location.search);
  if (q.get('mobil')) return { typ: 'mobil', id: q.get('mobil')! };
  if (q.get('lv')) return { typ: 'lv', id: q.get('lv')! };
  if (q.get('seite') === 'benutzer') return { typ: 'benutzer' };
  if (q.get('seite') === 'schnittstellen') return { typ: 'schnittstellen' };
  if (q.get('seite') === 'stammdaten') return { typ: 'stammdaten' };
  if (q.get('seite') === 'angebotsbuch') return { typ: 'angebotsbuch' };
  if (q.get('seite') === 'haftbriefe') return { typ: 'haftbriefe' };
  if (q.get('kosten')) return { typ: 'projekt', projektId: q.get('kosten')!, modul: 'kosten' };
  if (q.get('projekt')) return { typ: 'projekt', projektId: q.get('projekt')!, modul: (q.get('modul') as ProjektModulSeite) ?? 'kosten' };
  const t = q.get('seite');
  // Quick-Menü-Option „Letztes Projekt laden“: beim Start ohne Ziel in der Adresse das zuletzt geöffnete LV öffnen
  const letztes = localStorage.getItem('ausschreibung.letztesLv');
  if (!t && !EINGEBETTET_START() && letztes && qmLesen().letztesProjekt && !sessionStorage.getItem('ausschreibung.gestartet')) { sessionStorage.setItem('ausschreibung.gestartet', '1'); return { typ: 'lv', id: letztes }; }
  sessionStorage.setItem('ausschreibung.gestartet', '1');
  return { typ: 'start', tab: t === 'lb' ? 'lb' : t === 'projekte' || EINGEBETTET_START() ? 'lv' : 'willkommen' };
}

const EINGEBETTET_START = () => new URLSearchParams(location.search).has('einbetten') || sessionStorage.getItem('ausschreibung.einbetten') === '1' || new URLSearchParams(location.search).has('pm-projekt');

/** Eingebettet in ein anderes Programm (z.B. als Projekt-Reiter im Projektmanagement): ?einbetten=1 */
const EINGEBETTET = (() => {
  const q = new URLSearchParams(location.search);
  if (q.has('einbetten')) sessionStorage.setItem('ausschreibung.einbetten', '1');
  return sessionStorage.getItem('ausschreibung.einbetten') === '1';
})();
const IM_RAHMEN = window.parent !== window;

/** Projektdaten, wie das Projektmanagement sie schickt (oder per URL übergibt) */
interface PmProjekt { id: string; number?: string; name?: string; address?: string; clientName?: string }
function pmProjektAusUrl(): PmProjekt | null {
  const q = new URLSearchParams(location.search);
  const id = q.get('pm-projekt');
  return id ? { id, number: q.get('nummer') ?? undefined, name: q.get('name') ?? undefined, address: q.get('ort') ?? undefined, clientName: q.get('bauherr') ?? undefined } : null;
}

export function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [passwortToken, setPasswortToken] = useState<string | null>(() => new URLSearchParams(location.search).get('passwort'));
  const [passwortDialog, setPasswortDialog] = useState(false);
  const [seite, setSeiteState] = useState<Seite>(seiteAusUrl);
  /** Im eingebetteten Betrieb: das im Projektmanagement geöffnete Projekt (Ausschreibungs-ID) */
  const [festesProjekt, setFestesProjekt] = useState<string | null>(() => (EINGEBETTET ? sessionStorage.getItem('ausschreibung.pmProjekt') : null));
  const [offenesPmProjekt, setOffenesPmProjekt] = useState<PmProjekt | null>(pmProjektAusUrl);
  const [pmFehler, setPmFehler] = useState<string | null>(null);
  /** In der Projektverwaltung markiertes LV: Ziel der Befehle in Ausschreiben/Abrechnen */
  const [auswahl, setAuswahlState] = useState<LvSummary | null>(null);
  // Zum markierten Ausschreibungs-LV das Auftrags-/Angebots-LV desselben Bauvorhabens (für „Abrechnen“)
  const [auftragZu, setAuftragZu] = useState<LvSummary | null>(null);
  useEffect(() => {
    setAuftragZu(null);
    if (!auswahl || auswahl.art !== 'ausschreibungs-lv') return;
    let aktiv = true;
    api.list().then((l) => {
      const a = l.filter((x) => x.art === 'angebots-lv' && (x.ausschreibungId === auswahl.id || (!!auswahl.projektId && x.projektId === auswahl.projektId)))
        .sort((x, y) => Number(y.ausschreibungId === auswahl.id) - Number(x.ausschreibungId === auswahl.id) || y.geaendertAm.localeCompare(x.geaendertAm))[0];
      if (aktiv) setAuftragZu(a ?? null);
    }).catch(() => undefined);
    return () => { aktiv = false; };
  }, [auswahl?.id, auswahl?.art, auswahl?.projektId]);
  const setAuswahl = (l: LvSummary | null) => { setAuswahlState(l); if (l) localStorage.setItem('ausschreibung.auswahl', l.id); };
  /** Projekt öffnen; mit Text: Eintrag der Aufgabenleiste, der nach dem Öffnen ausgeführt wird */
  const [oeffnenDialog, setOeffnenDialog] = useState<boolean | string>(false);
  /** „Neues Projekt“ wie im Original: neues LV anlegen und gleich die Allgemeinen Projektdaten öffnen */
  const [neuDialog, setNeuDialog] = useState(false);
  const neuesProjekt = async () => setNeuDialog(true);

  const laden = () => api.status().then(setStatus).catch(() => setStatus({ anmeldungAktiv: false, einrichtungNoetig: false, benutzer: null }));
  useEffect(() => { laden(); }, []);

  const setSeite = (s: Seite) => {
    setSeiteState(s);
    if (s.typ === 'lv') localStorage.setItem('ausschreibung.auswahl', s.id);
    const q = s.typ === 'lv' ? `?lv=${s.id}` : s.typ === 'mobil' ? `?mobil=${s.id}` : s.typ === 'projekt' ? `?projekt=${s.projektId}&modul=${s.modul}` : s.typ === 'benutzer' ? '?seite=benutzer' : s.typ === 'schnittstellen' ? '?seite=schnittstellen' : s.typ === 'stammdaten' ? '?seite=stammdaten' : s.typ === 'angebotsbuch' ? '?seite=angebotsbuch' : s.typ === 'haftbriefe' ? '?seite=haftbriefe' : s.tab === 'lb' ? '?seite=lb' : s.tab === 'lv' ? '?seite=projekte' : location.pathname;
    history.replaceState(null, '', q);
  };

  // Verbindung zum Projektmanagement: Anmeldung mit dessen Token, Projekt öffnen
  const pmOrigins = status?.pm ? (status.pm.origins ?? [status.pm.origin]) : [];
  const pmOrigin = useMemo(() => pmOrigins.join(' '), [pmOrigins.join(' ')]);
  /** Absender, von dem das Projektmanagement zuletzt geschrieben hat */
  const pmPartner = useRef<string | null>(null);
  useEffect(() => {
    if (!pmOrigin || !IM_RAHMEN) return;
    const erlaubt = pmOrigin.split(' ');
    let angemeldetMit: string | null = null;
    const onMsg = async (e: MessageEvent) => {
      if (!erlaubt.includes(e.origin) || e.source !== window.parent) return;
      pmPartner.current = e.origin;
      const d = e.data as { type?: string; token?: string; projekt?: PmProjekt };
      if (d?.type === 'asp-token' && d.token && d.token !== angemeldetMit) {
        angemeldetMit = d.token;
        try { await api.pmAnmelden(d.token); setPmFehler(null); await laden(); } catch (err) { setPmFehler((err as Error).message); }
      }
      if (d?.type === 'asp-open' && d.projekt?.id) setOffenesPmProjekt(d.projekt);
    };
    window.addEventListener('message', onMsg);
    // Nachricht geht nur an die Seite, die tatsächlich einbettet (andere Adressen verwirft der Browser)
    for (const o of erlaubt) window.parent.postMessage({ type: 'asp-ready' }, o);
    return () => window.removeEventListener('message', onMsg);
  }, [pmOrigin]);

  const angemeldet = !!status && (!status.anmeldungAktiv || !!status.benutzer);
  // zuletzt markiertes oder geöffnetes Projekt ist wieder Ziel der Befehle in der Aufgabenleiste
  useEffect(() => {
    if (!angemeldet || seite.typ === 'lv') return;
    const id = localStorage.getItem('ausschreibung.auswahl');
    if (id && auswahl?.id !== id) api.list().then((l) => { const x = l.find((v) => v.id === id); if (x) setAuswahlState(x); }).catch(() => {});
  }, [angemeldet, seite.typ]);
  useEffect(() => {
    if (!angemeldet || !offenesPmProjekt) return;
    const p = offenesPmProjekt;
    api.projektExtern(p.id, { nummer: p.number, name: p.name, ort: p.address, bauherr: p.clientName })
      .then((projekt) => {
        localStorage.setItem('ausschreibung.projektfilter', projekt.id);
        if (EINGEBETTET) { sessionStorage.setItem('ausschreibung.pmProjekt', projekt.id); setFestesProjekt(projekt.id); }
        setSeite({ typ: 'start', tab: 'lv' });
        if (pmPartner.current && IM_RAHMEN) window.parent.postMessage({ type: 'asp-opened', pid: p.id, projektId: projekt.id }, pmPartner.current);
      })
      .catch((e) => setPmFehler(`Projekt konnte nicht geöffnet werden: ${(e as Error).message}`));
  }, [angemeldet, offenesPmProjekt]);

  if (!status) return <div className="start-main">Lade …</div>;
  // Link aus der Einladungs- bzw. „Passwort vergessen“-Mail
  if (status.anmeldungAktiv && passwortToken) return <PasswortFestlegen token={passwortToken} onFertig={() => { setPasswortToken(null); void laden(); }} />;
  if (status.anmeldungAktiv && !status.benutzer) {
    return (
      <>
        {pmOrigin && IM_RAHMEN && <div className="start-main muted">{pmFehler ? <div className="error">{pmFehler}</div> : 'Anmeldung über das Projektmanagement …'}</div>}
        <Anmeldung einrichtung={status.einrichtungNoetig} mailAktiv={status.mailAktiv} onAngemeldet={laden} />
      </>
    );
  }
  const benutzer = status.benutzer;

  return (
    <BenutzerContext.Provider value={status.anmeldungAktiv ? benutzer : null}>
      {seite.typ === 'mobil' ? (
        <MobilAufmass id={seite.id} onDesktop={() => setSeite({ typ: 'lv', id: seite.id })} />
      ) : seite.typ === 'lv' ? (
        <LvEditor key={seite.id} id={seite.id} startEintrag={seite.start} onClose={() => setSeite({ typ: 'start', tab: 'lv' })} onOpen={(id, start) => setSeite({ typ: 'lv', id, start })} />
      ) : (
        <div className={`start${EINGEBETTET ? ' eingebettet' : ''}`}>
          <header className="programmkopf">
          {!EINGEBETTET && (
            <Titelzeile fenster={FENSTER_TITEL[seite.typ === 'start' ? seite.tab : seite.typ === 'projekt' ? 'projekt' : seite.typ]}>
              {pmFehler && <span className="error small">{pmFehler}</span>}
              {status.anmeldungAktiv && benutzer && (
                <>
                  <span>{benutzer.name} · {ROLLEN_TEXT[benutzer.rolle]}</span>
                  <button className="btn small" onClick={() => setPasswortDialog(true)}>Passwort ändern</button>
                  <button className="btn small" onClick={async () => { await api.abmelden(); laden(); }}>Abmelden</button>
                  {passwortDialog && <PasswortAendernDialog onClose={() => setPasswortDialog(false)} />}
                </>
              )}
            </Titelzeile>
          )}
          <div className={`menueleiste${EINGEBETTET ? ' eingebettet-leiste' : ''}`}>
            <span className="menue-logo" aria-hidden>▦</span>
            <Menuezeile menues={[
              { titel: 'Projekt', punkte: [
                darfBearbeiten(benutzer) && { text: 'Neues Projekt', onClick: () => void neuesProjekt() },
                { text: 'Öffnen', onClick: () => setOeffnenDialog(true) },
                { text: 'Schließen', gesperrt: true },
                { text: 'Projektverwaltung', trenner: true, onClick: () => setSeite({ typ: 'start', tab: 'lv' }) },
                { text: 'Projektstadien', trenner: true, unter: [
                  darfBearbeiten(benutzer) && { text: 'Neues Bauvorhaben anlegen', onClick: () => { setSeite({ typ: 'start', tab: 'lv' }); startAktion('neues-projekt'); } },
                  { text: 'Projektstadien verwalten', onClick: () => setSeite({ typ: 'start', tab: 'lv' }) },
                ] },
                { text: 'Leistungsbücher', trenner: true, onClick: () => setSeite({ typ: 'start', tab: 'lb' }) },
              ] },
              darfBearbeiten(benutzer) && { titel: 'Datenaustausch', punkte: [
                { text: 'ÖNORM A 2063', unter: [
                  { text: 'LV einlesen (ONLV)', onClick: () => { setSeite({ typ: 'start', tab: 'lv' }); startAktion('einlesen'); } },
                  { text: 'LB einlesen (ONLB)', onClick: () => { setSeite({ typ: 'start', tab: 'lb' }); startAktion('einlesen'); } },
                ] },
                { text: 'GAEB / Excel einlesen', onClick: () => { setSeite({ typ: 'start', tab: 'lv' }); startAktion('einlesen'); } },
              ] },
              { titel: 'Auswerten', punkte: [
                { text: 'Angebotsbuch', onClick: () => setSeite({ typ: 'angebotsbuch' }) },
                { text: 'Haftbriefe', onClick: () => setSeite({ typ: 'haftbriefe' }) },
              ] },
              { titel: 'Verwalten', punkte: [
                { text: 'Stammdaten', onClick: () => setSeite({ typ: 'stammdaten' }) },
                benutzer?.rolle === 'admin' && status.anmeldungAktiv && { text: 'Benutzer', onClick: () => setSeite({ typ: 'benutzer' }) },
                !EINGEBETTET && { text: 'Schnittstellen', onClick: () => setSeite({ typ: 'schnittstellen' }) },
              ] },
              { titel: '?', punkte: [
                { text: 'Info …', onClick: () => alert('Ausschreibung – Ausschreibung, Vergabe und Abrechnung nach ÖNORM A 2063') },
              ] },
            ]} />
            <span className="spacer" />
            {EINGEBETTET && pmFehler && <span className="error small">{pmFehler}</span>}
          </div>
          </header>
          <div className="mit-leiste">
          <Aufgabenleiste schluessel="start" gruppen={startLeiste({
            seite, auswahl, auftragZu, benutzer, anmeldungAktiv: status.anmeldungAktiv,
            setSeite: (s) => setSeite(s as Seite), neuesProjekt: () => void neuesProjekt(), oeffnen: (start?: string) => setOeffnenDialog(start ?? true),
            abmelden: status.anmeldungAktiv ? async () => { await api.abmelden(); laden(); } : undefined,
          })} />
          <div className="leiste-inhalt">
          {seite.typ === 'benutzer' ? (
            <Benutzerverwaltung />
          ) : seite.typ === 'haftbriefe' ? (
            <Haftbriefe onOpen={(id) => setSeite({ typ: 'lv', id })} />
          ) : seite.typ === 'angebotsbuch' ? (
            <Angebotsbuch onOpen={(id) => setSeite({ typ: 'lv', id })} />
          ) : seite.typ === 'stammdaten' ? (
            <Stammdaten />
          ) : seite.typ === 'schnittstellen' ? (
            <Schnittstellen anmeldungAktiv={status.anmeldungAktiv} />
          ) : seite.typ === 'projekt' ? (
            <>
              {seite.modul === 'kosten' && <Kosten projektId={seite.projektId} onClose={() => setSeite({ typ: 'start', tab: 'lv' })} onOpen={(id) => setSeite({ typ: 'lv', id })} />}
              {seite.modul === 'partner' && <PartnerSeite key={seite.projektId} projektId={seite.projektId} onClose={() => setSeite({ typ: 'start', tab: 'lv' })} />}
              {seite.modul === 'konto' && <ProjektkontoSeite key={seite.projektId} projektId={seite.projektId} onClose={() => setSeite({ typ: 'start', tab: 'lv' })} onOpen={(id) => setSeite({ typ: 'lv', id })} />}
              {seite.modul === 'bautagebuch' && <BautagebuchSeite key={seite.projektId} projektId={seite.projektId} onClose={() => setSeite({ typ: 'start', tab: 'lv' })} />}
            </>
          ) : seite.typ === 'start' && seite.tab === 'willkommen' ? (
            <Willkommen darf={darfBearbeiten(benutzer)} onNeu={() => void neuesProjekt()} onOeffnen={() => setOeffnenDialog(true)} onVerwaltung={() => setSeite({ typ: 'start', tab: 'lv' })} />
          ) : (
            <Startseite key={`${seite.tab}-${festesProjekt ?? ''}`} tab={seite.tab === 'lb' ? 'lb' : 'lv'} auswahl={auswahl?.id} onAuswahl={setAuswahl} festesProjekt={festesProjekt ?? undefined} onOpen={(id) => setSeite({ typ: 'lv', id })} onModul={(projektId, modul) => setSeite({ typ: 'projekt', projektId, modul })} />
          )}
          </div>
          </div>
        </div>
      )}
      {neuDialog && <NeuesProjektDialog projektId={(() => { const f = localStorage.getItem('ausschreibung.projektfilter'); return f && f !== '-' ? f : undefined; })()}
        onClose={() => setNeuDialog(false)} onAngelegt={(id) => { setNeuDialog(false); setSeite({ typ: 'lv', id, start: 'projektdaten' }); }} />}
      {oeffnenDialog && <ProjektOeffnenDialog onClose={() => setOeffnenDialog(false)} onOeffnen={(id) => { const start = typeof oeffnenDialog === 'string' ? oeffnenDialog : undefined; setOeffnenDialog(false); setSeite({ typ: 'lv', id, start }); }} />}
    </BenutzerContext.Provider>
  );
}

const FENSTER_TITEL: Record<string, string> = {
  lv: 'Projektverwaltung', lb: 'Leistungsbücher', benutzer: 'Benutzerverwaltung', schnittstellen: 'Schnittstellen', stammdaten: 'Stammdaten',
  angebotsbuch: 'Angebotsbuch', haftbriefe: 'Haftbriefe', projekt: 'Projekt', mobil: 'Aufmaß mobil',
};

/**
 * Aufgabenleiste der Projektverwaltung: dieselben Gruppen und Einträge wie im geöffneten Projekt
 * (Ausschreiben, Abrechnen, Verwalten, Verknüpfen). Befehle, die ein Projekt brauchen, öffnen das
 * markierte LV gleich in der gewählten Ansicht.
 */
function startLeiste({ seite, auswahl, auftragZu, benutzer, anmeldungAktiv, setSeite, abmelden, neuesProjekt, oeffnen }: {
  seite: Seite; auswahl: LvSummary | null; auftragZu: LvSummary | null; benutzer: Benutzer | null; anmeldungAktiv: boolean;
  setSeite: (s: Seite) => void; abmelden?: () => void; neuesProjekt: () => void; oeffnen: (start?: string) => void;
}) {
  const darf = darfBearbeiten(benutzer);
  const ohne = 'Projekt wählen und öffnen (oder vorher in der Projektverwaltung markieren)';
  const lvEin = (id: string, text: string, start: string, art?: LvSummary['art'], titel?: string): LeistenEintrag => {
    // Abrechnen bei markiertem Ausschreibungs-LV: das Auftrags-LV desselben Bauvorhabens öffnen
    const ziel = auswahl && art === 'angebots-lv' && auswahl.art !== art && auftragZu ? auftragZu : auswahl;
    // ohne Auftrags-LV: das Ausschreibungs-LV öffnet „Abrechnen“ mit Hinweis und „Auftrags-LV erstellen“
    const passt = !!ziel && (!art || ziel.art === art || (art === 'angebots-lv' && ziel.art === 'ausschreibungs-lv' && start !== 'onre'));
    // ohne markiertes LV: Projekt wählen und den Eintrag darin ausführen
    if (!auswahl) return { id, text, gesperrt: false, titel: ohne, onClick: () => oeffnen(start) };
    return {
      id, text, gesperrt: !passt,
      titel: !auswahl ? ohne
        : ziel !== auswahl && ziel ? `Öffnet das Auftrags-LV ${ziel.lvCode ?? ''} ${ziel.lvBezeichnung ?? ''} dieses Bauvorhabens`.replace(/\s+/g, ' ')
        : art === 'angebots-lv' && ziel?.art === 'ausschreibungs-lv' && passt ? 'Abgerechnet wird im Auftrags-LV: öffnet das LV mit „Auftrags-LV erstellen“'
        : !passt ? (art === 'angebots-lv'
          ? 'Abgerechnet wird im Auftrags-/Angebots-LV: im Ausschreibungs-LV unter Vergabe „Auftrags-LV erstellen“ oder ein Angebots-LV einlesen und markieren'
          : 'Nur bei Ausschreibungs-LV')
        : titel,
      onClick: () => ziel && setSeite({ typ: 'lv', id: ziel.id, start }),
    };
  };
  const ein = (id: string, text: string, onClick: () => void, aktiv = false, titel?: string, gesperrt = false): LeistenEintrag => ({ id, text, onClick, aktiv, titel, gesperrt });
  const start = (a: StartAktion, tab: StartTab = 'lv') => () => { setSeite({ typ: 'start', tab }); startAktion(a); };
  const istStart = seite.typ === 'start';
  return [
    { id: 'ausschreiben', titel: 'Ausschreiben', symbol: '▤', eintraege: [
      lvEin('quick-ausschreiben', 'Quick Info', 'quick-ausschreiben'),
      lvEin('projektdaten', 'Allgemeine Projektdaten', 'projektdaten'),
      lvEin('ausschreibung', 'Ausschreibung', 'ausschreibung'),
      lvEin('tabelle', 'LV bearbeiten', 'tabelle'),
      lvEin('prognose', 'Prognosemenge erfassen', 'prognose'),
      lvEin('drucken', 'LV drucken', 'drucken'),
      lvEin('preisvergleich', 'Preisvergleich bearbeiten', 'preisvergleich', 'ausschreibungs-lv'),
      lvEin('preisspiegel', 'Preisvergleich drucken', 'preisspiegel', 'ausschreibungs-lv'),
      lvEin('ps-grund', 'Grundeinstellungen Preisvergleich', 'ps-grund', 'ausschreibungs-lv'),
    ] },
    { id: 'abrechnen', titel: 'Abrechnen', symbol: '▮', eintraege: [
      lvEin('quick-abrechnen', 'Quick Info', 'quick-abrechnen', 'angebots-lv'),
      lvEin('verzeichnis', 'Aufmaßblattverzeichnis', 'verzeichnis', 'angebots-lv'),
      lvEin('blaetter', 'AMBL bearbeiten', 'blaetter', 'angebots-lv'),
      lvEin('korrigieren', 'AMBL korrigieren', 'korrigieren', 'angebots-lv'),
      lvEin('ambl-druck', 'AMBL drucken', 'ambl-druck', 'angebots-lv'),
      lvEin('summenblatt', 'Summenblatt drucken', 'summenblatt', 'angebots-lv'),
      lvEin('rechnung-druck', 'Rechnung drucken', 'rechnung-druck', 'angebots-lv'),
    ] },
    { id: 'verwalten', titel: 'Verwalten', symbol: 'T', eintraege: [
      lvEin('quick-verwalten', 'Quick Info', 'quick-verwalten'),
      ein('lv', 'Projektverwaltung', () => setSeite({ typ: 'start', tab: 'lv' }), istStart && seite.tab === 'lv', 'Projekte und Leistungsverzeichnisse'),
      ein('oeffnen', 'Projekt öffnen', () => oeffnen(), false, 'Bestehendes Projekt auswählen und öffnen'),
      ein('exit', 'Programmende Exit', () => { if (abmelden) { if (confirm('Abmelden und Programm beenden?')) abmelden(); } else window.close(); }, false, abmelden ? 'Abmelden' : 'Fenster schließen'),
      ...(darf ? [
        ein('lb-einlesen', 'A2063 LB einlesen', start('einlesen', 'lb'), false, 'Standardisierte Leistungsbeschreibung (ONLB) einlesen'),
        ein('einlesen', 'A2063 LV einlesen', start('einlesen'), false, 'ONLV einlesen; GAEB und Excel werden ebenfalls erkannt'),
      ] : []),
      lvEin('onlv', 'A2063 LV erstellen', 'onlv'),
      lvEin('onre', 'A2063 AR/RE erstellen', 'onre', 'angebots-lv'),
      ...(darf ? [
        ein('neues-lv', 'Neues Projekt anlegen', neuesProjekt, false, 'Neues Leistungsverzeichnis mit Allgemeinen Projektdaten'),
        ein('neues-projekt', 'Neues Bauvorhaben anlegen', start('neues-projekt'), false, 'Bauvorhaben fasst die Projektstadien (Ausschreibung, Angebot, Abrechnung) zusammen'),
      ] : []),
      ein('lb', 'Leistungsbücher', () => setSeite({ typ: 'start', tab: 'lb' }), istStart && seite.tab === 'lb'),
      ein('angebotsbuch', 'Angebotsbuch', () => setSeite({ typ: 'angebotsbuch' }), seite.typ === 'angebotsbuch'),
      ein('haftbriefe', 'Haftbriefe', () => setSeite({ typ: 'haftbriefe' }), seite.typ === 'haftbriefe'),
      ein('stammdaten', 'Stammdaten', () => setSeite({ typ: 'stammdaten' }), seite.typ === 'stammdaten'),
      ...(benutzer?.rolle === 'admin' && anmeldungAktiv ? [ein('benutzer', 'Benutzer', () => setSeite({ typ: 'benutzer' }), seite.typ === 'benutzer')] : []),
      ...(!EINGEBETTET ? [ein('schnittstellen', 'Schnittstellen', () => setSeite({ typ: 'schnittstellen' }), seite.typ === 'schnittstellen')] : []),
      ...(seite.typ === 'projekt' ? (Object.keys(PROJEKT_MODUL_TITEL) as ProjektModulSeite[]).map((m) => ein(m, PROJEKT_MODUL_TITEL[m], () => setSeite({ ...seite, modul: m }), seite.modul === m)) : []),
    ] },
    { id: 'verknuepfen', titel: 'Verknüpfen', symbol: '↱', eintraege: [
      ein('links', 'Diverse Internetlinks', () => window.dispatchEvent(new CustomEvent('ausschreibung:adressliste', { detail: { art: 'internet' } })), false, 'Eigene Internetadressen verwalten und aufrufen'),
      ein('mails', 'Diverse E-Mailadressen', () => window.dispatchEvent(new CustomEvent('ausschreibung:adressliste', { detail: { art: 'email' } })), false, 'Eigene E-Mail-Adressen verwalten, Nachricht erstellen'),
      ein('docx', 'Externe Textverarbeitung', () => auswahl && window.open(api.exportUrl(auswahl.id, 'docx'), '_blank'), false, auswahl ? 'LV als Word-Datei öffnen' : ohne, !auswahl),
      ein('xlsx', 'Externe Tabellenkalkulation', () => auswahl && window.open(api.exportUrl(auswahl.id, 'xlsx'), '_blank'), false, auswahl ? 'LV als Excel-Datei öffnen' : ohne, !auswahl),
    ] },
  ];
}

export const ROLLEN_TEXT = { admin: 'Administrator', bearbeiter: 'Bearbeiter', leser: 'Leser' } as const;

/** '' = alle, '-' = ohne Projekt, sonst Projekt-ID */
type ProjektFilter = string;
type StartAktion = 'neues-projekt' | 'einlesen' | 'neues-lv';
/** Startseiten-Befehl auslösen; wartet kurz, falls die Startseite erst angezeigt wird */
const startAktion = (a: StartAktion) => setTimeout(() => window.dispatchEvent(new CustomEvent('ausschreibung:start', { detail: a })), 60);

function Startseite({ tab, festesProjekt, auswahl, onAuswahl, onOpen, onModul }: { tab: 'lv' | 'lb'; festesProjekt?: string; auswahl?: string; onAuswahl: (l: LvSummary | null) => void; onOpen: (id: string) => void; onModul: (projektId: string, modul: ProjektModulSeite) => void }) {
  const benutzer = useBenutzer();
  const [lvs, setLvs] = useState<LvSummary[] | null>(null);
  const [projekte, setProjekte] = useState<Projekt[]>([]);
  const [filter, setFilterState] = useState<ProjektFilter>(() => festesProjekt ?? localStorage.getItem('ausschreibung.projektfilter') ?? '');
  const [projektDialog, setProjektDialog] = useState<Projekt | 'neu' | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lb = tab === 'lb';
  const darf = darfBearbeiten(benutzer);
  const projektAktiv = filter && filter !== '-' ? projekte.find((p) => p.id === filter) : undefined;

  const setFilter = (f: ProjektFilter) => { setFilterState(f); localStorage.setItem('ausschreibung.projektfilter', f); };
  const dateiRef = useRef<HTMLInputElement>(null);
  // Befehle aus Aufgabenleiste und Menü („Neues Projekt anlegen“, „LV einlesen“ …)
  useEffect(() => {
    const h = (e: Event) => {
      const a = (e as CustomEvent<StartAktion>).detail;
      if (a === 'neues-projekt') setProjektDialog('neu');
      else if (a === 'einlesen') dateiRef.current?.click();
      else if (a === 'neues-lv' && !lb) void onNeu();
    };
    window.addEventListener('ausschreibung:start', h);
    return () => window.removeEventListener('ausschreibung:start', h);
  });
  const ladeProjekte = () => api.projekte().then((ps) => {
    setProjekte(ps);
    if (filter && filter !== '-' && !ps.some((p) => p.id === filter)) setFilter('');
  }).catch(() => {});
  const reload = () =>
    api.list(lb ? 'leistungsbuch' : undefined, lb || !filter ? undefined : filter === '-' ? '' : filter)
      .then((l) => {
        setLvs(l);
        // wie im Original ist immer ein Projekt markiert: zuletzt markiertes behalten, sonst das erste
        if (!lb) onAuswahl(l.find((x) => x.id === auswahl) ?? l[0] ?? null);
      }).catch((e) => setFehler(e.message));
  useEffect(() => { ladeProjekte(); }, []);
  useEffect(() => { reload(); }, [tab, filter]);

  const onImport = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setFehler(null);
    try {
      const s = await api.importFile(files[0]!, projektAktiv?.id);
      if (s.lv.art === 'leistungsbuch') { if (lb) reload(); else alert('Leistungsbuch importiert. Sie finden es unter „Leistungsbücher“.'); }
      else onOpen(s.lv.id);
    } catch (e) {
      // Netzwerkfehler („Load failed“, „Failed to fetch“): Verbindung abgebrochen, meist Server neu gestartet
      setFehler(e instanceof TypeError
        ? `Die Verbindung zum Server ist beim Einlesen abgebrochen (${e.message}). Bitte erneut versuchen; tritt der Fehler wieder auf, das Protokoll des Containers prüfen (z.B. zu wenig Arbeitsspeicher).`
        : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onNeu = async () => {
    const s = await api.create({ lvCode: '01', vorhaben: projektAktiv?.name ?? 'Neues Bauvorhaben', lvBezeichnung: 'Neues LV', projektId: projektAktiv?.id });
    onOpen(s.lv.id);
  };

  const projektName = (id?: string) => {
    const p = id ? projekte.find((x) => x.id === id) : undefined;
    return p ? `${p.nummer ? `${p.nummer} ` : ''}${p.name}` : '';
  };

  const tabelle = (
    <div className="start-content">
      {darf && (
        <div className="actions">
          <label className="btn primary">
            {busy ? 'Importiere …' : lb ? 'Leistungsbuch importieren (ONLB / ZIP)' : 'Datei importieren (ONLV / ONLB / GAEB)'}
            <input ref={dateiRef} type="file" accept=".onlv,.onlb,.onre,.zip,.xml,.x81,.x82,.x83,.x84,.x85,.x86,.d81,.d83,.d84,.d86,.p83,.p84,.xlsx,.csv" hidden onChange={(e) => onImport(e.target.files)} />
          </label>
          {!lb && <button className="btn" onClick={onNeu}>Neues LV</button>}
          {!lb && projektAktiv && <span className="muted">Neue und importierte LVs werden dem Projekt „{projektAktiv.name}“ zugeordnet.</span>}
        </div>
      )}
      {lb && <p className="muted">Standardisierte Leistungsbeschreibungen (z.B. LB-HB) erhalten Sie kostenlos als ONLB beim zuständigen Bundesministerium. Aus einem Leistungsbuch übernehmen Sie Positionen im LV-Editor über „Aus Leistungsbuch“. Eigene Leistungsbücher erstellen Sie im LV-Editor über „Export → Als eigenes Leistungsbuch speichern“.</p>}
      {projektAktiv && !lb && (projektAktiv.bauherr || projektAktiv.ort || projektAktiv.beschreibung) && (
        <p className="muted">{[projektAktiv.bauherr && `Bauherr: ${projektAktiv.bauherr}`, projektAktiv.ort && `Ort: ${projektAktiv.ort}`, projektAktiv.beschreibung].filter(Boolean).join(' · ')}</p>
      )}
      {fehler && <div className="error">{fehler}</div>}
      <table className="grid">
        <thead>
          <tr><th>{lb ? 'Kennung' : 'LV'}</th><th>{lb ? 'Version' : 'Vorhaben'}</th><th>Bezeichnung</th>{!lb && !filter && <th>Projekt</th>}<th>Quelle</th><th>Geändert</th><th /></tr>
        </thead>
        <tbody>
          {lvs?.map((l) => (
            <tr key={l.id} className={`clickable${!lb && auswahl === l.id ? ' sel' : ''}`} onClick={() => !lb && onAuswahl(l)} onDoubleClick={() => onOpen(l.id)}>
              <td>{l.lvCode}</td>
              <td>{l.vorhaben}</td>
              <td>{l.lvBezeichnung}</td>
              {!lb && !filter && <td className="muted">{projektName(l.projektId)}</td>}
              <td className="muted">{l.quelle}</td>
              <td className="muted">{new Date(l.geaendertAm).toLocaleString('de-AT')}{l.geaendertVon ? ` · ${l.geaendertVon}` : ''}</td>
              <td className="nowrap">
                <button className="btn small" onClick={() => onOpen(l.id)}>Öffnen</button>{' '}
                {darf && (
                  <button className="btn small danger" onClick={async () => { if (confirm(`${lb ? 'Leistungsbuch' : 'LV'} löschen?`)) { await api.remove(l.id); reload(); } }}>Löschen</button>
                )}
              </td>
            </tr>
          ))}
          {lvs?.length === 0 && (
            <tr><td colSpan={7} className="muted">{lb ? 'Noch keine Leistungsbücher importiert.' : filter ? 'Keine Leistungsverzeichnisse in dieser Auswahl.' : 'Noch keine Leistungsverzeichnisse. Importieren Sie eine ONLV-Datei oder legen Sie ein neues LV an.'}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );

  if (lb) return <main className="start-main">{tabelle}</main>;

  // Eingebettet mit festem Projekt: nur dessen LVs und Module, ohne Projektliste
  if (festesProjekt && projektAktiv) {
    return (
      <main className="start-main">
        <div className="row center">
          <strong>{projektAktiv.nummer ? `${projektAktiv.nummer} ` : ''}{projektAktiv.name}</strong>
          {(Object.keys(PROJEKT_MODUL_TITEL) as ProjektModulSeite[]).map((m) => <button key={m} className="btn small" onClick={() => onModul(projektAktiv.id, m)}>{PROJEKT_MODUL_TITEL[m]}</button>)}
        </div>
        {tabelle}
      </main>
    );
  }

  return (
    <main className="start-main with-sidebar">
      <aside className="projekte">
        <div className="projekte-title">Bauvorhaben (Projektstadien)</div>
        <div className={`pnode ${filter === '' ? 'sel' : ''}`} onClick={() => setFilter('')}>Alle Leistungsverzeichnisse</div>
        <div className={`pnode ${filter === '-' ? 'sel' : ''}`} onClick={() => setFilter('-')}>Ohne Projekt</div>
        {projekte.map((p) => (
          <div key={p.id} className={`pnode ${filter === p.id ? 'sel' : ''}`} onClick={() => setFilter(p.id)} onDoubleClick={() => darf && setProjektDialog(p)} title={darf ? 'Doppelklick zum Bearbeiten' : undefined}>
            {p.nummer && <span className="nr">{p.nummer}</span>} {p.name}
          </div>
        ))}
        {projektAktiv && !lb && (
          <div className="row pad-s">{(Object.keys(PROJEKT_MODUL_TITEL) as ProjektModulSeite[]).map((m) => <button key={m} className="btn small" onClick={() => onModul(projektAktiv.id, m)}>{PROJEKT_MODUL_TITEL[m]}</button>)}</div>
        )}
        {darf && (
          <div className="row pad-s">
            <button className="btn small" onClick={() => setProjektDialog('neu')}>+ Neues Bauvorhaben</button>
            {projektAktiv && <button className="btn small" onClick={() => setProjektDialog(projektAktiv)}>Bearbeiten</button>}
          </div>
        )}
      </aside>
      {tabelle}
      {projektDialog && (
        <ProjektDialog
          projekt={projektDialog === 'neu' ? undefined : projektDialog}
          onClose={() => setProjektDialog(null)}
          onSaved={async (p) => { setProjektDialog(null); await ladeProjekte(); if (p) setFilter(p.id); else { setFilter(''); reload(); } }}
        />
      )}
    </main>
  );
}

function ProjektDialog({ projekt, onClose, onSaved }: { projekt?: Projekt; onClose: () => void; onSaved: (p: Projekt | null) => void }) {
  const [d, setD] = useState<ProjektDaten>(projekt ?? { name: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const ich = useBenutzer();
  const [mandanten, setMandanten] = useState<Mandant[]>([]);
  const system = ich?.rolle === 'admin' && ich.mandantId === null;
  useEffect(() => { if (system) api.mandanten().then(setMandanten).catch(() => setMandanten([])); }, [system]);
  const feld = (k: 'nummer' | 'name' | 'bauherr' | 'ort', label: string, ph?: string) => (
    <label>{label}<input value={d[k] ?? ''} placeholder={ph} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></label>
  );
  const speichern = async () => {
    try {
      onSaved(projekt ? await api.projektAendern(projekt.id, d) : await api.projektAnlegen(d));
    } catch (e) { setFehler((e as Error).message); }
  };
  const loeschen = async () => {
    if (!projekt || !confirm(`Projekt „${projekt.name}“ löschen? Die Leistungsverzeichnisse bleiben erhalten (ohne Projekt).`)) return;
    await api.projektEntfernen(projekt.id);
    onSaved(null);
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small-modal">
        <header><strong>{projekt ? 'Bauvorhaben bearbeiten' : 'Neues Bauvorhaben'}</strong></header>
        <div className="pad form">
          <div className="row">{feld('nummer', 'Projektnummer', 'z.B. 2026-014')}{feld('name', 'Name *', 'z.B. Wohnhausanlage Linz')}</div>
          <div className="row">{feld('bauherr', 'Bauherr')}{feld('ort', 'Ort')}</div>
          <label>Beschreibung<textarea rows={3} value={d.beschreibung ?? ''} onChange={(e) => setD({ ...d, beschreibung: e.target.value })} /></label>
          {system && mandanten.length > 0 && (
            <label>Mandant
              <select value={d.mandantId ?? ''} onChange={(e) => setD({ ...d, mandantId: e.target.value || null })}>
                <option value="">kein Mandant (nur Systembenutzer)</option>
                {mandanten.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
          {fehler && <div className="error">{fehler}</div>}
        </div>
        <footer>
          {projekt && <button className="btn danger" onClick={loeschen}>Projekt löschen</button>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Abbrechen</button>
          <button className="btn primary" onClick={speichern}>Speichern</button>
        </footer>
      </div>
    </div>
  );
}
