<div align="center">

<img src="public/icons/terracotta-light-192.png" alt="" width="96">

# Rezeptkiste

**Die Rezept-App für die Familie** – offline auf dem Handy, Portionen umrechnen, Wochenplan, Einkaufsliste.<br>
Sammlungen werden über private GitHub-Repos geteilt. Kein eigener Server, kein App Store, kein Konto.

[![Tests & Veröffentlichung](https://github.com/peterneher/rezeptkiste/actions/workflows/ci.yml/badge.svg)](https://github.com/peterneher/rezeptkiste/actions/workflows/ci.yml)
[![Lizenz: PolyForm Noncommercial](https://img.shields.io/badge/Lizenz-PolyForm%20Noncommercial-c0533a)](LICENSE.md)

### [➜ App öffnen](https://peterneher.github.io/rezeptkiste/)

</div>

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/galerie.png" alt="Galerie mit Rezeptkacheln, Suche und Filtern"><br><sub><b>Galerie</b> · Suche & Filter</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/rezept.png" alt="Rezeptansicht mit Zutaten und Portionsrechner"><br><sub><b>Rezept</b> · Portionen umrechnen</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/kochmodus.png" alt="Kochmodus mit großer Schrift, Schritt für Schritt"><br><sub><b>Kochmodus</b> · Schritt für Schritt</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/wochenplan.png" alt="Wochenplan mit eingeplanten Abendessen"><br><sub><b>Wochenplan</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/einkauf.png" alt="Einkaufsliste mit zusammengefassten Zutaten"><br><sub><b>Einkaufsliste</b> · aus der ganzen Woche</sub></td>
    <td align="center"><img src="docs/screenshots/teilen.png" alt="Einladung zu einer Sammlung per QR-Code"><br><sub><b>Teilen</b> · per QR-Code</sub></td>
    <td align="center"><img src="docs/screenshots/rezept-dunkel.png" alt="Rezeptansicht im dunklen Design"><br><sub><b>Dunkles Design</b></sub></td>
    <td></td>
  </tr>
</table>

## Was die App kann

- 📱 **Offline & installierbar** – läuft als Web-App im Vollbild auf iPhone, Android und PC, auch ohne Netz.
- 🔎 **Finden statt suchen** – Textsuche in Namen, Zutaten und Tags; Filter nach Kategorie, Ernährung, Zeit, Schwierigkeit und Allergenen; sortieren auch nach Gruppen wie Pasta, Suppen oder Kuchen – automatisch erkannt.
- ⚖️ **Portionen umrechnen** – alle Mengen passen sich an, „n.B.“ und „etwas“ bleiben, wie sie sind.
- 👩‍🍳 **Kochmodus** – große Schrift, ein Schritt pro Seite, der Bildschirm bleibt an.
- 📅 **Wochenplan & Einkaufsliste** – Rezepte auf Tage legen und per Drag & Drop umplanen, die Zutaten der Woche mit einem Tipp auf die Liste; gleiche Zutaten werden zusammengefasst, Salz, Öl & Co. aus „Immer im Haus“ übersprungen.
- 👨‍👩‍👧 **Gemeinsam nutzen** – jede Sammlung ist ein privates GitHub-Repo. Familienmitglieder treten per QR-Code bei, „kann bearbeiten“ oder „kann nur ansehen“, ganz ohne GitHub-Konto.
- 🌐 **Rezepte importieren** – Link von Chefkoch & Co. einfügen (oder unter Android direkt aus dem Browser teilen), die App übernimmt Zutaten, Schritte und Bild.
- 📷 **Rezept aus Foto oder Text** – Rezeptkarte oder Kochbuchseite fotografieren (auch handschriftlich, auch mehrseitig), eine kostenlose KI bei Cloudflare liest sie ab und macht daraus gleich ein Rezept; die Fotos werden zu Rezeptbildern.
- 🖼️ **Bilder** – mehrere Fotos pro Rezept, in der Rezeptansicht zum Durchwischen, Hauptbild frei wählbar. Ohne eigenes Foto findet die Bildsuche frei lizenzierte Bilder (Openverse, Wikimedia Commons) samt Bildnachweis.
- 🪄 **Rezept mit KI erstellen oder anpassen** – eintippen, was man kochen möchte, oder ein Rezept umschreiben lassen („vegetarisch“, „für 2 Personen“); auf Wunsch als Kopie neben dem Original speichern.
- ✨ **Fehlende Angaben vorschlagen** – Schwierigkeit, Allergene, Tags und Nährwerte ergänzen; die Nährwerte werden aus der Schweizer Nährwertdatenbank berechnet.
- 📤 **Exportieren & drucken** – Rezept drucken, als PDF speichern oder als Text teilen; ganze Sammlungen als ZIP für ein neues Repo oder für andere Rezept-Apps (schema.org, z. B. Mealie, Tandoor, Nextcloud Kochbuch).
- 🛒 **Bring!** – Einkaufsliste auf Wunsch direkt an die Bring!-App schicken.
- 🤖 **KI-freundlich** – Rezepte liegen als lesbares Markdown im Repo; ChatGPT oder Claude können sie direkt bearbeiten.
- 🎨 **Darstellung** – hell, dunkel oder automatisch, sechs Farbthemen, Deutsch und Englisch.

Alles im Detail: **[Funktionsumfang](docs/FUNKTIONEN.md)**

## Dokumentation

| | |
|---|---|
| 📋 [Funktionsumfang](docs/FUNKTIONEN.md) | Alle Funktionen im Überblick |
| 🔗 [Einrichtung](docs/EINRICHTUNG.md) | Sammlung mit GitHub sichern und mit der Familie teilen |
| 📄 [Datenformat](docs/FORMAT.md) | So liegen Rezepte, Wochenpläne und Einkaufslisten im Repo |
| 🛒 [Bring!, Rezept-Import & KI](docs/BRING.md) | Optionaler Helfer bei Cloudflare (Worker) für Bring!, den Import von Webseiten, Rezepte aus Fotos und fehlende Angaben – Schritt für Schritt eingerichtet, ohne Programmierkenntnisse |

## Installation

Die App wird einmal über den Browser installiert, bekommt ein eigenes Icon und läuft danach im Vollbild und offline.

**Adresse:** https://peterneher.github.io/rezeptkiste/

Die App zeigt unter **Mehr** eine passende Anleitung für das jeweilige Gerät; in Chrome, Edge und Samsung Internet gibt es dort einen Knopf **„Jetzt installieren“**.

<details>
<summary><b>iPhone / iPad</b></summary>

| Browser | So geht's |
|---|---|
| **Safari** (empfohlen) | Unten auf **Teilen** (Quadrat mit Pfeil) → **„Zum Home-Bildschirm“** → **„Hinzufügen“** |
| Chrome, Edge, Firefox | **Teilen**-Symbol (Adressleiste bzw. Menü) → **„Zum Home-Bildschirm“**. Fehlt die Option (ältere iOS-Versionen), die Seite in Safari öffnen. |

</details>

<details>
<summary><b>Android</b></summary>

| Browser | So geht's |
|---|---|
| **Chrome** (empfohlen) | Hinweis **„App installieren“** antippen – oder Menü **⋮** → **„App installieren“** |
| Samsung Internet | Installieren-Symbol in der Adressleiste – oder Menü **≡** → **„Seite hinzufügen zu“** → **„Startbildschirm“** |
| Firefox | Menü **⋮** → **„Installieren“** bzw. **„Zum Startbildschirm hinzufügen“** |
| Edge | Menü **…** → **„Zum Telefon hinzufügen“** bzw. **„App installieren“** |

</details>

<details>
<summary><b>PC / Mac</b></summary>

| Browser | So geht's |
|---|---|
| Chrome, Edge | Installieren-Symbol rechts in der Adressleiste – oder Menü → **„App installieren“** |
| Safari (macOS 14+) | Menü **Ablage** → **„Zum Dock hinzufügen“** |
| Firefox | Keine Installation möglich, die Seite funktioniert aber normal im Browser |

</details>

> [!IMPORTANT]
> - **Daten liegen pro Installation.** Die installierte App hat einen eigenen Speicher – getrennt vom Browser und von anderen Browsern. Immer über das App-Icon öffnen.
> - **Ohne verbundenes Repo gibt es keine Sicherung.** Die Sammlung „Privat“ liegt nur auf dem Gerät (markiert mit „keine Sicherung“). Wird die App gelöscht, sind diese Rezepte weg. → [Einrichtung](docs/EINRICHTUNG.md)
> - **Updates kommen automatisch** beim nächsten Öffnen der App.

## Entwicklung

React 19 + TypeScript + Vite, Daten in IndexedDB, PWA mit Service Worker.

```bash
npm ci
npm run dev        # Entwicklungsserver, auch im WLAN erreichbar (--host)
npm run build      # Produktions-Build nach dist/
npm run icons      # App-Icons aus den Farbthemen neu erzeugen
npm run nutrition  # Nährwerttabelle (Schweizer Nährwertdatenbank) neu erzeugen
```

### Tests

```bash
npm test               # Unit-Tests (Vitest): Format, Abgleich, Umrechnen, Import, Suche/Filter, Export …
npm run test:e2e       # UI-Tests (Playwright) als Android (Chrome) und iPhone (WebKit)
npm run test:all       # beides
npm run screens        # Screenshots aller Ansichten (hell/dunkel) nach screenshots/
npm run screens:readme # Screenshots für diese README nach docs/screenshots/
```

Einmalig für die UI-Tests: `npx playwright install chromium webkit`

Einzelne Bereiche gezielt testen: `npm run test:e2e -- tests/e2e/edit.spec.ts --project=android` (Argumente gehen an Playwright). Der Preview-Server läuft pro Worktree auf einem eigenen Port (`PW_PORT` überschreibt ihn).

Die Testdaten in `tests/fixtures/legacy-export.json` sind ein synthetischer Export im Format der alten Rezept-App – keine echten Familienrezepte. Die README-Screenshots zeigen die Beispielrezepte der App.

### Veröffentlichung

Jeder Push auf `main` führt alle Tests aus und veröffentlicht die App bei Erfolg auf GitHub Pages: https://peterneher.github.io/rezeptkiste/

## Lizenz

[PolyForm Noncommercial 1.0.0](LICENSE.md) – Nutzung, Änderung und Weitergabe sind für nicht-kommerzielle Zwecke erlaubt (z.B. privat, in der Familie, für gemeinnützige Organisationen). Kommerzielle Nutzung ist nicht gestattet.

Required Notice: Copyright 2026 Peter Neher – Rezeptkiste (https://github.com/peterneher/rezeptkiste)

Nährwerte: Schweizer Nährwertdatenbank, Bundesamt für Lebensmittelsicherheit und Veterinärwesen BLV, [naehrwertdaten.ch](https://naehrwertdaten.ch) – freie Nutzung mit Quellenangabe.
