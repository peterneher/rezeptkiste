# Rezeptkiste – Datenformat (Version 1)

This file describes how a collection repo is laid out. It is written for people and for AI assistants (ChatGPT, Claude) that add or edit recipes directly in the repo. **Follow it exactly**; the app reads these files as-is.

Field names are English; all content (names, steps, units, tags) is German.

## Repo layout

```
<collection-repo>/
├── collection.yaml          collection metadata
├── FORMAT.md                copy of this file
├── recipes/
│   └── <slug>/              one folder per recipe, e.g. mandel-pesto
│       ├── recipe.md        required
│       ├── image.jpg        optional main image
│       └── image-2.jpg …    optional further images
├── plans/
│   └── <YYYY>-W<ww>.yaml    one file per ISO week, e.g. 2026-W48.yaml
├── shopping-list.yaml
└── pantry.yaml              optional: ingredients that are always at home
```

- `<slug>`: lowercase, `a-z0-9-` only, umlauts transliterated (`ä→ae`, `ö→oe`, `ü→ue`, `ß→ss`). Folder names may change; recipes are referenced by `id`, never by folder.
- Images: JPEG only, longest side ≤ 1600 px, file ≤ 1 MB. `image.jpg` is the main image. The app converts anything else (PNG, WebP, larger images) to a smaller JPEG on its next sync and replaces the file in the repo — so it still works, but please save a small JPEG right away.

## collection.yaml

```yaml
format: 1
name: Unsere Rezepte
icon: 📚
categories: [Kochen & Braten, Backen & Süßspeisen, Saucen & Dips, Snacks]
```

## recipes/<slug>/recipe.md

YAML front matter followed by the steps in Markdown.

```markdown
---
id: r-7k2m9x4q
name: Mandel-Pesto
description: Fruchtiges Pesto aus gerösteten Mandeln, Tomaten und frischen Kräutern.
category: Saucen & Dips
servings: { amount: 4, unit: Portionen }
time_min: 15
difficulty: 1
tags: [Sauce, Italienisch, Schnell]
diet: [vegan, vegetarian, gluten-free, lactose-free, sugar-free]
allergens: [nuts]
nutrition_per_serving: { kcal: 209, fat: 18, carbs: 4, protein: 6 }
source: https://www.example.de/rezept
image_credit: { author: Anna Beispiel, license: CC BY 4.0, url: https://commons.wikimedia.org/wiki/File:Pesto.jpg }
created: 2026-11-28
updated: 2026-11-28
ingredients:
  - { amount: 4, name: Tomaten }
  - { amount: 20, unit: g, name: Basilikum }
  - { amount: 70, unit: g, name: Mandeln, note: blanchiert }
  - { unit: n.B., name: Salz }
---

1. Die Mandeln in einer Pfanne ohne Fett goldbraun rösten und abkühlen lassen.
2. Die Tomaten kurz überbrühen, häuten und grob würfeln.
3. Alles im Mixer fein pürieren und mit Salz abschmecken.

## Tipps

Hält sich mit Öl bedeckt ca. 1 Woche im Kühlschrank.
```

### Fields

| Field | Required | Type / values |
|---|---|---|
| `id` | yes | `r-` + 8 random chars `[a-z0-9]`. Never change it. New recipe → new id. |
| `name` | yes | string |
| `description` | no | one or two sentences |
| `category` | no | one of `categories` in `collection.yaml` |
| `servings` | yes | `{ amount: number, unit: string }`. Unit e.g. `Portionen`, `Stück`, `Kuchen`, `Gläser`. A plain number (`servings: 6`) is also accepted and means `Portionen`; a missing, zero or negative amount becomes 4. |
| `time_min` | no | total time in minutes (integer) |
| `difficulty` | no | `1` sehr leicht · `2` leicht · `3` mittel · `4` schwer |
| `tags` | no | free German strings, reuse existing tags where possible |
| `diet` | no | any of: `vegan`, `vegetarian`, `pescetarian`, `gluten-free`, `lactose-free`, `sugar-free`, `low-carb` |
| `allergens` | no | any of the 14 EU allergens: `gluten`, `crustaceans`, `egg`, `fish`, `peanuts`, `soy`, `milk`, `nuts`, `celery`, `mustard`, `sesame`, `sulphites`, `lupin`, `molluscs` |
| `nutrition_per_serving` | no | `{ kcal, fat, carbs, protein }`, numbers, per serving |
| `source` | no | URL of the original recipe (`http`/`https`). Other text is kept and shown, but not linked. |
| `image_credit` | no | `{ author?, license?, url? }` credit for the main image `image.jpg` (author, license such as `CC BY 4.0`, page the image comes from). Set by the app's online image search. Remove it when you replace `image.jpg` with an image of your own. |
| `created`, `updated` | yes | `YYYY-MM-DD`. Set `updated` on every change. |
| `ingredients` | yes | see below |

### Ingredients

Each ingredient: `{ amount?, unit?, name, note? }`

- `amount`: number (decimals with a dot: `0.5`). Omit it when there is no amount; such ingredients are not scaled.
- `unit`: German unit as written in the recipe (`g`, `kg`, `ml`, `l`, `EL`, `TL`, `Prise`, `Bund`, `n.B.` …). Omit for countable items (`4 Tomaten`).
- `name`: the ingredient only, no amounts.
- `note`: preparation or variant (`blanchiert`, `fein gehackt`).

Ingredients with sections:

```yaml
ingredients:
  - section: Für den Teig
    items:
      - { amount: 500, unit: g, name: Mehl }
      - { amount: 1, unit: Würfel, name: Hefe }
  - section: Füllung
    items:
      - { amount: 250, unit: g, name: Quark }
```

Use either a flat list or only sections, not both mixed.

### Steps (Markdown body)

- Numbered list, one step per item.
- Optional sections as `## Heading` (e.g. `## Vorteig`, `## Backen`), each followed by its numbered list.
- A final `## Tipps` section is shown as notes, not as steps.

## plans/<YYYY>-W<ww>.yaml

One file per ISO week (Monday to Sunday).

```yaml
week: 2026-W48
days:
  2026-11-23:
    - { id: p-a1b2c3d4, meal: Abendessen, recipe: r-7k2m9x4q, servings: 4 }
  2026-11-24:
    - { id: p-e5f6g7h8, meal: Mittagessen, text: Reste }
    - { id: p-i9j0k1l2, meal: Abendessen, recipe: r-p3x8d1aa, servings: 2 }
```

- Each entry has either `recipe` (a recipe `id`) or `text`.
- `id`: `p-` + 8 random chars. Keep existing ids; omit it for new entries (the app assigns one).
- `meal`: `Frühstück`, `Mittagessen`, `Abendessen` or `Snack` – always these German names, whatever the app language (the app translates them only for display).

## shopping-list.yaml

```yaml
items:
  - { id: s-a1b2c3d4, name: Mandeln, amount: 70, unit: g, done: false, recipes: [ r-7k2m9x4q ] }
  - { id: s-e5f6g7h8, name: Spülmittel, done: true }
```

- `id`: `s-` + 8 random chars. Keep existing ids; omit it for new items.
- Metric amounts are stored in `g` / `ml` (the app shows kg / l from 1000 on).

## pantry.yaml

Optional. Ingredients the household usually has at home. The app skips them when all ingredients of a recipe or a planned week are added to the shopping list (they can still be added one by one).

```yaml
pantry:
  - Wasser
  - Salz
  - Pfeffer
  - Öl
```

- Plain names, matched case-insensitively against ingredient names. Descriptive words are ignored (`heißes Wasser`, `frisch gemahlener Pfeffer`), compound words are not (`Mineralwasser` is not `Wasser`).
- Words after `zum` / `zur` / `für` count as a note: `Öl zum Anbraten` matches `Öl`.
- Missing file: the app uses its built-in default list (German, the same on every device). `pantry: []` means "skip nothing".
