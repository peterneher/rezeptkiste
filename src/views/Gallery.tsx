import { memo, useLayoutEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  activeCollection, activeData, addRecipes, clearFilters, filterCount, isReadOnly, removeFilter, setActiveCollection,
  setSearch, setSort, setView, toggleFavorite, toggleFilter, useStore, type SortKey, type ViewMode,
} from '../lib/store.ts'
import { matches, sortRecipes, SORT_KEYS, tagCounts } from '../lib/query.ts'
import { allergenLabel, ALLERGEN_LABELS, DIET_LABELS, dietLabel, difficultyLabel, formatTime } from '../lib/labels.ts'
import { ALLERGENS, DIETS, type Allergen, type Diet, type Difficulty, type Recipe } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { locale, useT } from '../lib/i18n.ts'
import { groupRecipes } from '../lib/groups.ts'
import { Chip, Empty, Icon, RecipeImage, Segmented, Sheet, toast, type IconName } from '../components/ui.tsx'
import { ConnectSheet, SyncBadge } from '../components/sync.tsx'
import { sampleRecipes } from '../lib/samples.ts'

const VIEWS: { id: ViewMode; icon: IconName }[] = [
  { id: 'list', icon: 'list' },
  { id: 's', icon: 'gridS' },
  { id: 'm', icon: 'gridM' },
  { id: 'l', icon: 'gridL' },
]

/** Scrollposition der Galerie über Navigationen hinweg */
let savedScroll = 0

export function Gallery() {
  const t = useT()
  const collection = useStore(activeCollection)
  const collections = useStore((s) => s.collections)
  const recipes = useStore((s) => activeData(s).recipes)
  const filters = useStore((s) => s.filters)
  const search = useStore((s) => s.search)
  const sort = useStore((s) => s.sort)
  const seed = useStore((s) => s.randomSeed)
  const [filterOpen, setFilterOpen] = useState(false)
  const [collOpen, setCollOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const readOnly = useStore((s) => isReadOnly(s))
  const view = useStore((s) => s.view)
  const defaultId = useStore((s) => s.defaultCollection)

  useLayoutEffect(() => {
    window.scrollTo(0, savedScroll)
    return () => {
      savedScroll = window.scrollY
    }
  }, [])

  const shown = useMemo(
    () => sortRecipes(recipes.filter((r) => matches(r, filters, search)), sort, seed),
    [recipes, filters, search, sort, seed],
  )
  // t wechselt mit der Sprache – dann ändern sich Gruppennamen und ihre Reihenfolge
  // Favoriten bilden eine eigene Gruppe ganz vorn
  const groups = useMemo(() => {
    if (sort !== 'group') return undefined
    const favorites = shown.filter((r) => r.favorite)
    const rest = groupRecipes(shown.filter((r) => !r.favorite), (k) => t.labels.groups[k], locale())
      .map((g) => ({ ...g, label: t.labels.groups[g.key] }))
    return favorites.length ? [{ key: 'favorites', label: t.gallery.favorites, recipes: favorites }, ...rest] : rest
  }, [shown, sort, t])
  const tags = useMemo(() => tagCounts(recipes), [recipes])
  const count = filterCount(filters)

  // Schnellfilter: gängige Badges, die nicht schon aktiv sind
  const quickTags = tags.slice(0, 8).map(([tag]) => tag).filter((tag) => !filters.tags.includes(tag))

  const showFab = !readOnly && recipes.length > 0

  return (
    <div className={showFab ? 'page has-fab' : 'page'}>
      <header className="topbar">
        <button className="collection-switch" onClick={() => setCollOpen(true)}>
          <span className="collection-icon">{collection.icon}</span>
          <span className="collection-name">{collection.name}</span>
          {collections.length > 1 && <Icon name="chevronDown" size={18} />}
        </button>
        <Segmented className="view-switch" label={t.gallery.viewAria} value={view} onChange={setView} iconOnly
          options={VIEWS.map((v) => ({ ...v, label: t.gallery.views[v.id] }))} />
      </header>
      <SyncBadge collectionId={collection.id} />

      <div className="search-wrap">
        <label className="search">
          <Icon name="search" size={20} />
          <input
            type="search"
            placeholder={t.gallery.search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            enterKeyHint="search"
          />
          {search && (
            <button className="icon-btn small" onClick={() => setSearch('')} aria-label={t.gallery.clearSearch}>
              <Icon name="close" size={16} />
            </button>
          )}
        </label>
      </div>

      <div className="chip-row" role="toolbar" aria-label={t.gallery.filter}>
        <Chip active={count > 0} onClick={() => setFilterOpen(true)}>
          <Icon name="filter" size={16} /> {t.gallery.filter}{count > 0 && ` · ${count}`}
        </Chip>
        <label className="chip chip-select">
          <Icon name="sort" size={16} />
          <span>{t.labels.sort[sort]}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label={t.gallery.sortAria}>
            {SORT_KEYS.map((k) => <option key={k} value={k}>{t.labels.sort[k]}</option>)}
          </select>
        </label>
        <ActiveFilterChips />
        {/* nur sichtbar, solange der Wert nicht gewählt ist – Umschalten heißt hier also Hinzufügen */}
        {!filters.maxTime && <Chip onClick={() => toggleFilter('maxTime', 30)}>⏱ {t.gallery.upTo(formatTime(30))}</Chip>}
        {!filters.diet.includes('vegetarian') && <Chip onClick={() => toggleFilter('diet', 'vegetarian')}>{dietLabel('vegetarian')}</Chip>}
        {quickTags.map((tag) => <Chip key={tag} onClick={() => toggleFilter('tags', tag)}>{tag}</Chip>)}
      </div>

      {recipes.length === 0 ? (
        <Empty icon="📭" title={t.gallery.noRecipes}>
          <p>{t.gallery.noRecipesText}</p>
          <button className="btn primary" onClick={() => setConnectOpen(true)}>{t.gallery.connectCollection}</button>
          {!readOnly && <button className="btn" onClick={() => go('/neu')}><Icon name="plus" size={18} /> {t.gallery.newRecipe}</button>}
          {!readOnly && (
            <button className="btn ghost" onClick={() => { addRecipes(sampleRecipes()); toast(t.gallery.samplesLoaded(4)) }}>{t.gallery.loadSamples}</button>
          )}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon="🔍" title={t.gallery.nothingFound}>
          <p>{t.gallery.nothingFoundText}</p>
          <button className="btn" onClick={clearFilters}>{t.gallery.resetFilters}</button>
        </Empty>
      ) : (
        <>
          <p className="result-count">
            {count > 0 || search.trim() ? t.gallery.resultCount(shown.length, recipes.length) : t.common.recipes(recipes.length)}
          </p>
          {groups ? (
            groups.map((g) => (
              <section key={g.key} className="recipe-group" aria-labelledby={`group-${g.key}`}>
                <h2 id={`group-${g.key}`} className="group-heading">
                  {g.label} <span className="group-count">{g.recipes.length}</span>
                </h2>
                <RecipeItems recipes={g.recipes} view={view} />
              </section>
            ))
          ) : (
            <RecipeItems recipes={shown} view={view} />
          )}
        </>
      )}

      {showFab && (
        <a className="fab" href="#/neu" aria-label="Neues Rezept" title="Neues Rezept"><Icon name="plus" size={26} /></a>
      )}

      <ConnectSheet open={connectOpen} onClose={() => setConnectOpen(false)} />

      <FilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} recipes={recipes} tags={tags} resultCount={shown.length} />

      <Sheet open={collOpen} onClose={() => setCollOpen(false)} title={t.gallery.collections}>
        <ul className="list">
          {collections.map((c) => (
            <li key={c.id}>
              <button className="list-row" onClick={() => { setActiveCollection(c.id); setCollOpen(false) }}>
                <span className="collection-icon">{c.icon}</span>
                <span className="grow">
                  {c.name}
                  {c.id === defaultId && <span className="tag-default">{t.common.default}</span>}
                </span>
                {c.id === collection.id && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn ghost wide" onClick={() => { setCollOpen(false); go('/mehr') }}>{t.gallery.manageCollections}</button>
      </Sheet>
    </div>
  )
}

function RecipeItems({ recipes, view }: { recipes: Recipe[]; view: ViewMode }) {
  return view === 'list' ? (
    <ul className="recipe-list">
      {recipes.map((r) => <RecipeRow key={r.id} recipe={r} />)}
    </ul>
  ) : (
    <ul className={`gallery size-${view}`}>
      {recipes.map((r) => <RecipeCard key={r.id} recipe={r} />)}
    </ul>
  )
}

function FavoriteButton({ recipe: r }: { recipe: Recipe }) {
  const t = useT()
  const id = `favorite-${r.id}`
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    const focused = document.activeElement === e.currentTarget
    flushSync(() => toggleFavorite(r.id))
    // „Nach Gruppen“: Beim Wechsel der Gruppe entsteht die Karte neu – der Fokus (Tastatur, Screenreader) zieht mit um
    if (focused) document.getElementById(id)?.focus({ preventScroll: true })
  }
  return (
    <button id={id} className="favorite-btn" aria-pressed={!!r.favorite} aria-label={t.gallery.favorite(r.name)} onClick={toggle}>
      <Icon name="star" size={20} />
    </button>
  )
}

// Karten und Zeilen nur neu zeichnen, wenn sich das Rezept (oder die Sprache) ändert – nicht bei jedem Tastendruck
// in der Suche: Rezepte werden nie verändert, nur ersetzt, ein unverändertes behält also sein Objekt.

const RecipeCard = memo(function RecipeCard({ recipe: r }: { recipe: Recipe }) {
  const t = useT()
  return (
    <li>
      <a className="card" href={`#/r/${r.id}`}>
        <RecipeImage recipe={r} />
        <div className="card-body">
          <h3>{r.name}</h3>
          <div className="card-meta">
            {r.time_min ? <span><Icon name="clock" size={14} /> {formatTime(r.time_min)}</span> : null}
            {r.diet.length > 0 && (
              <span className="card-diet" title={r.diet.map((d) => t.labels.diets[d]).join(', ')}>
                {r.diet.filter((d) => d === 'vegan' || d === 'vegetarian' || d === 'pescetarian').slice(0, 1).map((d) => DIET_LABELS[d].icon)}
              </span>
            )}
          </div>
        </div>
      </a>
      <FavoriteButton recipe={r} />
    </li>
  )
})

const RecipeRow = memo(function RecipeRow({ recipe: r }: { recipe: Recipe }) {
  const t = useT()
  return (
    <li>
      <a className="row-card" href={`#/r/${r.id}`}>
        <RecipeImage recipe={r} className="thumb" />
        <div className="row-body">
          <h3>{r.name}</h3>
          <div className="card-meta">
            {r.time_min ? <span><Icon name="clock" size={14} /> {formatTime(r.time_min)}</span> : null}
            {r.difficulty ? <span>{t.labels.difficulty[r.difficulty]}</span> : null}
            {r.diet.length > 0 && <span>{r.diet.map((d) => DIET_LABELS[d].icon).join('')}</span>}
          </div>
          {r.tags.length > 0 && <div className="row-tags">{r.tags.slice(0, 4).join(' · ')}</div>}
        </div>
      </a>
      <FavoriteButton recipe={r} />
    </li>
  )
})

function ActiveFilterChips() {
  const t = useT()
  const f = useStore((s) => s.filters)
  return (
    <>
      {f.category && <Chip active removable onClick={() => removeFilter('category')}>{f.category}</Chip>}
      {f.maxTime && <Chip active removable onClick={() => removeFilter('maxTime')}>⏱ {t.gallery.upTo(formatTime(f.maxTime))}</Chip>}
      {f.difficulty && (
        <Chip active removable onClick={() => removeFilter('difficulty')}>{t.gallery.upTo(difficultyLabel(f.difficulty))}</Chip>
      )}
      {f.diet.map((d) => <Chip key={d} active removable onClick={() => toggleFilter('diet', d)}>{dietLabel(d)}</Chip>)}
      {f.without.map((a) => (
        <Chip key={a} active tone="warn" removable onClick={() => toggleFilter('without', a)}>
          {t.gallery.without(ALLERGEN_LABELS[a].name)}
        </Chip>
      ))}
      {f.tags.map((tag) => <Chip key={tag} active removable onClick={() => toggleFilter('tags', tag)}>{tag}</Chip>)}
    </>
  )
}

/** Kategorien, Ernährungsformen und Allergene, die in den Rezepten vorkommen – in einem Durchlauf */
function presentValues(recipes: Recipe[]) {
  const categories = new Set<string>()
  const diets = new Set<Diet>()
  const allergens = new Set<Allergen>()
  for (const r of recipes) {
    if (r.category) categories.add(r.category)
    r.diet.forEach((d) => diets.add(d))
    r.allergens.forEach((a) => allergens.add(a))
  }
  return {
    categories: [...categories].sort(),
    diets: DIETS.filter((d) => diets.has(d)),
    allergens: ALLERGENS.filter((a) => allergens.has(a)),
  }
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="filter-group">
      <h3>{title}</h3>
      <div className="chips">{children}</div>
    </section>
  )
}

function FilterSheet({ open, onClose, recipes, tags, resultCount }: {
  open: boolean
  onClose: () => void
  recipes: Recipe[]
  /** Tags mit Anzahl, wie tagCounts(recipes) – die Galerie hat sie schon */
  tags: [string, number][]
  resultCount: number
}) {
  const t = useT()
  const f = useStore((s) => s.filters)
  const present = useMemo(() => presentValues(recipes), [recipes])

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t.gallery.filter}
      footer={
        <div className="row gap">
          <button className="btn" onClick={clearFilters}>{t.gallery.reset}</button>
          <button className="btn primary grow" onClick={onClose}>{t.gallery.showResults(resultCount)}</button>
        </div>
      }
    >
      {present.categories.length > 0 && (
        <FilterGroup title={t.gallery.category}>
          {present.categories.map((c) => (
            <Chip key={c} active={f.category === c} onClick={() => toggleFilter('category', c)}>{c}</Chip>
          ))}
        </FilterGroup>
      )}
      <FilterGroup title={t.gallery.time}>
        {[15, 30, 45, 60, 90].map((m) => (
          <Chip key={m} active={f.maxTime === m} onClick={() => toggleFilter('maxTime', m)}>{t.gallery.upTo(formatTime(m))}</Chip>
        ))}
      </FilterGroup>
      <FilterGroup title={t.gallery.difficulty}>
        {([1, 2, 3] as Difficulty[]).map((d) => (
          <Chip key={d} active={f.difficulty === d} onClick={() => toggleFilter('difficulty', d)}>{t.gallery.upTo(difficultyLabel(d))}</Chip>
        ))}
      </FilterGroup>
      {present.diets.length > 0 && (
        <FilterGroup title={t.gallery.diet}>
          {present.diets.map((d) => (
            <Chip key={d} tone="green" active={f.diet.includes(d)} onClick={() => toggleFilter('diet', d)}>{dietLabel(d)}</Chip>
          ))}
        </FilterGroup>
      )}
      {present.allergens.length > 0 && (
        <FilterGroup title={t.gallery.withoutHeading}>
          {present.allergens.map((a) => (
            <Chip key={a} tone="warn" active={f.without.includes(a)} onClick={() => toggleFilter('without', a)}>{allergenLabel(a)}</Chip>
          ))}
        </FilterGroup>
      )}
      {tags.length > 0 && (
        <FilterGroup title={t.gallery.tags}>
          {tags.map(([tag, n]) => (
            <Chip key={tag} active={f.tags.includes(tag)} onClick={() => toggleFilter('tags', tag)}>
              {tag} <span className="chip-count">{n}</span>
            </Chip>
          ))}
        </FilterGroup>
      )}
    </Sheet>
  )
}
