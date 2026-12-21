import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { BrowserMock, CommandBarMock, DevModeMock, LinksMock, PeekMock, SiteControlsMock, SpacesMock, SplitMock, UpdateMock } from './mockups'
import { DOWNLOAD_URL, INSTALL_COMMAND, RELEASE_DATE, RELEASES, RELEASES_URL, REPO_URL, VERSION, formatDate } from './release'
import { useTheme } from './theme'

/**
 * Landing de Browsy, sur le modèle de celle de Booky : une section par grande fonctionnalité,
 * l'open source mis en avant, l'installation en une commande et le changelog.
 */

const SECTIONS = [
  { id: 'sidebar', n: '01', name: 'Sidebar et Spaces', line: 'Les onglets rangés à gauche', tint: '#6e7bf2' },
  { id: 'command', n: '02', name: 'Command bar', line: 'Tout au clavier, avec ⌘T', tint: '#e2487c' },
  { id: 'split', n: '03', name: 'Split View et Peek', line: 'Plusieurs pages à la fois', tint: '#16a34a' },
  { id: 'profils', n: '04', name: 'Profils et extensions', line: 'Le Chrome Web Store', tint: '#8b5cf6' },
  { id: 'dev', n: '05', name: 'Pour les développeurs', line: 'DevTools et Developer Mode', tint: '#d97706' },
  { id: 'liens', n: '06', name: 'Routage des liens', line: 'Chaque lien au bon endroit', tint: '#2f6fdb' },
] as const
type SectionId = (typeof SECTIONS)[number]['id']
const sec = (id: SectionId) => SECTIONS.find((s) => s.id === id)!

/** Apparition au défilement, une seule fois par section ; les enfants `.reveal` suivent. */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!('IntersectionObserver' in window)) {
      el.dataset.in = ''
      return
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          el.dataset.in = ''
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return ref
}

/** Délai d'apparition d'un élément `.reveal` (ms) et distance de montée (px). */
const r = (d: number, rise = 14): CSSProperties => ({ '--d': `${d}ms`, '--rise': `${rise}px` }) as CSSProperties

/** Cadre d'une capture : bord fin, coins arrondis, ombre en couches. */
function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`overflow-hidden rounded-xl border border-line bg-bg shadow-[0_1px_2px_rgba(0,0,0,.06),0_12px_32px_-12px_rgba(0,0,0,.22),0_40px_80px_-40px_rgba(0,0,0,.28)] ${className ?? ''}`}
    >
      {children}
    </div>
  )
}

/** Scène teintée derrière les visuels d'une section. */
function Stage({ tint, children, className }: { tint: string; children: ReactNode; className?: string }) {
  return (
    <div className={`landing-stage relative rounded-[28px] border border-line ${className ?? ''}`} style={{ '--tint': tint } as CSSProperties}>
      {children}
    </div>
  )
}

function Eyebrow({ id, dark }: { id: SectionId; dark?: boolean }) {
  const s = sec(id)
  return (
    <span className="reveal flex items-center gap-2.5 text-[13px] font-medium" style={r(0, 8)}>
      <span className="font-mono text-xs tabular-nums" style={{ color: s.tint }}>
        {s.n}
      </span>
      <span className="h-px w-6" style={{ background: s.tint }} />
      <span className={dark ? 'text-[#8E9198]' : 'text-muted'}>{s.name}</span>
    </span>
  )
}

function Check({ tint }: { tint: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill={tint} opacity="0.14" />
      <path d="m8 12.5 2.6 2.5L16 9.5" fill="none" stroke={tint} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Points({ tint, items, dark }: { tint: string; items: ReactNode[]; dark?: boolean }) {
  return (
    <ul className="reveal m-0 flex list-none flex-col gap-2.5 p-0" style={r(160, 8)}>
      {items.map((t, i) => (
        <li key={i} className={`flex gap-3 text-[15px] leading-relaxed ${dark ? 'text-[#B9BBB8]' : 'text-ink'}`}>
          <Check tint={tint} />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="landing-kbd">{children}</kbd>
}

const H2 = 'm-0 font-serif text-[2rem] leading-[1.15] font-semibold tracking-[-0.01em] text-strong md:text-[2.5rem]'

/** Section « texte + visuel », le visuel à droite ou à gauche. */
function Feature({ id, title, text, points, visual, flip }: { id: SectionId; title: ReactNode; text: ReactNode; points: ReactNode[]; visual: ReactNode; flip?: boolean }) {
  const ref = useReveal<HTMLElement>()
  return (
    <section id={id} ref={ref} className="landing-section mx-auto max-w-6xl scroll-mt-20 px-6 py-20 md:py-28">
      <div className={`grid items-center gap-12 lg:gap-16 ${flip ? 'lg:grid-cols-[1.35fr_1fr]' : 'lg:grid-cols-[1fr_1.35fr]'}`}>
        <div className={`flex flex-col gap-5 ${flip ? 'lg:order-2' : ''}`}>
          <Eyebrow id={id} />
          <h2 className={`reveal ${H2}`} style={r(0)}>
            {title}
          </h2>
          <p className="reveal m-0 text-[17px] leading-relaxed text-ink" style={r(80, 10)}>
            {text}
          </p>
          <Points tint={sec(id).tint} items={points} />
        </div>
        <div className="reveal" style={r(120, 28)}>
          {visual}
        </div>
      </div>
    </section>
  )
}

function GitHubIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

function AppleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 384 512" fill="currentColor" aria-hidden="true">
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
    </svg>
  )
}

function Ctas({ center }: { center?: boolean }) {
  return (
    <div className={`flex flex-wrap gap-3 ${center ? 'justify-center' : ''}`}>
      <a href="#installer" className="landing-btn inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-[15px] font-medium text-primary-text no-underline">
        <AppleIcon /> Télécharger pour macOS
      </a>
      <a
        href={REPO_URL}
        className="landing-btn inline-flex h-11 items-center gap-2 rounded-full border border-line bg-bg px-5 text-[15px] font-medium text-ink no-underline hover:bg-hover"
      >
        <GitHubIcon /> Voir le code sur GitHub
      </a>
    </div>
  )
}

function Hero() {
  const ref = useReveal<HTMLElement>()
  return (
    <section ref={ref} className="landing-section relative overflow-hidden">
      <div className="landing-glow pointer-events-none absolute inset-x-0 top-0 h-[720px]" aria-hidden="true" />
      <div className="relative mx-auto flex max-w-6xl flex-col items-center px-6 pt-20 text-center md:pt-28">
        <span className="reveal inline-flex items-center gap-2 rounded-full border border-line bg-bg/70 px-3 py-1 text-[13px] text-muted backdrop-blur" style={r(0, 8)}>
          <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Open source · gratuit<span className="hidden sm:inline"> · macOS Apple Silicon</span>
        </span>
        <h1
          className="reveal m-0 mt-6 max-w-4xl font-serif text-[2.75rem] leading-[1.04] font-semibold tracking-[-0.025em] text-strong md:text-[4.5rem]"
          style={r(60, 18)}
        >
          Ton navigateur,
          <br />
          <em className="brand-text whitespace-nowrap">rangé à ta façon</em>.
        </h1>
        <p className="reveal m-0 mt-6 max-w-2xl text-lg leading-relaxed text-ink md:text-xl" style={r(160, 12)}>
          Browsy range tes onglets dans une sidebar verticale et des Spaces, se pilote au clavier avec la Command bar et affiche
          plusieurs pages à la fois. Il tourne sur Chromium, avec les extensions Chrome et les DevTools. Le code est ouvert :
          lis-le, modifie-le, fais-en ton navigateur.
        </p>
        <div className="reveal mt-8" style={r(240, 10)}>
          <Ctas center />
        </div>
        <p className="reveal m-0 mt-4 text-sm text-muted" style={r(280, 0)}>
          Version {VERSION}
          {RELEASE_DATE && <> du {formatDate(RELEASE_DATE)}</>} · mises à jour depuis l’application
        </p>

        <div className="reveal relative mt-16 w-full max-w-5xl md:mt-20" style={r(340, 40)}>
          <Frame>
            <img
              src="/screens/accueil.jpg"
              alt="Browsy : la sidebar avec un Space, et la page GitHub d’Electron ouverte"
              width={1600}
              height={952}
              className="block h-auto w-full"
              decoding="async"
            />
          </Frame>
          <div className="reveal absolute -bottom-6 -left-3 hidden items-center gap-2.5 rounded-full border border-line bg-bg px-4 py-2.5 text-sm text-ink shadow-lg md:flex" style={r(640, 10)}>
            <span className="h-2 w-2 rounded-full bg-ok" /> Moteur Chromium · extensions du Chrome Web Store
          </div>
          <div className="reveal absolute -top-12 -right-4 hidden md:block" style={r(720, 10)}>
            <img src="/icon.png" alt="" width={84} height={84} className="drop-shadow-xl" />
          </div>
        </div>
      </div>
    </section>
  )
}

/** Sommaire : une carte par grande fonctionnalité, qui renvoie vers sa section. */
function Contents() {
  const ref = useReveal<HTMLElement>()
  return (
    <section ref={ref} className="landing-section mx-auto max-w-6xl px-6 pt-28 pb-4">
      <p className="reveal m-0 text-center text-[13px] font-medium tracking-[0.08em] text-muted uppercase" style={r(0, 6)}>
        Tout ce qu’il y a dedans
      </p>
      <ol className="m-0 mt-6 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-4 lg:grid-cols-6">
        {SECTIONS.map((s, i) => (
          <li key={s.id} className="reveal" style={r(60 + i * 45 - i * i * 3, 10)}>
            <a href={`#${s.id}`} className="landing-card flex h-full flex-col gap-1 rounded-2xl border border-line bg-bg p-4 no-underline" style={{ '--tint': s.tint } as CSSProperties}>
              <span className="font-mono text-xs" style={{ color: s.tint }}>
                {s.n}
              </span>
              <span className="text-[15px] font-semibold text-strong">{s.name}</span>
              <span className="text-[13px] text-muted">{s.line}</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  )
}

function SidebarSection() {
  const ref = useReveal<HTMLElement>()
  return (
    <section id="sidebar" ref={ref} className="landing-section mx-auto max-w-6xl scroll-mt-20 px-6 py-20 md:py-28">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
        <Eyebrow id="sidebar" />
        <h2 className={`reveal ${H2}`} style={r(0)}>
          Les onglets à gauche.
          <br />
          Un Space par sujet.
        </h2>
        <p className="reveal m-0 text-[17px] leading-relaxed text-ink" style={r(80, 10)}>
          Rangés en Spaces (Dev, Perso, un client…), chacun avec ses couleurs et son icône. Les onglets épinglés restent, les onglets
          du jour s’archivent seuls. On passe d’un Space à l’autre en glissant deux doigts sur le trackpad.
        </p>
      </div>
      <div className="reveal mt-12" style={r(140, 28)}>
        <Stage tint={sec('sidebar').tint} className="px-4 pt-10 pb-6 md:px-16 md:pt-14">
          <SpacesMock />
        </Stage>
      </div>
      <div className="reveal mx-auto mt-10 grid max-w-4xl gap-6 md:grid-cols-3" style={r(200, 8)}>
        {[
          ['Favorites', 'en haut de la sidebar, partagés par les Spaces d’un même profil.'],
          ['Épinglés et dossiers', ': ils gardent leur adresse d’origine pour y revenir d’un clic.'],
          ['Archivage', 'des onglets du jour après 12 h, 24 h, 7 jours… ou jamais, réglable par Space.'],
        ].map(([t, d]) => (
          <p key={t} className="m-0 text-[15px] leading-relaxed text-muted">
            <strong className="text-strong">{t}</strong> {d}
          </p>
        ))}
      </div>
    </section>
  )
}

function DevBand() {
  const ref = useReveal<HTMLElement>()
  const tint = sec('dev').tint
  return (
    <section id="dev" ref={ref} className="landing-section landing-dark scroll-mt-20 bg-[#141518] text-[#D4D5D2]">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-5 px-6 pt-24 text-center md:pt-32">
        <Eyebrow id="dev" dark />
        <h2 className="reveal m-0 max-w-3xl font-serif text-[2.25rem] leading-[1.1] font-semibold tracking-[-0.015em] text-[#F2F2EF] md:text-[3.25rem]" style={r(40, 16)}>
          Fait par un dev, pour coder.
        </h2>
        <p className="reveal m-0 max-w-2xl text-[17px] leading-relaxed text-[#B9BBB8]" style={r(120, 10)}>
          Sur <code className="font-mono text-[#F2F2EF]">localhost</code>, le Developer Mode s’allume tout seul : une barre au-dessus de la page
          montre l’URL complète, les erreurs et les avertissements de la console, avec les DevTools à portée de clic. Tout le reste est
          celui de Chrome : <Kbd>⌥⌘I</Kbd>, <Kbd>⌥⌘U</Kbd>, <Kbd>⇧⌘R</Kbd>.
        </p>
      </div>
      <div className="reveal relative mx-auto mt-14 max-w-5xl px-6" style={r(200, 36)}>
        <div className="landing-fade overflow-hidden rounded-t-2xl border border-b-0 border-white/10">
          <DevModeMock />
        </div>
      </div>
      <div className="mx-auto max-w-4xl px-6 pb-20">
        <div className="reveal mt-6 grid gap-6 md:grid-cols-3" style={r(260, 8)}>
          {[
            ['Copier l’URL', <>avec <Kbd>⇧⌘C</Kbd>, en lien Markdown avec <Kbd>⌥⇧⌘C</Kbd>, ou en QR code au second appui.</>],
            ['Identité Chrome', ': même user-agent et mêmes Client Hints, les sites voient un vrai Chrome.'],
            ['Navigation privée', <>en <Kbd>⇧⌘N</Kbd>, sans extensions ni historique.</>],
          ].map(([t, d], i) => (
            <p key={i} className="m-0 text-[15px] leading-relaxed text-[#B9BBB8]">
              <strong className="text-[#F2F2EF]" style={{ color: i === 0 ? tint : undefined }}>
                {t}
              </strong>{' '}
              {d}
            </p>
          ))}
        </div>
      </div>
    </section>
  )
}

/** Open source : le code est à tout le monde, chacun fait évoluer son navigateur. */
function OpenSource() {
  const ref = useReveal<HTMLElement>()
  const tint = '#e2487c'
  const steps = [
    ['git clone https://github.com/Vaalgtir/Browsy.git', 'Récupère le code'],
    ['npm install && npm run dev', 'Lance-le en mode développement, rechargé à chaud'],
    ['npm run install-app', 'Compile ta version et installe-la dans Applications'],
  ]
  return (
    <section id="open-source" ref={ref} className="landing-section mx-auto max-w-6xl scroll-mt-20 px-6 py-20 md:py-28">
      <Stage tint={tint} className="px-6 py-12 md:px-14 md:py-16">
        <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
          <div className="flex flex-col gap-5">
            <span className="reveal flex items-center gap-2.5 text-[13px] font-medium" style={r(0, 8)}>
              <span className="h-px w-6" style={{ background: tint }} />
              <span className="text-muted">Open source, licence MIT</span>
            </span>
            <h2 className={`reveal ${H2}`} style={r(0)}>
              Ton navigateur,
              <br />
              <span className="brand-text">à ton goût.</span>
            </h2>
            <p className="reveal m-0 text-[17px] leading-relaxed text-ink" style={r(80, 10)}>
              Tout le code de Browsy est public. Une sidebar plus fine, un raccourci qui te manque, un thème à toi : tu clones, tu
              changes ce que tu veux, tu compiles ta propre version. Et si ça peut servir aux autres, propose-le.
            </p>
            <Points
              tint={tint}
              items={[
                'Electron, React et TypeScript : une stack que tout dev web connaît.',
                'Pas de compte, pas de télémétrie, pas d’IA : tes données restent sur ton Mac.',
                'Forks, issues et pull requests bienvenus.',
              ]}
            />
            <div className="reveal flex flex-wrap gap-3 pt-2" style={r(220, 8)}>
              <a href={REPO_URL} className="landing-btn inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-text no-underline">
                <GitHubIcon /> Lire le code
              </a>
              <a href={`${REPO_URL}/fork`} className="landing-btn inline-flex h-10 items-center rounded-full border border-line bg-bg px-4 text-sm font-medium text-ink no-underline hover:bg-hover">
                Forker sur GitHub
              </a>
              <a href={`${REPO_URL}#architecture`} className="landing-btn inline-flex h-10 items-center rounded-full px-3 text-sm font-medium text-muted no-underline hover:text-ink">
                Architecture →
              </a>
            </div>
          </div>
          <div className="reveal" style={r(140, 24)}>
            <Frame className="border-white/10">
              {/* Fond sombre sur le contenu : le fond du cadre (bg-bg) gagnerait sur une classe passée au cadre. */}
              <div className="bg-[#16171a]">
              <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
                {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
                  <span key={c} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
                ))}
                <span className="ml-3 text-xs text-white/40">Terminal</span>
              </div>
              <div className="flex flex-col gap-4 p-5 font-mono text-[13px] leading-relaxed">
                {steps.map(([cmd, comment]) => (
                  <div key={cmd}>
                    <div className="text-white/55"># {comment}</div>
                    <div className="break-all text-[#e8e8e6]">
                      <span style={{ color: tint }}>$</span> {cmd}
                    </div>
                  </div>
                ))}
              </div>
              </div>
            </Frame>
          </div>
        </div>
      </Stage>
    </section>
  )
}

function CopyCommand() {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-[#16171a] p-1.5 pl-4 font-mono text-[13px] text-[#e8e8e6]">
      <span className="text-accent">$</span>
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{INSTALL_COMMAND}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(INSTALL_COMMAND)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        }}
        className="landing-btn h-8 shrink-0 rounded-lg bg-white/10 px-3 font-sans text-xs font-medium text-white hover:bg-white/15"
      >
        {copied ? 'Copié' : 'Copier'}
      </button>
    </div>
  )
}

function Install() {
  const ref = useReveal<HTMLElement>()
  return (
    <section id="installer" ref={ref} className="landing-section mx-auto max-w-6xl scroll-mt-20 px-6 py-20 md:py-28">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
        <h2 className={`reveal ${H2}`} style={r(0)}>
          Installer Browsy
        </h2>
        <p className="reveal m-0 text-[17px] leading-relaxed text-ink" style={r(80, 10)}>
          Pour macOS sur Apple Silicon (M1 et suivants). Version {VERSION}
          {RELEASE_DATE && <>, du {formatDate(RELEASE_DATE)}</>}.
        </p>
      </div>
      <div className="mt-12 grid gap-5 md:grid-cols-2">
        <div className="reveal flex flex-col gap-4 rounded-2xl border border-line bg-bg p-6" style={r(120, 16)}>
          <span className="text-[13px] font-medium text-accent-text">Recommandé</span>
          <h3 className="m-0 text-xl font-semibold text-strong">En une commande</h3>
          <p className="m-0 text-[15px] leading-relaxed text-muted">
            Dans le Terminal. La commande télécharge la dernière version, vérifie son empreinte et l’installe dans Applications (ou là
            où Browsy est déjà installé). Rien à débloquer dans les réglages de macOS.
          </p>
          <CopyCommand />
          <a href="/install.sh" className="text-sm text-muted">
            Lire le script avant de le lancer →
          </a>
        </div>
        <div className="reveal flex flex-col gap-4 rounded-2xl border border-line bg-bg p-6" style={r(180, 16)}>
          <span className="text-[13px] font-medium text-muted">À la main</span>
          <h3 className="m-0 text-xl font-semibold text-strong">Télécharger le zip</h3>
          <p className="m-0 text-[15px] leading-relaxed text-muted">
            Décompresse-le et glisse Browsy dans Applications. L’application n’est pas notarisée par Apple : au premier lancement,
            ouvre Réglages Système › Confidentialité et sécurité, puis « Ouvrir quand même ».
          </p>
          <div className="mt-auto flex flex-wrap gap-3">
            <a href={DOWNLOAD_URL} className="landing-btn inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-text no-underline">
              <AppleIcon /> Browsy {VERSION} · arm64
            </a>
            <a href={RELEASES_URL} className="landing-btn inline-flex h-10 items-center rounded-full border border-line px-4 text-sm font-medium text-ink no-underline hover:bg-hover">
              Toutes les versions
            </a>
          </div>
        </div>
      </div>
      <div className="reveal mt-5 flex flex-col items-center gap-6 rounded-2xl border border-line bg-side p-6 md:flex-row md:p-8" style={r(240, 12)}>
        <div className="flex flex-1 flex-col gap-2">
          <h3 className="m-0 text-lg font-semibold text-strong">Ensuite, il se met à jour tout seul</h3>
          <p className="m-0 text-[15px] leading-relaxed text-muted">
            Browsy vérifie les nouvelles versions au lancement puis toutes les 6 heures. Une pop-up en bas à gauche montre ce qui
            change, les changements cassants en premier, et réinstalle la nouvelle version là où l’app se trouve, puis la relance.
          </p>
        </div>
        <UpdateMock version="0.2.0" />
      </div>
    </section>
  )
}

const isBreaking = (title: string) => /cassant|breaking/i.test(title)

/** Markdown en ligne du changelog : `code`, **gras**, [liens](url). */
function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    const i = m.index ?? 0
    if (i > last) parts.push(text.slice(last, i))
    if (m[1]) parts.push(<code key={i} className="rounded bg-chip px-1 font-mono text-[0.9em]">{m[1]}</code>)
    else if (m[2]) parts.push(<strong key={i} className="text-strong">{m[2]}</strong>)
    else parts.push(<a key={i} href={m[4]} className="text-accent-text">{m[3]}</a>)
    last = i + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

function Changelog() {
  const ref = useReveal<HTMLElement>()
  const [all, setAll] = useState(false)
  const shown = all ? RELEASES : RELEASES.slice(0, 3)
  return (
    <section id="nouveautes" ref={ref} className="landing-section mx-auto max-w-3xl scroll-mt-20 px-6 py-20 md:py-28">
      <div className="flex flex-col items-center gap-4 text-center">
        <h2 className={`reveal ${H2}`} style={r(0)}>
          Nouveautés
        </h2>
        <p className="reveal m-0 text-[17px] leading-relaxed text-ink" style={r(80, 10)}>
          Chaque version a ses notes. Les <strong className="text-danger">changements cassants</strong>, ceux qui demandent une action
          ou changent un comportement, sont toujours en tête.
        </p>
      </div>
      <div className="mt-10 flex flex-col gap-4">
        {shown.map((entry, i) => {
          const sections = [...entry.sections].sort((a, b) => Number(isBreaking(b.title)) - Number(isBreaking(a.title)))
          return (
            <article key={entry.version} className="reveal rounded-2xl border border-line bg-bg p-6" style={r(120 + i * 60, 12)}>
              <header className="flex flex-wrap items-baseline gap-3">
                <h3 className="m-0 text-lg font-semibold text-strong">Version {entry.version}</h3>
                {entry.version === VERSION && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">Actuelle</span>}
                {entry.breaking && <span className="rounded-full bg-[color-mix(in_oklab,var(--danger)_14%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-danger">Changements cassants</span>}
                <span className="ml-auto text-sm text-muted">{formatDate(entry.date)}</span>
              </header>
              {entry.intro.map((p) => (
                <p key={p} className="m-0 mt-2 text-[15px] text-ink">
                  <Inline text={p} />
                </p>
              ))}
              {sections.map((s) => (
                <div
                  key={s.title}
                  className={`mt-4 ${isBreaking(s.title) ? 'rounded-xl bg-[color-mix(in_oklab,var(--danger)_9%,transparent)] p-4' : ''}`}
                >
                  <h4 className={`m-0 text-[13px] font-semibold ${isBreaking(s.title) ? 'text-danger' : 'tracking-[0.06em] text-muted uppercase'}`}>{s.title}</h4>
                  <ul className="m-0 mt-2 flex flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-ink">
                    {s.items.map((item) => (
                      <li key={item}>
                        <Inline text={item} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </article>
          )
        })}
      </div>
      {RELEASES.length > 3 && !all && (
        <div className="mt-6 text-center">
          <button type="button" onClick={() => setAll(true)} className="landing-btn h-10 rounded-full border border-line px-4 text-sm font-medium text-ink hover:bg-hover">
            Toutes les versions
          </button>
        </div>
      )}
      <p className="mt-6 text-center text-sm text-muted">
        Le fichier complet : <a href={`${REPO_URL}/blob/main/CHANGELOG.md`} className="text-accent-text">CHANGELOG.md</a>
      </p>
    </section>
  )
}

function Closing() {
  const ref = useReveal<HTMLElement>()
  return (
    <section ref={ref} className="landing-section relative overflow-hidden border-t border-line">
      <div className="landing-glow pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="relative mx-auto flex max-w-3xl flex-col items-center gap-6 px-6 py-24 text-center md:py-32">
        <img src="/icon.png" alt="" width={72} height={72} className="reveal drop-shadow-xl" style={r(0, 10)} />
        <h2 className="reveal m-0 font-serif text-[2.25rem] leading-[1.1] font-semibold tracking-[-0.015em] text-strong md:text-[3rem]" style={r(60, 14)}>
          Un navigateur rangé.
          <br />
          Le tien.
        </h2>
        <div className="reveal" style={r(160, 10)}>
          <Ctas center />
        </div>
      </div>
    </section>
  )
}

export function Landing() {
  const { resolved, setPref } = useTheme()
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-6">
          <a href="#" className="flex items-center gap-2 text-[15px] font-semibold text-strong no-underline">
            <img src="/icon.png" alt="" width={24} height={24} /> Browsy
          </a>
          <nav className="hidden items-center gap-5 text-sm md:flex">
            {[
              ['#sidebar', 'Fonctionnalités'],
              ['#open-source', 'Open source'],
              ['#nouveautes', 'Nouveautés'],
              ['#installer', 'Installer'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="text-muted no-underline transition-colors duration-150 hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              aria-label={resolved === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
              onClick={() => setPref(resolved === 'dark' ? 'light' : 'dark')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink"
            >
              {resolved === 'dark' ? '☀︎' : '☾'}
            </button>
            <a href={REPO_URL} aria-label="Code source sur GitHub" className="hidden h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink sm:inline-flex">
              <GitHubIcon />
            </a>
            <a href="#installer" className="landing-btn inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-text no-underline">
              Télécharger
            </a>
          </div>
        </div>
      </header>

      <main>
        <Hero />
        <Contents />
        <SidebarSection />

        <Feature
          id="command"
          flip
          title="Tout passe par la Command bar."
          text={
            <>
              <Kbd>⌘T</Kbd> ouvre une barre au milieu de l’écran : une adresse, une recherche, un onglet déjà ouvert, une page de
              l’historique ou une commande du navigateur. <Kbd>⌘L</Kbd> modifie l’adresse de la page en cours.
            </>
          }
          points={[
            'Suggestions tirées de l’historique et des onglets ouverts, sans doublon.',
            'Google, DuckDuckGo, Kagi, Ecosia, Qwant, Bing ou Perplexity.',
            'Tous les raccourcis se changent dans Réglages › Raccourcis, avec détection des conflits.',
          ]}
          visual={
            <Stage tint={sec('command').tint} className="p-4 md:p-8">
              <Frame>
                <CommandBarMock />
              </Frame>
            </Stage>
          }
        />

        <Feature
          id="split"
          title="Deux pages, côte à côte. Un lien, sans quitter la tienne."
          text="Split View affiche deux à quatre onglets dans la même fenêtre, sur une seule ligne de la sidebar. Peek ouvre un lien d’un onglet épinglé dans un panneau par-dessus la page : tu lis, tu refermes, tu n’as rien perdu."
          points={[
            <>
              <Kbd>⌃⇧=</Kbd> crée la Split View, proportions ajustables.
            </>,
            <>
              Mini-fenêtre avec <Kbd>⌥⌘N</Kbd> pour un lien rapide, <Kbd>⌘O</Kbd> pour la garder en onglet.
            </>,
            'Picture-in-Picture automatique quand tu quittes un onglet qui joue une vidéo.',
          ]}
          visual={
            <Stage tint={sec('split').tint} className="p-4 md:p-8 md:pb-24">
              <Frame>
                <SplitMock />
              </Frame>
              <Frame className="mt-4 md:absolute md:-bottom-6 md:-left-6 md:mt-0 md:w-[52%]">
                <PeekMock />
              </Frame>
            </Stage>
          }
        />

        <Feature
          id="profils"
          flip
          title="Tes extensions Chrome. Un profil par Space si tu veux."
          text="Installe tes extensions directement depuis le Chrome Web Store : uBlock Origin, ton gestionnaire de mots de passe, React DevTools… Chaque profil a ses propres cookies et connexions, et chaque Space choisit son profil : « Travail » connecté au compte pro, « Perso » au tien."
          points={[
            'Extensions épinglables dans la barre d’adresse, avec leurs popups.',
            'Les sites demandent la caméra, le micro ou la position comme dans Chrome, et Browsy retient ta réponse.',
            'Zoom, permissions et données du site depuis les contrôles du site.',
          ]}
          visual={
            <Stage tint={sec('profils').tint} className="flex items-center justify-center p-6 md:p-12">
              <div className="w-full max-w-[420px] opacity-90">
                <Frame>
                  <BrowserMock />
                </Frame>
              </div>
              <div className="absolute right-4 bottom-4 md:right-10 md:bottom-10">
                <SiteControlsMock />
              </div>
            </Stage>
          }
        />

        <div className="h-12 md:h-20" />
        <DevBand />

        <Feature
          id="liens"
          title="Chaque lien s’ouvre au bon endroit."
          text="Les liens venus de Slack, de Mail ou du terminal suivent tes règles : un domaine vers un Space, une visio dans une mini-fenêtre, le reste dans le dernier Space utilisé."
          points={['Règles par domaine ou par texte contenu dans l’adresse, testées dans l’ordre.', 'Browsy peut devenir ton navigateur par défaut, en un clic dans les réglages.']}
          visual={
            <Stage tint={sec('liens').tint} className="flex justify-center p-6 md:p-12">
              <LinksMock />
            </Stage>
          }
        />

        <OpenSource />
        <Install />
        <Changelog />
        <Closing />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-muted">
          <span className="flex items-center gap-2">
            <img src="/icon.png" alt="" width={20} height={20} /> Browsy · open source, licence MIT
          </span>
          <span className="flex items-center gap-4">
            <a href={REPO_URL} className="text-muted">
              Code source
            </a>
            <a href={`${REPO_URL}/issues`} className="text-muted">
              Signaler un problème
            </a>
            <a href={`${REPO_URL}/blob/main/CHANGELOG.md`} className="text-muted">
              Changelog
            </a>
          </span>
        </div>
      </footer>
    </div>
  )
}
