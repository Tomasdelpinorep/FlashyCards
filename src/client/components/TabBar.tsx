import { NavLink, useLocation } from 'react-router'
import { messages, useT } from '../lib/i18n'
import { useKeyboard } from '../lib/keyboard'

const M = messages(
  { main: 'Main', home: 'Home', words: 'Words', settings: 'Settings' },
  { main: 'Principal', home: 'Inicio', words: 'Palabras', settings: 'Ajustes' },
)

const TABS = [
  { to: '/', key: 'home' as const, icon: 'M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z' },
  { to: '/words', key: 'words' as const, icon: 'M4 5h16M4 10h16M4 15h10M4 20h7' },
  {
    to: '/settings',
    key: 'settings' as const,
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  },
]

export function TabBar() {
  const t = useT(M)
  // Hidden while typing: on Android it would sit on top of the keyboard and hide the answer box.
  const keyboard = useKeyboard()
  const { pathname } = useLocation()
  if (keyboard.open) return null
  // The sliding indicator over the active tab (none on Learn, Train, Add words…).
  const active = TABS.findIndex((tab) => (tab.to === '/' ? pathname === '/' : pathname.startsWith(tab.to)))
  return (
    <nav
      aria-label={t.main}
      className="fixed inset-x-0 bottom-0 z-10 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95"
    >
      <ul className="relative mx-auto flex max-w-[480px]">
        <li
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 left-0 flex w-1/3 justify-center transition duration-300 ease-out ${active < 0 ? 'opacity-0' : ''}`}
          style={{ transform: `translateX(${Math.max(0, active) * 100}%)` }}
        >
          <span className="h-0.5 w-10 rounded-full bg-zinc-900 dark:bg-zinc-100" />
        </li>
        {TABS.map((tab) => (
          <li key={tab.to} className="flex-1">
            <NavLink
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) =>
                `group flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors duration-200 ${
                  isActive ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400'
                }`
              }
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6 transition-transform duration-200 ease-out group-active:scale-90 group-aria-[current=page]:scale-110" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={tab.icon} />
              </svg>
              {t[tab.key]}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
