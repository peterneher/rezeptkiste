import { useLayoutEffect, useMemo, useState } from 'react'
import {
  activeCollection, activeData, clearFilters, filterCount, setActiveCollection, setFilters, setSearch, setSort,
  setView, toggleIn, useStore, type SortKey, type ViewMode,
} from '../lib/store.ts'
import { matches, sortRecipes, SORT_KEYS, tagCounts } from '../lib/query.ts'
import { ALLERGEN_LABELS, DIET_LABELS, difficultyLabel, formatTime } from '../lib/labels.ts'
import { ALLERGENS, DIETS, type Difficulty, type Recipe } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { locale, useT } from '../lib/i18n.ts'
import { groupRecipes } from '../lib/groups.ts'
import { Chip, Empty, Icon, RecipeImage, Sheet, toast, type IconName } from '../components/ui.tsx'
import { ConnectSheet, SyncBadge } from '../components/sync.tsx'
import { addRecipes, isReadOnly } from '../lib/store.ts'
import { sampleRecipes } from '../lib/samples.ts'

const VIEWS: { mode: ViewMode; icon: IconName }[] = [
  { mode: 'list', icon: 'list' },
  { mode: 's', icon: 'gridS' },
  { mode: 'm', icon: 'gridM' },
  { mode: 'l', icon: 'gridL' },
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
  const groups = useMemo(
    () => (sort === 'group' ? groupRecipes(shown, (k) => t.labels.groups[k], locale()) : undefined),
    [shown, sort, t],
  )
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
        <div className="view-switch" role="radiogroup" aria-label={t.gallery.viewAria}>
          {VIEWS.map((v) => (
            <button key={v.mode} role="radio" aria-checked={view === v.mode} aria-label={t.gallery.views[v.mode]} title={t.gallery.views[v.mode]}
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
        {!filters.maxTime && <Chip onClick={() => setFilters((f) => ({ ...f, maxTime: 30 }))}>⏱ {t.gallery.upTo(formatTime(30))}</Chip>}
        {!filters.diet.includes('vegetarian') && (
          <Chip onClick={() => setFilters((f) => ({ ...f, diet: [...f.diet, 'vegetarian'] }))}>{DIET_LABELS.vegetarian.icon} {DIET_LABELS.vegetarian.name}</Chip>
        )}
        {quickTags.map((tag) => (
          <Chip key={tag} onClick={() => setFilters((f) => ({ ...f, tags: [...f.tags, tag] }))}>{tag}</Chip>
        ))}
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
                  {t.labels.groups[g.key]} <span className="group-count">{g.recipes.length}</span>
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

      <FilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} recipes={recipes} resultCount={shown.length} />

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
            {r.difficulty ? <span>{difficultyLabel(r.difficulty)}</span> : null}
            {r.diet.length > 0 && <span>{r.diet.map((d) => DIET_LABELS[d].icon).join('')}</span>}
          </div>
          {r.tags.length > 0 && <div className="row-tags">{r.tags.slice(0, 4).join(' · ')}</div>}
        </div>
      </a>
    </li>
  )
}

function ActiveFilterChips() {
  const t = useT()
  const f = useStore((s) => s.filters)
  return (
    <>
      {f.category && <Chip active removable onClick={() => setFilters((x) => ({ ...x, category: undefined }))}>{f.category}</Chip>}
      {f.maxTime && <Chip active removable onClick={() => setFilters((x) => ({ ...x, maxTime: undefined }))}>⏱ {t.gallery.upTo(formatTime(f.maxTime))}</Chip>}
      {f.difficulty && (
        <Chip active removable onClick={() => setFilters((x) => ({ ...x, difficulty: undefined }))}>
          {t.gallery.upTo(difficultyLabel(f.difficulty))}
        </Chip>
      )}
      {f.diet.map((d) => (
        <Chip key={d} active removable onClick={() => setFilters((x) => ({ ...x, diet: toggleIn(x.diet, d) }))}>
          {DIET_LABELS[d].icon} {DIET_LABELS[d].name}
        </Chip>
      ))}
      {f.without.map((a) => (
        <Chip key={a} active tone="warn" removable onClick={() => setFilters((x) => ({ ...x, without: toggleIn(x.without, a) }))}>
          {t.gallery.without(ALLERGEN_LABELS[a].name)}
        </Chip>
      ))}
      {f.tags.map((tag) => (
        <Chip key={tag} active removable onClick={() => setFilters((x) => ({ ...x, tags: toggleIn(x.tags, tag) }))}>{tag}</Chip>
      ))}
    </>
  )
}

function FilterSheet({ open, onClose, recipes, resultCount }: { open: boolean; onClose: () => void; recipes: Recipe[]; resultCount: number }) {
  const t = useT()
  const f = useStore((s) => s.filters)
  const categories = useMemo(() => [...new Set(recipes.map((r) => r.category).filter(Boolean) as string[])].sort(), [recipes])
  const presentDiets = DIETS.filter((d) => recipes.some((r) => r.diet.includes(d)))
  const presentAllergens = ALLERGENS.filter((a) => recipes.some((r) => r.allergens.includes(a)))
  const tags = useMemo(() => tagCounts(recipes), [recipes])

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
      {categories.length > 0 && (
        <section className="filter-group">
          <h3>{t.gallery.category}</h3>
          <div className="chips">
            {categories.map((c) => (
              <Chip key={c} active={f.category === c} onClick={() => setFilters((x) => ({ ...x, category: x.category === c ? undefined : c }))}>{c}</Chip>
            ))}
          </div>
        </section>
      )}
      <section className="filter-group">
        <h3>{t.gallery.time}</h3>
        <div className="chips">
          {[15, 30, 45, 60, 90].map((m) => (
            <Chip key={m} active={f.maxTime === m} onClick={() => setFilters((x) => ({ ...x, maxTime: x.maxTime === m ? undefined : m }))}>
              {t.gallery.upTo(formatTime(m))}
            </Chip>
          ))}
        </div>
      </section>
      <section className="filter-group">
        <h3>{t.gallery.difficulty}</h3>
        <div className="chips">
          {([1, 2, 3] as Difficulty[]).map((d) => (
            <Chip key={d} active={f.difficulty === d} onClick={() => setFilters((x) => ({ ...x, difficulty: x.difficulty === d ? undefined : d }))}>
              {t.gallery.upTo(difficultyLabel(d))}
            </Chip>
          ))}
        </div>
      </section>
      {presentDiets.length > 0 && (
        <section className="filter-group">
          <h3>{t.gallery.diet}</h3>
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
          <h3>{t.gallery.withoutHeading}</h3>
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
          <h3>{t.gallery.tags}</h3>
          <div className="chips">
            {tags.map(([tag, n]) => (
              <Chip key={tag} active={f.tags.includes(tag)} onClick={() => setFilters((x) => ({ ...x, tags: toggleIn(x.tags, tag) }))}>
                {tag} <span className="chip-count">{n}</span>
              </Chip>
            ))}
          </div>
        </section>
      )}
    </Sheet>
  )
}
