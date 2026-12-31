# LP · Bibliothek – Desktop

Eigenständiges Windows-Programm zur Seite [CommonGroundLabs/lp-bibliothek](https://github.com/CommonGroundLabs/lp-bibliothek):
dieselbe Oberfläche (Cover-Flow, Glas-Wand, Raster, Setlisten, Gig-Modus, Vorschauen …), aber als
eigenes Fenster **ohne Browser** – und mit einer deutschen Menüleiste für alles, was bisher nur per
Skript ging (Sync, Vorschauen, Trivia, Lücken, Update, Heimnetz-Freigabe).

Das Programm bringt seine eigene **Python-Laufzeit (3.14 + Pillow)** mit; auf dem Rechner des
Nutzers muss nichts installiert werden.

## Installieren

Fertige Installationsdateien: [Releases](https://github.com/CommonGroundLabs/lp-bibliothek-desktop/releases/latest)

| Datei | Ziel |
|---|---|
| `LP-Bibliothek-Setup-<Version>.exe` | Windows x64 |
| `LP-Bibliothek-Setup-<Version>-arm64.exe` | Windows on ARM (ARM64, nativ – z. B. Snapdragon-Notebooks) |

Installation pro Benutzer mit Desktop- und Startmenü-Verknüpfung. Auf Windows-ARM-Geräten läuft
auch die x64-Datei (über die x64-Emulation von Windows), die ARM64-Version ist dort aber schneller
und native. Alternativ der portable Ordner `dist/win-unpacked/` (x64) bzw.
`dist/win-arm64-unpacked/` (ARM64) → `LP Bibliothek.exe`.

Windows zeigt beim ersten Start einen SmartScreen-Hinweis (das Programm ist nicht signiert):
„Weitere Informationen“ → „Trotzdem ausführen“.

### Erster Start

Ohne Sammlung öffnet sich der bekannte Einrichtungsdialog: Discogs-Benutzername + Personal Access
Token eintragen und laden – oder „Erst mal Demo ansehen“. Danach läuft alles lokal.

**Vorhandene Sammlung vom Rechner übernehmen:** *Einstellungen → Bestehende Sammlung übernehmen …*
und den Ordner der bisherigen Installation wählen (enthält `app_server.py` und
`web/collection.json`). Kopiert werden Sammlung, Cover, Vorschauen, Trivia, Lücken und die `.env`
(Discogs-Zugang) – der Code bleibt, wo er ist. Alternativ *Einstellungen → Bibliotheksordner wählen …*,
um direkt in einem bestehenden Ordner zu arbeiten.

## Menü

![Synchronisationsmenü in der Desktop-App](docs/menue-synchronisation.jpg)

| Menü | Eintrag | Wirkung |
|---|---|---|
| **Datei** | Neu laden (Strg+R) | Seite neu laden |
| | Bibliotheksordner öffnen | öffnet den Datenordner im Explorer |
| | Protokoll anzeigen | eigenes Fenster mit Server- und Update-Protokoll (aktualisiert sich live) |
| **Synchronisation** | Sammlung aktualisieren | `sync.py` – holt neue/geänderte Alben von Discogs (Fortschritt im Fenster, Taskleiste zeigt den Stand) |
| | Sammlung komplett neu laden … | `sync.py --force` – alle Details und Cover neu prüfen |
| | Vorschauen laden (iTunes) | `sync_previews.py` – 30-Sekunden-Clips |
| | Trivia laden (Wikipedia) | `sync_trivia.py` – Hintergrundtexte |
| | Lücken berechnen | `sync_gaps.py` – fehlende Alben der Kern-Künstler |
| | Vorgang abbrechen | bricht den laufenden Job ab (Zwischenstand bleibt erhalten) |
| **Einstellungen** | Discogs-Zugang einrichten … | öffnet das Einrichtungsformular (Konto wechseln) |
| | Spotify … | Spotify-Export-Dialog (OAuth/PKCE) |
| | Aufs Handy (QR-Code) … | schaltet den Server fürs Heimnetz frei und zeigt den QR-Code für die Android-App |
| | Im Heimnetz erreichbar (für Handy-App) | Checkbox: Server auf `0.0.0.0` statt nur `127.0.0.1` (die `/api`-Endpunkte bleiben lokal). Windows-Firewall fragt beim ersten Mal für die mitgelieferte `python.exe` („Python“) nach – nur im privaten Netz zulassen. |
| | Update prüfen und installieren … | prüft `VERSION` gegen GitHub; Installation über `update.py` (Sammlung/Cover/.env bleiben unangetastet), danach Neustart der Seite |
| | Bibliotheksordner wählen … | anderer Datenordner (muss `app_server.py` + `web/` enthalten) |
| | Bestehende Sammlung übernehmen … | Daten aus einer anderen Installation kopieren (siehe oben) |
| **Hilfe** | README öffnen | README des Bibliotheksordners |
| | Über LP · Bibliothek | Versionen, Python, Sammlung, Datenordner |

Die Bedienung im Fenster bleibt wie im Browser (Tastenkürzel, ☰-Menü, Setlisten). Externe Links
(Discogs, YouTube, Wikipedia, Spotify-Anmeldung) öffnen im Standardbrowser.

## Wo liegt was

| Pfad | Inhalt |
|---|---|
| `%APPDATA%\LP Bibliothek\bibliothek\` | Bibliotheksordner: Skripte, `web\collection.json`, `web\covers\`, `previews/trivia/gaps.json`, `.env` |
| `%APPDATA%\LP Bibliothek\config.json` | `libraryPath` (falls gewählt) und `lan` |
| `%APPDATA%\LP Bibliothek\server-desktop.log` | Ausgabe des lokalen Servers |

Beim ersten Start wird der Bibliotheksordner aus dem mitgelieferten Startbestand (nur Code, keine
Daten) angelegt. Der Server lauscht nur auf `127.0.0.1` (Port 8765, bei Bedarf der nächste freie).

## Selbst bauen

Voraussetzungen: Node.js 20+, Python 3.10+ (nur zum Bauen, nicht für den Betrieb).

```
git clone --recursive https://github.com/CommonGroundLabs/lp-bibliothek-desktop.git
cd lp-bibliothek-desktop
npm install
npm start            # Entwicklungsmodus (nutzt lp-bibliothek/ als Bibliotheksordner)
npm run dist         # baut x64-Installer + dist/win-unpacked
npm run dist:arm64   # baut ARM64-Installer + dist/win-arm64-unpacked
npm run dist:all     # beides nacheinander
```

`npm run dist` / `npm run dist:arm64` rufen jeweils `dev/prepare_build.py --arch amd64|arm64` auf:
Icon erzeugen, Startbestand aus dem Submodul zusammenstellen (`build/seed`), passende
Python-Embeddable-Distribution + Pillow-Rad laden (`build/python-amd64` bzw. `build/python-arm64`),
die gewählte Laufzeit nach `build/python` (Staging) kopieren; danach packt electron-builder
Startbestand und Laufzeit als `extraResources` neben die App. Beide Architekturen werden nacheinander
gebaut, weil electron-builder den festen Pfad `build/python` einpackt.

Der Selbsttest der Laufzeit (`import PIL, ssl …`) läuft nur, wenn die Zielarchitektur der Bauarchitektur
entspricht; ein ARM64-Build auf einem x64-Rechner wird gepackt, aber nicht ausgeführt (Datei- und
PE-Architektur lassen sich danach prüfen: `LP Bibliothek.exe`, `resources/python/python.exe` und
die Pillow-`.pyd` müssen ARM64 sein).

Umgebungsvariablen für Entwicklung/Tests:

| Variable | Wirkung |
|---|---|
| `LPB_LIBRARY` | Bibliotheksordner übersteuern (z. B. auf eine andere Sammlung) |
| `LPB_USER_DATA` | eigener `userData`-Ordner (schont die echte Konfiguration) |
| `LPB_DEV_SCRIPT` | JS-Datei, die nach dem Start mit `{app, Menu, backend, getWin}` geladen wird |

Automatischer Menü-Test (klickt die Einträge über `Menu.getApplicationMenu()` und prüft die
Wirkung):

```
LPB_DEV_SCRIPT=dev/menu-selftest.js npx electron .
```

Erwartete Ausgabe: `SELFTEST OK` (Sync starten/abbrechen, QR/Heimnetz an/aus, Protokoll-Fenster,
Discogs-Formular). Achtung: Der Sync startet einen echten Lauf gegen Discogs und bricht ihn nach
~4 s ab – nur mit einem Konto ausführen, das das darf.

Die Seite im Submodul aktualisieren: `git submodule update --remote lp-bibliothek`.

## Aufbau

```
lp-bibliothek-desktop/
├─ src/
│  ├─ main.js            # Fenster, Menü, Aktionen (Jobs, Update, Ordner, Protokoll, Über)
│  ├─ backend.js         # Bibliotheksordner, Python-Suche, Server-Start/-Stopp, /api-Helfer
│  ├─ library-copy.js    # Datenübernahme aus einer bestehenden Installation
│  ├─ log.html           # Protokoll-Fenster
│  └─ log-preload.js     # Brücke für das Protokoll-Fenster
├─ dev/
│  ├─ prepare_build.py   # Icon + Startbestand + Python-Laufzeit
│  ├─ prepare_runtime.py # Python-Embeddable + Pillow herunterladen
│  ├─ make_seed.py       # Startbestand (nur Code) zusammenstellen
│  ├─ make_icon.py       # build/icon.ico aus assets/icon-source.png
│  └─ menu-selftest.js   # Automatik-Test der Menüeinträge
├─ assets/icon-source.png
├─ build/                # erzeugt: seed/, python-amd64/, python-arm64/, python/ (Staging), icon.ico (gitignoriert)
├─ VERSION               # Version 2.0.1 – gleich wie Seite und Android-App
└─ lp-bibliothek/        # Submodul: Seite + Python-Skripte
```

Der lokale Server ist `app_server.py` aus dem Submodul (unverändert). Das Programm startet ihn mit
der gebündelten Laufzeit und `--port … --no-open`; die Seite läuft unter `http://127.0.0.1:<Port>/`
im Electron-Fenster. `ensurePth` trägt den Bibliotheksordner in die `pythonXX._pth` der
Embeddable-Distribution ein, damit `import spotify` in `app_server.py` und in den Kindskripten
funktioniert. Beim Beenden wird der ganze Prozessbaum beendet (`taskkill /T`), damit kein
Sync-Prozess als Waise weiterläuft.

## Grenzen

- Windows x64 und Windows ARM64 (zwei Installer, siehe oben); nicht signiert. Der Installer legt das
  Programm pro Benutzer ab (`%LOCALAPPDATA%\Programs\LP Bibliothek`), die Daten liegen in
  `%APPDATA%\LP Bibliothek`. Andere Plattformen (macOS, Linux) werden nicht gebaut.
- „Update prüfen und installieren“ aktualisiert Seite und Python-Skripte (wie `update.py`), nicht
  die Electron-Hülle selbst – dafür die neue Version des Installers laden.
- Vorschauen, Trivia und Lücken laufen am Rechner (wie bisher); die Android-App holt sie per
  QR-Code bzw. Adresse vom Heimnetz-Server.

## Lizenz

MIT – siehe [LICENSE](LICENSE).
