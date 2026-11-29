---
name: merge
description: Branch des aktuellen Worktrees abschließen – unabhängiges Review per Subagent, sinnvolle Findings fixen, testen, committen, in main mergen, main pushen, Worktree und Branch aufräumen.
argument-hint: "[branch]  (optional, Standard: Branch des aktuellen Worktrees)"
disable-model-invocation: true
---

# /merge – Branch reviewen, mergen, pushen, aufräumen

Der Aufruf von `/merge` ist die ausdrückliche Zustimmung zu Merge in `main`, Push von `main`
und Löschen von Worktree und Branch (lokal und auf `origin`). Nicht nochmal nachfragen –
außer bei den unten genannten Abbruchgründen.

Alles auf Deutsch (Commit-Messages, Bericht). Commits mit der in der Sitzung üblichen
`Co-Authored-By`-Zeile abschließen.

## 0. Ausgangslage klären

- Branch bestimmen: `$ARGUMENTS`, sonst den Branch des Worktrees, in dem dieser Chat gearbeitet hat.
  Ist er `main` → abbrechen (auf `main` wird nicht direkt gearbeitet).
- `git worktree list`: Pfad des Haupt-Checkouts (erste Zeile, Branch `main`) und des Worktrees
  (`../rezeptkiste-<name>`) merken. Ab hier nur noch absolute Pfade bzw. `git -C <pfad>` verwenden.
- Im Worktree: Gibt es uncommittete Änderungen, die zum Thema gehören → committen. Unklare
  Dateien (nicht vom Chat angelegt, Secrets, `.env`, Testartefakte) → nicht committen, nachfragen.
- Haupt-Checkout muss sauber sein (`git -C <main> status --porcelain`); sonst abbrechen und melden.
- `git fetch origin`, dann `main` im Haupt-Checkout aktualisieren: `git -C <main> pull --ff-only`.
- Gibt es keine Commits `main..<branch>` → nichts zu mergen, nur aufräumen anbieten.

## 1. Main in den Branch holen (falls nötig)

Ist `main` seit dem Abzweigen weitergelaufen (`git merge-base --is-ancestor main <branch>` schlägt fehl):
im Worktree `git merge main -m "Merge main in <branch>"`. Konflikte sinnvoll auflösen;
wenn die Auflösung inhaltlich unklar ist → abbrechen (`git merge --abort`) und nachfragen.
So reviewt und testet der nächste Schritt genau den Stand, der später auf `main` landet.

## 2. Unabhängiges Review per Subagent

Einen **frischen** Subagenten starten (Agent-Tool, `subagent_type: general-purpose`) – keinen Fork,
damit das Review nicht von der eigenen Sicht auf die Änderung geprägt ist. Dem Agenten **keine**
eigene Einschätzung, Zusammenfassung oder Vermutung mitgeben, nur:

- Worktree-Pfad und Branch-Name, Diff-Befehl `git -C <worktree> diff main...<branch>` und
  `git -C <worktree> log main..<branch>`.
- Auftrag: die Änderungen gegen `main` reviewen auf
  1. Korrektheitsfehler, Randfälle, Regressionen (auch in nicht geänderten Aufrufern),
  2. Verstöße gegen `CLAUDE.md` (z. B. Doku in `docs/FUNKTIONEN.md`/`docs/FORMAT.md` nachgetragen?
     Unit-Tests für neue Logik in `src/lib/`? Abhängigkeiten exakt gepinnt?),
  3. fehlende oder schwache Tests für das geänderte Verhalten,
  4. offensichtliche Vereinfachungen (nur wenn klar besser, keine Geschmacksfragen).
- Er soll umgebenden Code lesen, um Befunde zu verifizieren, aber **nichts ändern** und nichts committen.
- Rückgabe als Liste, je Finding: Datei:Zeile, Schweregrad (`kritisch` / `wichtig` / `klein`),
  Beschreibung, konkretes Fehlerszenario, Vorschlag. Keine Findings → ausdrücklich „keine Findings“.

Auf das Ergebnis warten, nichts davon vorwegnehmen.

## 3. Findings bewerten und fixen

Jedes Finding selbst am Code prüfen – der Reviewer kann sich irren.

- **Fixen**, wenn es ein echter Fehler, ein CLAUDE.md-Verstoß oder eine klar sinnvolle,
  kleine Verbesserung ist.
- **Verwerfen** (mit kurzer Begründung), wenn falsch, schon abgedeckt, reine Geschmackssache
  oder außerhalb des Themas des Branches.
- **Abbrechen und nachfragen**, wenn ein Fix größer wird, eine Design-Entscheidung braucht
  oder das Verhalten der App für die Nutzer spürbar ändert.

Fixes im Worktree umsetzen, bei neuer Logik Tests ergänzen, dann committen
(z. B. `<Thema>: Fixes aus dem Review`).

## 4. Testen (Regeln aus CLAUDE.md, Abschnitt „Welche Tests wann“)

Im Worktree (bei fehlendem `node_modules` vorher `npm ci`):

- `npm run build`
- `npm test`
- Betroffene Specs auf **beiden** Geräten: `npm run test:e2e -- tests/e2e/<bereich>.spec.ts`
  (Zuordnung Bereich → Spec siehe CLAUDE.md).
- Volle Suite `npm run test:e2e`, wenn der Diff `store.ts`, `router.ts`, `App.tsx`, `styles.css`,
  Test-Fixtures oder Vite-/PWA-/Playwright-Konfiguration berührt.
- Reine Doku-/Skill-/Konfig-Änderungen ohne Einfluss auf den Build: Tests dürfen entfallen – im Bericht sagen.

Schlägt etwas fehl: Ursache beheben, wenn sie klar zum Branch gehört, und erneut testen.
Sonst **abbrechen** und mit Ausgabe melden – nie mit roten Tests mergen.

## 5. Mergen und pushen

Im Haupt-Checkout:

```bash
git -C <main> merge --no-ff <branch> -m "Merge <branch>: <kurze Beschreibung der Änderung>"
git -C <main> push origin main
```

- Beschreibung im Stil der bisherigen Merge-Commits (`git log --merges -5 --format=%s main`),
  z. B. `Merge feature/vorrat: „Immer im Haus“ – Vorratszutaten beim Einkaufen überspringen`.
- Wird der Push abgelehnt (main auf origin weitergelaufen): `git -C <main> pull --no-rebase`,
  bei Konflikt **abbrechen** und melden. Nie `--force`.

## 6. Aufräumen

Erst nachdem der Push geklappt hat:

```bash
git -C <main> worktree remove <worktree>      # bei Fehler: läuft dort noch ein Dev-Server? Ggf. --force, wenn alles committet ist
git -C <main> branch -d <branch>
git -C <main> ls-remote --exit-code --heads origin <branch> && git -C <main> push origin --delete <branch>
```

Meldet `branch -d` „not fully merged“ nur wegen eines veralteten Remote-Tracking-Branches:
prüfen, dass `<branch>` in `main` enthalten ist (`git merge-base --is-ancestor <branch> main`), dann `-D`.

## 7. Bericht

Kurz zusammenfassen:
- Review: welche Findings gefixt, welche verworfen (je ein Halbsatz Begründung).
- Tests: was lief, Ergebnis.
- Merge-Commit-Hash, Push erfolgt, Worktree/Branch entfernt.
- Hinweis: GitHub Actions auf `main` lässt jetzt die volle Suite laufen und veröffentlicht bei Grün.
