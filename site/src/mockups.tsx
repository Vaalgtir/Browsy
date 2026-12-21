import type { CSSProperties, ReactNode } from 'react'

/**
 * Maquettes de l'interface de Browsy, en HTML et CSS : nettes à toutes les tailles, en clair comme en sombre,
 * sans capture à régénérer. Elles reprennent la sidebar, la Command bar, Split View, Peek, la barre du Developer Mode…
 */

type Appearance = 'light' | 'dark'

const SITES = {
  code: { letter: '◆', color: '#24292f', label: 'Vaalgtir/Browsy' },
  docs: { letter: 'D', color: '#2f6fdb', label: 'Documentation Electron' },
  ciu: { letter: 'C', color: '#d97706', label: 'Can I use' },
  node: { letter: 'N', color: '#3c873a', label: 'Node.js Docs' },
  vite: { letter: 'V', color: '#8b5cf6', label: 'Getting Started | Vite' },
  wiki: { letter: 'W', color: '#52525b', label: 'Navigateur web' },
  design: { letter: 'F', color: '#e2487c', label: 'Maquettes' },
  notes: { letter: 'N', color: '#111827', label: 'Notes' },
  mail: { letter: 'M', color: '#dc2626', label: 'Mail' },
} as const
type SiteId = keyof typeof SITES

export function Favicon({ site, size = 14 }: { site: SiteId; size?: number }) {
  const s = SITES[site]
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-[4px] font-bold text-white"
      style={{ width: size, height: size, background: s.color, fontSize: size * 0.62, lineHeight: 1 }}
      aria-hidden="true"
    >
      {s.letter}
    </span>
  )
}

function Lights() {
  return (
    <span className="flex gap-[6px]">
      {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
        <span key={c} className="h-[9px] w-[9px] rounded-full" style={{ background: c }} />
      ))}
    </span>
  )
}

function Row({ site, active, indent, children }: { site?: SiteId; active?: boolean; indent?: boolean; children?: ReactNode }) {
  return (
    <div className={`flex h-[24px] items-center gap-2 rounded-md px-2 ${active ? 'mock-row shadow-sm' : ''} ${indent ? 'ml-3' : ''}`}>
      {site && <Favicon site={site} size={12} />}
      <span className="truncate">{children ?? (site ? SITES[site].label : '')}</span>
    </div>
  )
}

/** Sidebar : barre d'adresse, favoris, Space, dossier, épinglés, onglets du jour. */
export function SidebarMock({ space = 'Dev', active = 'code', compact }: { space?: string; active?: SiteId; compact?: boolean }) {
  return (
    <div className="mock-sidebar flex h-full flex-col gap-2 p-2.5 pt-2">
      <div className="flex h-[18px] items-center justify-between">
        <Lights />
        <span className="mock-muted text-[10px]">‹ ›</span>
      </div>
      <div className="mock-field flex h-[26px] items-center rounded-md px-2 text-[11px]">github.com</div>
      <div className="grid grid-cols-3 gap-1.5">
        {(['code', 'design', 'notes', 'mail', 'docs', 'node'] as SiteId[]).slice(0, compact ? 3 : 6).map((s) => (
          <span key={s} className="mock-field grid h-[26px] place-items-center rounded-md">
            <Favicon site={s} size={13} />
          </span>
        ))}
      </div>
      <div className="mock-muted mt-1 px-2 text-[10.5px] font-medium">⚡ {space}</div>
      <Row>
        <span className="mock-muted">▾</span> Browsy
      </Row>
      <Row site="docs" indent />
      <Row site="ciu" />
      <div className="mock-line mx-2 my-1 h-px" />
      <Row>
        <span className="mock-muted">＋ Nouvel onglet</span>
      </Row>
      {(['code', 'node', 'vite', 'wiki'] as SiteId[]).slice(0, compact ? 2 : 4).map((s) => (
        <Row key={s} site={s} active={s === active} />
      ))}
      <div className="mt-auto flex items-center justify-center gap-2 pb-0.5">
        {['#7c8cff', '#f19cc7', '#5b5f8f'].map((c, i) => (
          <span key={c} className="h-[6px] w-[6px] rounded-full" style={{ background: c, opacity: i === 0 ? 1 : 0.45 }} />
        ))}
      </div>
    </div>
  )
}

/** Page web générique (squelette) : barre de navigation, titre, paragraphes, cartes. */
export function PageMock({ tint = '#2f6fdb', dense }: { tint?: string; dense?: boolean }) {
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <span className="h-4 w-4 rounded" style={{ background: tint }} />
        <span className="mock-skeleton h-2.5 w-16" />
        <span className="mock-skeleton ml-auto h-2.5 w-10" />
        <span className="mock-skeleton h-2.5 w-10" />
      </div>
      <span className="mock-skeleton mt-2 h-4 w-3/5" />
      <span className="mock-skeleton h-2.5 w-4/5" />
      <span className="mock-skeleton h-2.5 w-2/3" />
      <div className={`mt-2 grid gap-2 ${dense ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {[0, 1, 2].slice(0, dense ? 2 : 3).map((i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-lg p-2.5" style={{ background: `color-mix(in oklab, ${tint} ${10 - i * 2}%, transparent)` }}>
            <span className="mock-skeleton h-2.5 w-1/2" />
            <span className="mock-skeleton h-2 w-full" />
            <span className="mock-skeleton h-2 w-4/5" />
          </div>
        ))}
      </div>
      <span className="mock-skeleton mt-1 h-2.5 w-3/4" />
      <span className="mock-skeleton h-2.5 w-1/2" />
    </div>
  )
}

/** Fenêtre complète : sidebar à gauche, carte de la page à droite. */
export function BrowserMock({
  appearance = 'light',
  children,
  sidebar,
  className,
  style,
}: {
  appearance?: Appearance
  children?: ReactNode
  sidebar?: ReactNode
  className?: string
  style?: CSSProperties
}) {
  return (
    <div data-appearance={appearance} className={`mock mock-sidebar grid aspect-[16/10] grid-cols-[30%_1fr] select-none ${className ?? ''}`} style={style} aria-hidden="true">
      {sidebar ?? <SidebarMock />}
      <div className="relative min-w-0 py-2 pr-2">
        <div className="mock-card relative h-full overflow-hidden">{children ?? <PageMock />}</div>
      </div>
    </div>
  )
}

/** Command bar (⌘T) ouverte par-dessus la page, avec ses suggestions. */
export function CommandBarMock() {
  const items: { icon: ReactNode; text: string; hint: string; active?: boolean }[] = [
    { icon: <span className="mock-muted">⌕</span>, text: 'react hooks', hint: 'Rechercher sur Google', active: true },
    { icon: <Favicon site="node" size={12} />, text: 'Node.js Docs', hint: 'Passer à cet onglet' },
    { icon: <span className="mock-muted">↺</span>, text: 'react.dev/reference/react/hooks', hint: 'Historique' },
    { icon: <span className="mock-muted">⌘</span>, text: 'Nouvelle fenêtre privée', hint: '⇧⌘N' },
  ]
  return (
    <BrowserMock>
      <PageMock />
      <div className="absolute inset-0 bg-black/10" />
      <div className="mock-surface absolute top-[14%] left-1/2 w-[76%] -translate-x-1/2 overflow-hidden">
        <div className="flex h-9 items-center gap-2 px-3 text-[13px]">
          <span className="mock-muted">⌕</span> react hooks<span className="h-4 w-px animate-pulse bg-current" />
        </div>
        <div className="mock-line h-px" />
        <div className="flex flex-col gap-0.5 p-1.5">
          {items.map((i) => (
            <div key={i.text} className={`flex h-[26px] items-center gap-2 rounded-md px-2 ${i.active ? 'mock-row' : ''}`}>
              {i.icon}
              <span className="truncate">{i.text}</span>
              <span className="mock-muted ml-auto shrink-0 text-[10.5px]">{i.hint}</span>
            </div>
          ))}
        </div>
      </div>
    </BrowserMock>
  )
}

/** Split View : deux onglets côte à côte dans la même carte. */
export function SplitMock() {
  return (
    <BrowserMock sidebar={<SidebarMock active="node" />}>
      <div className="grid h-full grid-cols-2 gap-1.5 bg-[var(--mock-line)] p-0">
        <div className="mock-card overflow-hidden rounded-none">
          <PageMock tint="#3c873a" dense />
        </div>
        <div className="mock-card overflow-hidden rounded-none">
          <PageMock tint="#8b5cf6" dense />
        </div>
      </div>
    </BrowserMock>
  )
}

/** Peek : un lien ouvert dans un panneau par-dessus la page floutée. */
export function PeekMock() {
  return (
    <BrowserMock>
      <div className="h-full blur-[2px]">
        <PageMock />
      </div>
      <div className="absolute inset-0 bg-black/15" />
      <div className="mock-surface absolute inset-x-[9%] top-[7%] bottom-0 overflow-hidden rounded-b-none">
        <div className="flex h-7 items-center gap-2 px-3 text-[11px]">
          <Favicon site="wiki" size={12} />
          <span className="truncate">fr.wikipedia.org</span>
          <span className="mock-muted ml-auto">⤢ Ouvrir en onglet</span>
        </div>
        <div className="mock-line h-px" />
        <PageMock tint="#52525b" dense />
      </div>
    </BrowserMock>
  )
}

/** Trois Spaces, chacun avec son thème : on passe de l'un à l'autre en glissant deux doigts. */
export function SpacesMock() {
  const spaces = [
    { name: 'Dev', appearance: 'light' as const, sb: 'linear-gradient(160deg, #c9d2ff, #e3d6ff)' },
    { name: 'Perso', appearance: 'light' as const, sb: 'linear-gradient(160deg, #ffd0e6, #ffd9c7)' },
    { name: 'Design', appearance: 'dark' as const, sb: 'linear-gradient(160deg, #2e3159, #4a2f4d)' },
  ]
  return (
    <div className="grid grid-cols-3 gap-3" aria-hidden="true">
      {spaces.map((s, i) => (
        <div
          key={s.name}
          data-appearance={s.appearance}
          className="mock h-[300px] overflow-hidden rounded-xl border border-line shadow-lg"
          style={{ '--sb': s.sb, transform: `translateY(${i === 1 ? -14 : 0}px)` } as CSSProperties}
        >
          <SidebarMock space={s.name} active={(['code', 'wiki', 'vite'] as SiteId[])[i]} compact />
        </div>
      ))}
    </div>
  )
}

/** Contrôles du site : sécurité, zoom, extensions épinglées, permissions. */
export function SiteControlsMock() {
  return (
    <div data-appearance="light" className="mock mock-surface w-[280px] p-3" aria-hidden="true">
      <div className="flex items-center gap-2">
        <Favicon site="code" size={18} />
        <div className="flex flex-col">
          <strong className="text-[12.5px]">github.com</strong>
          <span className="mock-muted text-[10.5px]">🔒 Connexion sécurisée</span>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {['#e2487c', '#2f6fdb', '#16a34a', '#d97706'].map((c, i) => (
          <span key={c} className="mock-row grid h-11 place-items-center rounded-lg">
            <span className="h-5 w-5 rounded-md" style={{ background: c, opacity: i === 3 ? 0.35 : 1 }} />
          </span>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-1">
        {[
          ['Caméra', 'Autorisé'],
          ['Notifications', 'Bloqué'],
          ['Zoom', '110 %'],
        ].map(([k, v]) => (
          <div key={k} className="flex h-6 items-center justify-between">
            <span>{k}</span>
            <span className="mock-muted">{v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Developer Mode : barre au-dessus de la page, URL complète, erreurs de la console, DevTools. */
export function DevModeMock() {
  return (
    <BrowserMock appearance="dark" sidebar={<SidebarMock space="Dev" active="vite" />}>
      <div className="flex h-8 items-center gap-2 border-b border-white/10 bg-[#26262a] px-3 font-mono text-[11px] text-white/85">
        <span className="h-2 w-2 rounded-full bg-[#28c840]" />
        http://localhost:5173/dashboard?tab=stats
        <span className="ml-auto flex items-center gap-2 font-sans">
          <span className="rounded bg-[#ff6b61]/20 px-1.5 text-[#ff9d96]">2 erreurs</span>
          <span className="rounded bg-[#febc2e]/20 px-1.5 text-[#ffd98a]">1 avertissement</span>
          <span className="text-white/60">↻</span>
          <span className="text-white/60">⌥⌘I</span>
        </span>
      </div>
      <PageMock tint="#8b5cf6" />
    </BrowserMock>
  )
}

/** Routage des liens : règles qui décident où s'ouvrent les liens venus d'autres applications. */
export function LinksMock() {
  const rules = [
    ['Le domaine est', 'github.com', 'Space « Dev »'],
    ["L'adresse contient", 'meet.google', 'Mini-fenêtre'],
    ['Le domaine est', 'figma.com', 'Space « Design »'],
  ]
  return (
    <div className="mock w-full max-w-[460px] rounded-xl border border-line bg-bg p-4 shadow-lg" aria-hidden="true" style={{ '--mock-row': 'var(--chip)' } as CSSProperties}>
      <div className="text-[15px] font-semibold text-strong">Liens</div>
      <p className="mt-1 mb-3 text-[11.5px] text-muted">Où s'ouvrent les liens venus de Slack, Mail, ou de ton terminal.</p>
      <div className="flex flex-col gap-1.5 text-ink">
        {rules.map(([kind, value, dest]) => (
          <div key={value} className="flex h-8 items-center gap-2 rounded-lg bg-chip px-2.5">
            <span className="text-muted">{kind}</span>
            <span className="rounded bg-bg px-1.5 font-mono text-[11px]">{value}</span>
            <span className="ml-auto text-muted">→</span>
            <span className="font-medium text-strong">{dest}</span>
          </div>
        ))}
        <div className="mt-1 flex h-8 items-center gap-2 rounded-lg border border-dashed border-line px-2.5 text-muted">
          Sinon : <span className="font-medium text-strong">le dernier Space utilisé</span>
        </div>
      </div>
    </div>
  )
}

/** Pop-up de mise à jour, en bas à gauche de la fenêtre. */
export function UpdateMock({ version }: { version: string }) {
  return (
    <div className="mock mock-surface w-[300px] p-3" aria-hidden="true">
      <div className="flex items-center gap-2.5">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#3b6cff] text-white">↓</span>
        <div className="flex flex-col">
          <strong className="text-[12.5px]">Browsy {version} est disponible</strong>
          <span className="mock-muted text-[10.5px]">Les nouveautés s'affichent avant d'installer</span>
        </div>
      </div>
      <div className="mt-2.5 flex justify-end gap-1.5">
        <span className="mock-row rounded-md px-2.5 py-1 text-[11px] font-medium">Fermer</span>
        <span className="rounded-md bg-[#3b6cff] px-2.5 py-1 text-[11px] font-medium text-white">Télécharger et mettre à jour</span>
      </div>
    </div>
  )
}
