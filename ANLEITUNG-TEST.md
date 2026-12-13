# Ausschreibung testen – Anleitung für Windows

Diese Anleitung braucht keine Programmierkenntnisse. Sie dauert beim ersten Mal etwa 5 Minuten.

## 1. Node.js installieren (einmalig)

1. Öffnen Sie <https://nodejs.org/de/download>.
2. Laden Sie die Version **„LTS“** für Windows herunter (Windows Installer, `.msi`).
3. Installer starten und mit **Weiter** durchklicken (alle Voreinstellungen passen).

## 2. Programm herunterladen und entpacken

1. Laden Sie die Testversion herunter:
   <https://github.com/stefanskop/Ausschreibung/releases/latest/download/Ausschreibung.zip>
2. Im Explorer Rechtsklick auf `Ausschreibung.zip` → **„Alle extrahieren …“** → z. B. nach `C:\` entpacken.
   Es entsteht der Ordner `C:\Ausschreibung`.

   Wichtig: wirklich entpacken. Ein Doppelklick auf die ZIP-Datei zeigt nur den Inhalt an,
   von dort aus lässt sich das Programm nicht starten.

## 3. Starten

1. Öffnen Sie den Ordner `C:\Ausschreibung` (darin liegen `start.mjs`, `server.mjs`, `web` …).
2. Rechtsklick auf eine **freie Stelle** im Ordner → **„Im Terminal öffnen“**.
3. Eingeben und mit Enter bestätigen:

   ```
   node start.mjs
   ```

4. Nach wenigen Sekunden öffnet sich der Browser mit dem Programm (<http://localhost:3000>).
   **Das Terminal offen lassen**, solange Sie arbeiten. Zum Beenden das Terminal schließen.

Ihre Daten liegen im Unterordner `daten`. Bei einer neuen Version kopieren Sie diesen Ordner
in den neuen Programmordner.

### Mit mehreren Personen testen

Statt `node start.mjs` eingeben: `node start.mjs --mehrbenutzer`

Beim ersten Aufruf legen Sie im Browser das Administrator-Konto an und unter „Benutzer“ weitere
Konten. Das Terminal zeigt die Adresse (z. B. `http://192.168.1.20:3000`), unter der andere im
selben Netzwerk das Programm erreichen. Die Windows-Firewall fragt beim ersten Start, ob der
Zugriff erlaubt werden soll: für **private Netzwerke** erlauben.

## 4. Was Sie ausprobieren können

| Bereich | So geht's |
|---|---|
| LV einlesen | Startseite → **„Datei importieren (ONLV / ONLB)“** → Datei wählen |
| Leistungsbuch einlesen | Reiter **„Leistungsbücher“** → „Leistungsbuch importieren (ONLB / ZIP)“ |
| LV bearbeiten | LV öffnen → links Gliederung, Mitte Positionen, rechts Details und Langtext |
| Positionen aus Leistungsbuch | im LV **„Aus Leistungsbuch …“** (vorher ein `.onlb` importieren) |
| Mengenermittlung | Position wählen → **„Mengenermittlung“** → Rechenansatz wie `2*3,5*(0,25+0,1)` eingeben, Enter |
| Ausdrucke | im LV **„Export“** → ONLV, ONLB, Excel, PDF |
| Bieter und Angebote | Ausschreibungs-LV → Reiter **„Vergabe“** → Bieter anlegen → Angebots-ONLV oder Excel einlesen |
| Preisspiegel | im Reiter „Vergabe“; Ausdruck als Excel oder PDF (nach Positionen oder LG-Summen) |
| Auftrag | im Reiter „Vergabe“ → **„Auftrags-LV erstellen“** beim gewünschten Bieter |
| Abrechnung | Auftrags-LV → Reiter **„Abrechnung“** → „+ Teilrechnung“, Mengen eintragen oder über **∑** ein Ausmaß erfassen, PDF |
| Kosten & Budget | Startseite → „+ Neues Projekt“, links das Projekt wählen → **„Kosten & Budget“**; LVs in den „Projektdaten“ einer Kostengruppe zuordnen |

## Wenn etwas nicht klappt

- **„node“ wird nicht erkannt**: Node.js fehlt (Schritt 1). Danach ein **neues** Terminal öffnen.
- **„Im Terminal öffnen“ fehlt im Menü**: Startmenü → „Terminal“ öffnen und eingeben:
  `cd C:\Ausschreibung` (Enter), danach `node start.mjs` (Enter).
- **„Port 3000 belegt“** (`EADDRINUSE`): Das Programm läuft schon in einem anderen Fenster –
  dieses schließen oder einfach <http://localhost:3000> im Browser öffnen.
- Bitte schicken Sie bei Problemen einen Screenshot des Terminals.

## Für Entwickler: aus dem Quellcode starten

Repository herunterladen, im Ordner ein Terminal öffnen und `node scripts/start.mjs`
(bzw. `--mehrbenutzer`) eingeben. Das installiert die Abhängigkeiten mit pnpm und baut die
Oberfläche. Das fertige Paket entsteht mit `node scripts/paket.mjs` unter `paket/`.
