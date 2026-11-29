# CLAUDE.md

Rezeptkiste: Offline-Rezept-App (PWA) für die Familie – React 19 + TypeScript + Vite, Daten in IndexedDB (`idb-keyval`), Sammlungen werden über private GitHub-Repos synchronisiert. Optionaler Bring!-Proxy als Cloudflare Worker in [bring-proxy/](bring-proxy/).

Sprache im Projekt (UI, Doku, Commit-Messages): **Deutsch**.

## Arbeitsweise mit Git (verbindlich)

- **Code-Änderungen eines Chats passieren immer in einem eigenen Worktree auf einem eigenen Branch** – nie direkt auf `main` im Haupt-Checkout.
  - Branch-Name mit Präfix je nach Art: `feature/<name>`, `fix/<name>` oder `enhancement/<name>` (kurz, kebab-case, deutsch oder englisch).
  - Worktree als Geschwisterordner anlegen, Schema `../rezeptkiste-<name>`:
    ```bash
    git worktree add -b feature/<name> ../rezeptkiste-<name> main
    cd ../rezeptkiste-<name> && npm ci
    ```
  - Vorher mit `git worktree list` prüfen, ob es für das Thema schon einen Worktree gibt, und dann diesen weiterverwenden.
- **Committen in diesen Branch ist erlaubt** (ohne Rückfrage), gern in sinnvollen Zwischenschritten.
- **Am Ende des Chats fragen, ob der Branch in `main` gemerged werden soll.** Erst nach ausdrücklichem Ja mergen. Nicht pushen, außer es wird verlangt.
- Nach einem Merge anbieten, Worktree und Branch aufzuräumen (`git worktree remove ../rezeptkiste-<name>`, `git branch -d <branch>`).

## Befehle

```bash
npm run dev        # Dev-Server (--host, im WLAN erreichbar)
npm run build      # tsc --noEmit + vite build nach dist/
npm test           # Unit-Tests (Vitest, tests/unit/)
npm run test:e2e   # Build + Playwright (Android-Chrome + iPhone-WebKit, tests/e2e/)
npm run test:all   # beides
npm run screens    # Screenshots erzeugen (@screens)
npm run screens:readme  # README-Screenshots nach docs/screenshots/ (@readme, nur Android)
npm run icons      # App-Icons neu erzeugen (scripts/make-icons.mjs)
```

### Welche Tests wann

Die UI-Tests sind langsam (Build + jeder Test auf zwei Geräten) – deshalb gezielt testen:

- **Während der Arbeit:** nur die betroffenen Specs, nur Android:
  `npm run test:e2e -- tests/e2e/<bereich>.spec.ts --project=android` (Argumente gehen an Playwright).
  Unit-Tests (`npm test`, wenige Sekunden) dürfen immer komplett laufen.
- **Am Ende der Implementierung (vor dem Merge-Vorschlag):** `npm test` und die betroffenen Specs, weiterhin
  nur Android (`test:e2e` baut dabei mit; ist keine Spec betroffen, stattdessen `npm run build`). Beide Geräte
  bzw. die volle Suite hier **nicht** laufen lassen – das macht `/merge` ohnehin (nach dem Einmergen von `main`
  und den Review-Fixes, also auf dem Stand, der wirklich auf `main` landet).
- **Beim Merge** (`/merge` macht das automatisch; wird ohne `/merge` gemergt, vorher `main` in den Branch mergen
  und dann von Hand): `npm run build`, `npm test` und die betroffenen Specs auf beiden Geräten
  (`npm run test:e2e -- tests/e2e/<bereich>.spec.ts`). Die volle Suite (`npm run test:e2e`) nur bei übergreifenden
  Änderungen: `store.ts`, `router.ts`, `App.tsx`, `styles.css`, Test-Fixtures, Vite-/PWA-/Playwright-Konfiguration.
  Reine Doku-/Skill-/Konfig-Änderungen ohne Einfluss auf den Build brauchen keine Tests.
- **Sicherheitsnetz:** Auf `main` laufen in GitHub Actions immer alle Tests; veröffentlicht wird nur, wenn alle grün sind.

Zuordnung Bereich → Spec: Galerie/Suche/Rezept/Kochmodus/Plan/Einkauf/Darstellung → `app.spec.ts`, Abgleich/Einladungen → `sync.spec.ts`,
Rezepte bearbeiten/neu anlegen → `edit.spec.ts`, Bring! → `bring.spec.ts`, Bildsuche → `imageSearch.spec.ts`, App-Version → `version.spec.ts`, Exportieren/Drucken → `export.spec.ts`.

Playwright startet den Preview-Server pro Worktree auf einem eigenen Port (aus dem Ordnerpfad berechnet, `PW_PORT` überschreibt ihn) und übernimmt nie einen schon laufenden Server – so testen parallele Chats nicht versehentlich den Stand eines anderen Worktrees. Ist der Port belegt, schlägt der Lauf mit einer Meldung fehl.

## Struktur

- [src/views/](src/views/) – Seiten der App, [src/components/](src/components/) – UI-Bausteine, [src/lib/](src/lib/) – Logik (Format, Sync, Umrechnen, Suche, Bring! …)
- [tests/unit/](tests/unit/) – Vitest, [tests/e2e/](tests/e2e/) – Playwright (GitHub wird in `github-mock.ts` gemockt)
- [docs/](docs/) – Nutzer-Doku: `FUNKTIONEN.md`, `FORMAT.md` (Datenformat der Sammlungen), `EINRICHTUNG.md`, `BRING.md`

## Konventionen

- Neue oder geänderte Funktionen in [docs/FUNKTIONEN.md](docs/FUNKTIONEN.md) nachtragen; Änderungen am Datenformat in [docs/FORMAT.md](docs/FORMAT.md).
- Zu neuer Logik in `src/lib/` passende Unit-Tests ergänzen.
- Abhängigkeiten in `package.json` mit exakten Versionen pinnen (kein `^`/`~`). `.npmrc` setzt `legacy-peer-deps=true` – nicht entfernen.
