import type { ReactNode } from 'react'
import type { ChangelogEntry } from '../../shared/changelog'
import { browsy } from './useBrowser'

/** Ouvre un lien du changelog dans un nouvel onglet (jamais dans la vue de l'interface). */
const openLink = (url: string) => void browsy().dispatch({ type: 'tab.new', url })

/** Markdown en ligne du changelog : `code`, **gras**, [liens](url). */
export function InlineMarkdown({ text }: { text: string }) {
  const parts: ReactNode[] = []
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) parts.push(text.slice(last, index))
    const key = parts.length
    if (match[1]) parts.push(<code key={key}>{match[1]}</code>)
    else if (match[2]) parts.push(<strong key={key}>{match[2]}</strong>)
    else if (match[3] && match[4]) {
      const url = match[4]
      parts.push(
        <a key={key} href={url} onClick={(e) => (e.preventDefault(), /^https?:/.test(url) && openLink(url))}>
          {match[3]}
        </a>,
      )
    }
    last = index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

const isBreaking = (title: string) => /cassant|breaking/i.test(title)

/** Une version du changelog : changements cassants en tête, mis en évidence. */
export function ChangelogVersion({ entry, latest }: { entry: ChangelogEntry; latest?: boolean }) {
  const sections = [...entry.sections].sort((a, b) => Number(isBreaking(b.title)) - Number(isBreaking(a.title)))
  return (
    <article className={entry.breaking ? 'changelog-version breaking' : 'changelog-version'}>
      <header>
        <h3>{entry.version === 'Non publié' ? 'Non publié' : `Version ${entry.version}`}</h3>
        {latest && <span className="changelog-badge">Installée</span>}
        {entry.date && <span className="changelog-date">{formatDate(entry.date)}</span>}
      </header>
      {entry.intro.map((p) => (
        <p key={p}>
          <InlineMarkdown text={p} />
        </p>
      ))}
      {sections.map((section) => (
        <section key={section.title} className={isBreaking(section.title) ? 'changelog-section breaking' : 'changelog-section'}>
          <h4>{section.title}</h4>
          <ul>
            {section.items.map((item) => (
              <li key={item}>
                <InlineMarkdown text={item} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  )
}

export function formatDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00`)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}
