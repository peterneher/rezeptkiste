import { useEffect } from 'react'
import { useRoute } from './lib/router.ts'
import { activeData, useStore } from './lib/store.ts'
import { Icon, Toaster, type IconName } from './components/ui.tsx'
import { Gallery } from './views/Gallery.tsx'
import { RecipeView } from './views/RecipeView.tsx'
import { RecipeEditor } from './views/RecipeEditor.tsx'
import { CookMode } from './views/CookMode.tsx'
import { Planner } from './views/Planner.tsx'
import { Shopping } from './views/Shopping.tsx'
import { More } from './views/More.tsx'
import { InvitePage } from './views/InvitePage.tsx'
import { BringInvitePage } from './components/bring.tsx'

const TABS: { path: string; label: string; icon: IconName; match: (p: string[]) => boolean }[] = [
  { path: '/', label: 'Rezepte', icon: 'book', match: (p) => p.length === 0 || p[0] === 'r' },
  { path: '/plan', label: 'Woche', icon: 'calendar', match: (p) => p[0] === 'plan' },
  { path: '/einkauf', label: 'Einkauf', icon: 'cart', match: (p) => p[0] === 'einkauf' },
  { path: '/mehr', label: 'Mehr', icon: 'more', match: (p) => p[0] === 'mehr' },
]

export function App() {
  const route = useRoute()
  const ready = useStore((s) => s.ready)
  const openItems = useStore((s) => activeData(s).shopping.filter((i) => !i.done).length)

  // Unterseiten oben beginnen (Galerie und Rezept regeln das selbst)
  useEffect(() => {
    if (route[0] && route[0] !== 'r') window.scrollTo(0, 0)
  }, [route[0]])

  if (!ready) return <div className="splash" aria-busy="true" />

  const cooking = route[0] === 'r' && route[2] === 'kochen'
  const editing = (route[0] === 'r' && route[2] === 'bearbeiten') || route[0] === 'neu'
  let page
  if (route[0] === 'r' && route[1]) {
    page = cooking ? <CookMode id={route[1]} /> : editing ? <RecipeEditor key={route[1]} id={route[1]} /> : <RecipeView id={route[1]} />
  }
  else if (route[0] === 'neu') page = <RecipeEditor key="neu" />
  else if (route[0] === 'plan') page = <Planner />
  else if (route[0] === 'einkauf') page = <Shopping />
  else if (route[0] === 'mehr') page = <More />
  else if (route[0] === 'einladen') page = <InvitePage code={route.slice(1).join('/')} />
  else if (route[0] === 'bring') page = <BringInvitePage code={route.slice(1).join('/')} />
  else page = <Gallery />

  return (
    <>
      <div className={cooking ? 'app is-cooking' : editing ? 'app is-editing' : 'app'}>{page}</div>
      {!cooking && !editing && (
        <nav className="tabbar" aria-label="Hauptnavigation">
          {TABS.map((t) => {
            const on = t.match(route)
            return (
              <a key={t.path} href={`#${t.path}`} className={on ? 'tab is-active' : 'tab'} aria-current={on ? 'page' : undefined}>
                <span className="tab-icon">
                  <Icon name={t.icon} size={24} />
                  {t.path === '/einkauf' && openItems > 0 && <span className="tab-badge">{openItems}</span>}
                </span>
                <span className="tab-label">{t.label}</span>
              </a>
            )
          })}
        </nav>
      )}
      <Toaster />
    </>
  )
}
