import { useLayoutEffect, useMemo, useState } from 'react'
import {
  activeCollection, activeData, clearFilters, filterCount, setActiveCollection, setFilters, setSearch, setSort,
  setView, toggleIn, useStore, type SortKey, type ViewMode,
} from '../lib/store.ts'
import { matches, sortRecipes, SORT_LABELS, tagCounts } from '../lib/query.ts'
import { ALLERGEN_LABELS, DIET_LABELS, DIFFICULTY_LABELS, formatTime } from '../lib/labels.ts'
import { ALLERGENS, DIETS, type Difficulty, type Recipe } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { Chip, Empty, Icon, RecipeImage, Sheet, toast, type IconName } from '../components/ui.tsx'
import { ConnectSheet, SyncBadge } from '../components/sync.tsx'
import { addRecipes, isReadOnly } from '../lib/store.ts'
import { sampleRecipes } from '../lib/samples.ts'

const VIEWS: { mode: ViewMode; label: string; icon: IconName }[] = [
  { mode: 'list', label: 'Liste', icon: 'list' },
  { mode: 's', label: 'Kleine Kacheln', icon: 'gridS' },
  { mode: 'm', label: 'Mittlere Kacheln', icon: 'gridM' },
  { mode: 'l', label: 'Große Kacheln', icon: 'gridL' },
]

/** Scrollposition der Galerie über Navigationen hinweg */
let savedScroll = 0

export function Gallery() {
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
  const tags = useMemo(() => tagCounts(recipes), [recipes])
  const count = filterCount(filters)

  // Schnellfilter: gängige Badges, die nicht schon aktiv sind
  const quickTags = tags.slice(0, 8).map(([t]) => t).filter((t) => !filters.tags.includes(t))

  const showFab = !readOnly && recipes.length > 0

  return (
    <div className={showFab ? 'page has-fab' : 'page'}>
      <header className="topbar">
        <button className="collection-switch" onClick={() => setCollOpen(true)}>
          <span className="collection-icon">{collection.icon}</span>
          <span className="collection-name">{collection.name}</span>
          {collections.length > 1 && <Icon name="chevronDown" size={18} />}
        </button>
        <div className="view-switch" role="radiogroup" aria-label="Ansicht">
          {VIEWS.map((v) => (
            <button key={v.mode} role="radio" aria-checked={view === v.mode} aria-label={v.label} title={v.label}
              className={view === v.mode ? 'is-active' : ''} onClick={() => setView(v.mode)}>
              <Icon name={v.icon} size={18} />
            </button>
          ))}
        </div>
      </header>
      <SyncBadge collectionId={collection.id} />

      <div className="search-wrap">
        <label className="search">
          <Icon name="search" size={20} />
          <input
            type="search"
            placeholder="Rezept, Zutat oder Tag suchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            enterKeyHint="search"
          />
          {search && (
            <button className="icon-btn small" onClick={() => setSearch('')} aria-label="Suche leeren">
              <Icon name="close" size={16} />
            </button>
          )}
        </label>
      </div>

      <div className="chip-row" role="toolbar" aria-label="Filter">
        <Chip active={count > 0} onClick={() => setFilterOpen(true)}>
          <Icon name="filter" size={16} /> Filter{count > 0 && ` · ${count}`}
        </Chip>
        <label className="chip chip-select">
          <Icon name="sort" size={16} />
          <span>{SORT_LABELS[sort]}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sortierung">
            {Object.entries(SORT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <ActiveFilterChips />
        {!filters.maxTime && <Chip onClick={() => setFilters((f) => ({ ...f, maxTime: 30 }))}>⏱ bis 30 min</Chip>}
        {!filters.diet.includes('vegetarian') && (
          <Chip onClick={() => setFilters((f) => ({ ...f, diet: [...f.diet, 'vegetarian'] }))}>🥗 Vegetarisch</Chip>
        )}
        {quickTags.map((t) => (
          <Chip key={t} onClick={() => setFilters((f) => ({ ...f, tags: [...f.tags, t] }))}>{t}</Chip>
        ))}
      </div>

      {recipes.length === 0 ? (
        <Empty icon="📭" title="Noch keine Rezepte">
          <p>Leg ein eigenes Rezept an, verbinde eine Sammlung (z.B. per Einladung der Familie) oder probiere die App mit ein paar Beispielen aus.</p>
          <button className="btn primary" onClick={() => setConnectOpen(true)}>Sammlung verbinden</button>
          {!readOnly && <button className="btn" onClick={() => go('/neu')}><Icon name="plus" size={18} /> Rezept anlegen</button>}
          {!readOnly && (
            <button className="btn ghost" onClick={() => { addRecipes(sampleRecipes()); toast('4 Beispielrezepte geladen') }}>Beispielrezepte laden</button>
          )}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon="🔍" title="Nichts gefunden">
          <p>Kein Rezept passt zu Suche und Filtern.</p>
          <button className="btn" onClick={clearFilters}>Filter zurücksetzen</button>
        </Empty>
      ) : (
        <>
          {(count > 0 || search) && <p className="result-count">{shown.length} von {recipes.length} Rezepten</p>}
          {view === 'list' ? (
            <ul className="recipe-list">
              {shown.map((r) => <RecipeRow key={r.id} recipe={r} />)}
            </ul>
          ) : (
            <ul className={`gallery size-${view}`}>
              {shown.map((r) => <RecipeCard key={r.id} recipe={r} />)}
            </ul>
          )}
        </>
      )}

      {showFab && (
        <a className="fab" href="#/neu" aria-label="Neues Rezept" title="Neues Rezept"><Icon name="plus" size={26} /></a>
      )}

      <ConnectSheet open={connectOpen} onClose={() => setConnectOpen(false)} />

      <FilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} recipes={recipes} resultCount={shown.length} />

      <Sheet open={collOpen} onClose={() => setCollOpen(false)} title="Sammlungen">
        <ul className="list">
          {collections.map((c) => (
            <li key={c.id}>
              <button className="list-row" onClick={() => { setActiveCollection(c.id); setCollOpen(false) }}>
                <span className="collection-icon">{c.icon}</span>
                <span className="grow">
                  {c.name}
                  {c.id === defaultId && <span className="tag-default">Standard</span>}
                </span>
                {c.id === collection.id && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn ghost wide" onClick={() => { setCollOpen(false); go('/mehr') }}>Sammlungen verwalten</button>
      </Sheet>
    </div>
  )
}

function RecipeCard({ recipe: r }: { recipe: Recipe }) {
  return (
    <li>
      <a className="card" href={`#/r/${r.id}`}>
        <RecipeImage recipe={r} />
        <div className="card-body">
          <h3>{r.name}</h3>
          <div className="card-meta">
            {r.time_min ? <span><Icon name="clock" size={14} /> {formatTime(r.time_min)}</span> : null}
            {r.diet.length > 0 && (
              <span className="card-diet" title={r.diet.map((d) => DIET_LABELS[d].name).join(', ')}>
                {r.diet.filter((d) => d === 'vegan' || d === 'vegetarian' || d === 'pescetarian').slice(0, 1).map((d) => DIET_LABELS[d].icon)}
              </span>
            )}
          </div>
        </div>
      </a>
    </li>
  )
}

function RecipeRow({ recipe: r }: { recipe: Recipe }) {
  return (
    <li>
      <a className="row-card" href={`#/r/${r.id}`}>
        <RecipeImage recipe={r} className="thumb" />
        <div className="row-body">
          <h3>{r.name}</h3>
          <div className="card-meta">
            {r.time_min ? <span><Icon name="clock" size={14} /> {formatTime(r.time_min)}</span> : null}
            {r.difficulty ? <span>{DIFFICULTY_LABELS[r.difficulty]}</span> : null}
            {r.diet.length > 0 && <span>{r.diet.map((d) => DIET_LABELS[d].icon).join('')}</span>}
          </div>
          {r.tags.length > 0 && <div className="row-tags">{r.tags.slice(0, 4).join(' · ')}</div>}
        </div>
      </a>
    </li>
  )
}

function ActiveFilterChips() {
  const f = useStore((s) => s.filters)
  return (
    <>
      {f.category && <Chip active removable onClick={() => setFilters((x) => ({ ...x, category: undefined }))}>{f.category}</Chip>}
      {f.maxTime && <Chip active removable onClick={() => setFilters((x) => ({ ...x, maxTime: undefined }))}>⏱ bis {f.maxTime} min</Chip>}
      {f.difficulty && (
        <Chip active removable onClick={() => setFilters((x) => ({ ...x, difficulty: undefined }))}>
          bis {DIFFICULTY_LABELS[f.difficulty]}
        </Chip>
      )}
      {f.diet.map((d) => (
        <Chip key={d} active removable onClick={() => setFilters((x) => ({ ...x, diet: toggleIn(x.diet, d) }))}>
          {DIET_LABELS[d].icon} {DIET_LABELS[d].name}
        </Chip>
      ))}
      {f.without.map((a) => (
        <Chip key={a} active tone="warn" removable onClick={() => setFilters((x) => ({ ...x, without: toggleIn(x.without, a) }))}>
          ohne {ALLERGEN_LABELS[a].name}
        </Chip>
      ))}
      {f.tags.map((t) => (
        <Chip key={t} active removable onClick={() => setFilters((x) => ({ ...x, tags: toggleIn(x.tags, t) }))}>{t}</Chip>
      ))}
    </>
  )
}

function FilterSheet({ open, onClose, recipes, resultCount }: { open: boolean; onClose: () => void; recipes: Recipe[]; resultCount: number }) {
  const f = useStore((s) => s.filters)
  const categories = useMemo(() => [...new Set(recipes.map((r) => r.category).filter(Boolean) as string[])].sort(), [recipes])
  const presentDiets = DIETS.filter((d) => recipes.some((r) => r.diet.includes(d)))
  const presentAllergens = ALLERGENS.filter((a) => recipes.some((r) => r.allergens.includes(a)))
  const tags = useMemo(() => tagCounts(recipes), [recipes])

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filter"
      footer={
        <div className="row gap">
          <button className="btn" onClick={clearFilters}>Zurücksetzen</button>
          <button className="btn primary grow" onClick={onClose}>{resultCount} Rezepte anzeigen</button>
        </div>
      }
    >
      {categories.length > 0 && (
        <section className="filter-group">
          <h3>Kategorie</h3>
          <div className="chips">
            {categories.map((c) => (
              <Chip key={c} active={f.category === c} onClick={() => setFilters((x) => ({ ...x, category: x.category === c ? undefined : c }))}>{c}</Chip>
            ))}
          </div>
        </section>
      )}
      <section className="filter-group">
        <h3>Zeit</h3>
        <div className="chips">
          {[15, 30, 45, 60, 90].map((m) => (
            <Chip key={m} active={f.maxTime === m} onClick={() => setFilters((x) => ({ ...x, maxTime: x.maxTime === m ? undefined : m }))}>
              bis {formatTime(m)}
            </Chip>
          ))}
        </div>
      </section>
      <section className="filter-group">
        <h3>Schwierigkeit</h3>
        <div className="chips">
          {([1, 2, 3] as Difficulty[]).map((d) => (
            <Chip key={d} active={f.difficulty === d} onClick={() => setFilters((x) => ({ ...x, difficulty: x.difficulty === d ? undefined : d }))}>
              bis {DIFFICULTY_LABELS[d]}
            </Chip>
          ))}
        </div>
      </section>
      {presentDiets.length > 0 && (
        <section className="filter-group">
          <h3>Ernährung</h3>
          <div className="chips">
            {presentDiets.map((d) => (
              <Chip key={d} tone="green" active={f.diet.includes(d)} onClick={() => setFilters((x) => ({ ...x, diet: toggleIn(x.diet, d) }))}>
                {DIET_LABELS[d].icon} {DIET_LABELS[d].name}
              </Chip>
            ))}
          </div>
        </section>
      )}
      {presentAllergens.length > 0 && (
        <section className="filter-group">
          <h3>Ohne</h3>
          <div className="chips">
            {presentAllergens.map((a) => (
              <Chip key={a} tone="warn" active={f.without.includes(a)} onClick={() => setFilters((x) => ({ ...x, without: toggleIn(x.without, a) }))}>
                {ALLERGEN_LABELS[a].icon} {ALLERGEN_LABELS[a].name}
              </Chip>
            ))}
          </div>
        </section>
      )}
      {tags.length > 0 && (
        <section className="filter-group">
          <h3>Tags</h3>
          <div className="chips">
            {tags.map(([t, n]) => (
              <Chip key={t} active={f.tags.includes(t)} onClick={() => setFilters((x) => ({ ...x, tags: toggleIn(x.tags, t) }))}>
                {t} <span className="chip-count">{n}</span>
              </Chip>
            ))}
          </div>
        </section>
      )}
    </Sheet>
  )
}
