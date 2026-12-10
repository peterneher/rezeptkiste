import { Suspense, use, useEffect, type ComponentType } from 'react'
import { useRoute } from './lib/router.ts'
import { activeData, useStore } from './lib/store.ts'
import { Icon, Toaster, type IconName } from './components/ui.tsx'
import { Gallery } from './views/Gallery.tsx'
import { RecipeView } from './views/RecipeView.tsx'
import { Shopping } from './views/Shopping.tsx'
import { More } from './views/More.tsx'
import { InvitePage } from './views/InvitePage.tsx'
import { BringInvitePage } from './components/bring.tsx'
import { TimerAlert } from './components/timers.tsx'
import { useT, type Messages } from './lib/i18n.ts'
import { shareUrlFromRoute } from './lib/recipeImport.ts'

/**
 * Seite als eigener Chunk (kleinerer Start): lädt beim ersten Zeigen – bis dahin zeigt Suspense nichts – oder
 * vorher per preload(). Anders als bei React.lazy zeichnet eine schon geladene Seite sofort, ein Wechsel zeigt
 * also kein leeres Bild. Offline hält der Service Worker alle Chunks vor (Workbox: alle .js-Dateien).
 */
function lazyView<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | undefined
  let loading: Promise<ComponentType<P>> | undefined
  const preload = () =>
    (loading ??= load().then(
      (view) => (loaded = view),
      (e) => {
        loading = undefined // nächster Versuch lädt neu
        throw e
      },
    ))
  function LazyView(props: P) {
    const View = loaded ?? use(preload())
    return <View {...props} />
  }
  return Object.assign(LazyView, { preload })
}

// Gleich nach dem Start vorgeladen. Im Start-Chunk bleiben Galerie, Rezept, Einkaufsliste (klein), Einladungen
// (Ziel geteilter Links) und „Mehr“: dort muss „Jetzt aktualisieren“ auch dann erreichbar sein, wenn ein Chunk
// nicht lädt – und die Seite ist klein.
const RecipeEditor = lazyView(() => import('./views/RecipeEditor.tsx').then((m) => m.RecipeEditor))
const CookMode = lazyView(() => import('./views/CookMode.tsx').then((m) => m.CookMode))
const Planner = lazyView(() => import('./views/Planner.tsx').then((m) => m.Planner))
const LAZY_VIEWS = [RecipeEditor, CookMode, Planner]

/** im Leerlauf nach dem ersten Zeichnen (Safari kennt requestIdleCallback nicht: kurz danach) */
const whenIdle = (fn: () => void) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200)

const TABS: { path: string; label: keyof Messages['nav']; icon: IconName; match: (p: string[]) => boolean }[] = [
  { path: '/', label: 'recipes', icon: 'book', match: (p) => p.length === 0 || p[0] === 'r' },
  { path: '/plan', label: 'week', icon: 'calendar', match: (p) => p[0] === 'plan' },
  { path: '/einkauf', label: 'shopping', icon: 'cart', match: (p) => p[0] === 'einkauf' },
  { path: '/mehr', label: 'more', icon: 'more', match: (p) => p[0] === 'mehr' },
]

export function App() {
  // abonniert die Sprache: ein Wechsel zeichnet die ganze App neu
  const t = useT()
  const route = useRoute()
  const ready = useStore((s) => s.ready)
  const openItems = useStore((s) => activeData(s).shopping.filter((i) => !i.done).length)

  // Unterseiten oben beginnen (Galerie und Rezept regeln das selbst)
  useEffect(() => {
    if (route[0] && route[0] !== 'r') window.scrollTo(0, 0)
  }, [route[0]])

  useEffect(() => {
    if (ready) whenIdle(() => LAZY_VIEWS.forEach((view) => view.preload().catch(() => {})))
  }, [ready])

  if (!ready) return <div className="splash" aria-busy="true" />

  const cooking = route[0] === 'r' && route[2] === 'kochen'
  const editing = (route[0] === 'r' && route[2] === 'bearbeiten') || route[0] === 'neu'
  const tabbar = !cooking && !editing
  let page
  if (route[0] === 'r' && route[1]) {
    page = cooking ? <CookMode id={route[1]} /> : editing ? <RecipeEditor key={route[1]} id={route[1]} /> : <RecipeView key={route[1]} id={route[1]} />
  }
  else if (route[0] === 'neu') {
    // #/neu/import/<Adresse, kodiert>: per „Teilen“ geschickter Link – gleich importieren.
    // Gleicher key: der Editor ersetzt die Route gleich durch #/neu und bleibt dabei bestehen.
    const importUrl = route[1] === 'import' ? shareUrlFromRoute(route[2]) : undefined
    page = <RecipeEditor key="neu" importUrl={importUrl} />
  }
  else if (route[0] === 'plan') page = <Planner />
  else if (route[0] === 'einkauf') page = <Shopping />
  else if (route[0] === 'mehr') page = <More />
  else if (route[0] === 'einladen') page = <InvitePage code={route.slice(1).join('/')} />
  else if (route[0] === 'bring') page = <BringInvitePage code={route.slice(1).join('/')} />
  else page = <Gallery />

  return (
    <>
      <div className={tabbar ? 'app has-tabbar' : 'app'}>
        <Suspense fallback={null}>{page}</Suspense>
      </div>
      {!cooking && <TimerAlert />}
      {tabbar && (
        <nav className="tabbar" aria-label={t.nav.label}>
          {TABS.map((tab) => {
            const on = tab.match(route)
            return (
              <a key={tab.path} href={`#${tab.path}`} className={on ? 'tab is-active' : 'tab'} aria-current={on ? 'page' : undefined}>
                <span className="tab-icon">
                  <Icon name={tab.icon} size={24} />
                  {tab.path === '/einkauf' && openItems > 0 && <span className="tab-badge">{openItems}</span>}
                </span>
                <span className="tab-label">{t.nav[tab.label]}</span>
              </a>
            )
          })}
        </nav>
      )}
      <Toaster />
    </>
  )
}
