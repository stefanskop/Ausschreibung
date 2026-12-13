# Ausschreibung testen – Anleitung für Windows

Diese Anleitung braucht keine Programmierkenntnisse. Sie dauert beim ersten Mal etwa 10 Minuten.

## 1. Node.js installieren (einmalig)

1. Öffnen Sie <https://nodejs.org/de/download>.
2. Laden Sie die Version **„LTS“** für Windows herunter (Windows Installer, `.msi`).
3. Installer starten und mit **Weiter** durchklicken (alle Voreinstellungen passen).

## 2. Programm herunterladen

1. Öffnen Sie <https://github.com/stefanskop/Ausschreibung>.
2. Klicken Sie auf den grünen Knopf **„Code“** → **„Download ZIP“**.
3. Die ZIP-Datei im Explorer mit der rechten Maustaste → **„Alle extrahieren …“**,
   z.B. nach `C:\Ausschreibung`.

## 3. Starten

1. Im entpackten Ordner **`start.bat`** doppelklicken.
   - Falls Windows „Der Computer wurde durch Windows geschützt“ meldet:
     **„Weitere Informationen“** → **„Trotzdem ausführen“**.
2. Ein schwarzes Fenster öffnet sich. Beim **ersten Start** werden die Programmteile aus dem
   Internet geladen (einige Minuten). Danach öffnet sich der Browser mit dem Programm
   unter <http://localhost:3000>.
3. **Das schwarze Fenster offen lassen**, solange Sie arbeiten. Schließen Sie es, um das Programm zu beenden.

Ihre Daten liegen im Unterordner `daten` des Programmordners. Bei einer neuen Version
kopieren Sie diesen Ordner in den neuen Programmordner.

### Mit mehreren Personen testen

Statt `start.bat` die Datei **`start-mehrbenutzer.bat`** starten. Beim ersten Aufruf legen Sie
im Browser das Administrator-Konto an und unter „Benutzer“ weitere Konten. Das Fenster zeigt
die Adresse (z.B. `http://192.168.1.20:3000`), unter der Kolleginnen und Kollegen im selben
Netzwerk das Programm erreichen. Die Windows-Firewall fragt beim ersten Start, ob der Zugriff
erlaubt werden soll: für **private Netzwerke** erlauben.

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

- **„Node.js ist nicht installiert“**: Schritt 1 ausführen, danach `start.bat` erneut doppelklicken.
- **Fehler beim ersten Start**: Internetverbindung prüfen und `start.bat` erneut starten.
- **„Port 3000 belegt“** (`EADDRINUSE`): Das Programm läuft schon in einem anderen Fenster –
  dieses schließen oder einfach <http://localhost:3000> im Browser öffnen.
- Bitte schicken Sie bei Problemen ein Foto/Screenshot des schwarzen Fensters.
