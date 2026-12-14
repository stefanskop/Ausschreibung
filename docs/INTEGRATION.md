# Anbindung an das Projektmanagement

Die Ausschreibung kann eigenständig laufen oder in ein anderes Programm eingebunden werden,
insbesondere in das Projektmanagement (`stefanskop/projektmanagement`). Diese Anleitung
beschreibt beide Seiten: was die Ausschreibung anbietet und was im Projektmanagement dafür
ergänzt wird.

| Baustein | Wofür |
|---|---|
| **Gemeinsame Anmeldung** | Wer im Projektmanagement angemeldet ist, ist es auch in der Ausschreibung. Administratoren bleiben Administratoren. |
| **Einbetten als Projekt-Reiter** | Die Ausschreibung erscheint wie die Kostenverfolgung als Reiter im Projekt und zeigt nur dessen LVs. |
| **Externe Projekt-ID** | Projekte werden über die ID des Projektmanagements verknüpft und bei Bedarf automatisch angelegt. |
| **Firmen** | Firmen und Kontakte des Projektmanagements stehen in der Vergabe (Bieter) und bei den Projektpartnern zur Auswahl. |
| **Webhooks** | Die Ausschreibung meldet Ereignisse, z.B. einen erteilten Auftrag mit Auftragnehmer und Auftragssumme. |
| **API-Schlüssel + OpenAPI** | Andere Programme lesen und schreiben über die dokumentierte Schnittstelle (`/api/docs`). |

## 1. Betrieb auf der Synology

Die Vorlage liegt unter [`deploy/docker-compose.yml`](../deploy/docker-compose.yml): Container Manager →
Projekt → Erstellen → Datei einfügen, die Platzhalter `HIER-…` ersetzen. Vorher im Projektordner die
Unterordner `data` und `db` anlegen (File Station), der Container Manager legt sie nicht selbst an. Das Image
`ghcr.io/stefanskop/ausschreibung` wird bei jeder Änderung auf `main` automatisch gebaut.

> Beim ersten Bau ist das Paket auf GitHub privat. Unter *Packages → ausschreibung → Package settings*
> die Sichtbarkeit auf „Public“ stellen, sonst muss sich die NAS bei ghcr.io anmelden.

Die Ausschreibung nutzt dort eine eigene kleine PostgreSQL-Datenbank (Container `ausschreibung-db`).
Speicherbedarf im Alltag etwa 100 MB für das Programm und 40 MB für die Datenbank. Beim Einlesen
großer IFC-Modelle kurzzeitig bis etwa 400 MB, deshalb `mem_limit: 512m`.

| Variable | Bedeutung |
|---|---|
| `DATABASE_URL` | PostgreSQL-Verbindung. Ohne Angabe wird eine eingebettete Datenbank verwendet (braucht aber rund 500 MB Speicher, für die NAS nicht empfohlen). |
| `PM_URL` | Adresse, unter der die Ausschreibung das Projektmanagement **vom Container aus** erreicht, z.B. `http://protokollwesen:8080`. |
| `PM_ORIGIN` | Adresse(n), unter der das Projektmanagement **im Browser** geöffnet wird, z.B. `http://192.168.1.10:8080, https://pm.firma.at`. Nur diese Seiten dürfen die Ausschreibung einbetten und ihr die Anmeldung übergeben. |
| `EINBETTEN_ERLAUBT` | Weitere Seiten, die die Oberfläche einbetten dürfen (ohne Anmeldung). |
| `COOKIE_SAMESITE` | `lax` (Standard). Nur wenn Projektmanagement und Ausschreibung unter **verschiedenen Domains** laufen: `none` (setzt HTTPS voraus). Gleicher Rechner mit anderem Port ist dieselbe „Site“ und braucht das nicht. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORT` | Optional: erster Administrator ohne Projektmanagement. |

## 2. Gemeinsame Anmeldung

Das Projektmanagement übergibt sein Anmelde-Token (`pw.token`) an die Ausschreibung. Diese prüft es
**beim Projektmanagement** über `GET /api/me` und übernimmt Name, E-Mail und Rolle:

* `admin` im Projektmanagement → Administrator, sonst Bearbeiter
* Benutzer, die im Projektmanagement deaktiviert sind oder die Zwei-Faktor-Einrichtung noch nicht abgeschlossen haben, werden abgewiesen
* Benutzer, die in der Ausschreibung gesperrt wurden, bleiben gesperrt

Das Token bleibt nur im Arbeitsspeicher der Ausschreibung (für den Abruf der Firmen) und wird
beim Abmelden verworfen. Direkt über die Schnittstelle: `POST /api/auth/pm` mit `{ "token": "…" }`.

## 3. Einbetten als Projekt-Reiter

Die Ausschreibung wird mit `?einbetten=1` geladen. Dann fehlt die eigene Kopfzeile, und bei geöffnetem
Projekt werden nur dessen LVs und Module angezeigt. Die Abstimmung läuft über `postMessage`:

| Richtung | Nachricht | Inhalt |
|---|---|---|
| Ausschreibung → PM | `{ type: 'asp-ready' }` | Oberfläche ist gestartet |
| PM → Ausschreibung | `{ type: 'asp-token', token }` | Anmelde-Token des Projektmanagements |
| PM → Ausschreibung | `{ type: 'asp-open', projekt: { id, number, name, address, clientName } }` | Projekt öffnen; wird bei Bedarf angelegt bzw. Stammdaten aktualisiert |
| Ausschreibung → PM | `{ type: 'asp-opened', pid, projektId }` | Projekt ist geöffnet (`pid` = ID im PM) |

Ohne Nachrichten geht es auch per Adresse: `?einbetten=1&pm-projekt=<id>&nummer=…&name=…&ort=…&bauherr=…`.

Vorschlag für das Projektmanagement, nach dem Muster der Kostenverfolgung (`client/src/pages/Kosten.tsx`):

```tsx
// client/src/pages/Ausschreibung.tsx – Reiter „07 Ausschreibung“
const ASP = import.meta.env.VITE_AUSSCHREIBUNG_URL ?? `${location.protocol}//${location.hostname}:8090`;

export function AusschreibungHost() {
  const { pid } = useParams();
  const { projects } = useProjects();
  const project = projects.find((p) => p.id === pid);
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== new URL(ASP).origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'asp-ready') {
        frame.current!.contentWindow!.postMessage({ type: 'asp-token', token: getToken() }, ASP);
        setReady(true);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    if (!ready || !project) return;
    const { id, number, name, address, clientName } = project;
    frame.current?.contentWindow?.postMessage({ type: 'asp-open', projekt: { id, number, name, address, clientName } }, ASP);
  }, [ready, project?.id]);

  return <iframe ref={frame} className="kosten-frame on" title="Ausschreibung" src={`${ASP}/?einbetten=1`} />;
}
```

Wichtig: das Token nur an die Adresse der Ausschreibung schicken (zweites Argument von `postMessage`),
nie an `'*'`.

## 4. Schnittstelle für andere Programme

Die vollständige, interaktive Beschreibung liefert die Ausschreibung selbst unter **`/api/docs`**
(OpenAPI 3: `/api/openapi.json`, z.B. für Code-Generatoren).

**Anmeldung:** In der Oberfläche unter *Schnittstellen → API-Schlüssel* einen Schlüssel anlegen und bei
jeder Anfrage mitschicken: `Authorization: Bearer asp_…` (oder `X-API-Key: asp_…`). Ein Schlüssel hat
höchstens die Rechte seines Benutzers und kann jederzeit widerrufen werden.

**Wichtige Aufrufe:**

| Aufruf | Zweck |
|---|---|
| `PUT /api/projekte/extern/{externeId}` | Projekt zur ID des Projektmanagements anlegen oder aktualisieren (beliebig oft aufrufbar) |
| `GET /api/projekte?externeId=…` | Projekt zur externen ID finden |
| `GET /api/lvs?projekt={id}` | LVs eines Projekts |
| `POST /api/lvs` mit `externeId` | LV anlegen und mit einer eigenen ID verknüpfen |
| `POST /api/lvs/import?dateiname=…&projekt=…&externeId=…` | ONLV/ONLB/GAEB einlesen |
| `GET /api/lvs/{id}/export/{format}` | Export: `onlv`, `xlsx`, `pdf`, `docx`, `x83`, Preisspiegel … |
| `GET /api/projekte/{id}/kosten` | Kostenplan und Kostenverfolgung des Projekts |

## 5. Webhooks

Unter *Schnittstellen → Webhooks* (nur Administratoren) eine Adresse und die gewünschten Ereignisse
eintragen. Jede Nachricht ist ein `POST` mit JSON:

```json
{
  "id": "…",                      // eindeutig je Nachricht (Doppelzustellungen erkennen)
  "ereignis": "auftrag.erteilt",
  "zeitpunkt": "2026-12-13T10:15:00.000Z",
  "daten": {
    "lvId": "…", "ausschreibungId": "…", "projektId": "…",
    "projektExterneId": "PM-25031", "externeId": "…",
    "auftragnehmer": { "name": "Alpha Bau GmbH", "ort": "Graz", "email": "…" },
    "auftragssumme": "128450.00", "lvBezeichnung": "03 Baumeisterarbeiten", "kostengruppe": "2C"
  }
}
```

| Ereignis | Daten |
|---|---|
| `projekt.angelegt`, `projekt.geaendert`, `projekt.geloescht` | `projektId`, `externeId`, `nummer`, `name` |
| `lv.angelegt`, `lv.geaendert`, `lv.geloescht` | `lvId`, `art`, `projektId`, `externeId`, `version`, `von` |
| `auftrag.erteilt` | siehe oben |
| `bim.eingelesen` | `lvId`, `modellId`, `dateiname`, `anzahlElemente` |

Kopfzeilen: `X-Ausschreibung-Ereignis`, `X-Ausschreibung-Zustellung` (= `id`) und
`X-Ausschreibung-Signatur: sha256=<HMAC-SHA256 des Rohtexts mit dem Geheimnis>`. Antwortet der
Empfänger nicht mit 2xx, wird nach 2 und nach 10 Sekunden erneut zugestellt.

Signatur prüfen (Node.js):

```js
import { createHmac, timingSafeEqual } from 'node:crypto';
function signaturGueltig(rohtext, kopfzeile, geheimnis) {
  const soll = Buffer.from('sha256=' + createHmac('sha256', geheimnis).update(rohtext).digest('hex'));
  const ist = Buffer.from(kopfzeile ?? '');
  return soll.length === ist.length && timingSafeEqual(soll, ist);
}
```

Vorschlag für das Projektmanagement: einen Empfänger `POST /api/hooks/ausschreibung` anlegen, der bei
`auftrag.erteilt` in der Kostenverfolgung des Projekts (`projektExterneId`) einen Auftrag mit
Auftragnehmer und Auftragssumme anlegt.
