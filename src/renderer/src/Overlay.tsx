import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { OverlayState, Suggestion } from '../../shared/ipc'
import { IconArrowDown, IconArrowUp, IconClock, IconClose, IconGlobe, IconSearch, IconTabs } from './icons'
import { Dialog } from './Dialog'
import { PeekFrame } from './PeekFrame'
import { PermissionPrompt } from './PermissionPrompt'
import { ThemeEditor } from './ThemeEditor'
import { SiteControls } from './SiteControls'
import { Favicon } from './Sidebar'
import { browsy, displayHost, useOverlayState } from './useBrowser'

/** Vue posée au-dessus de la page : Command bar, recherche dans la page, contrôles du site, demandes d'autorisation. */
export function Overlay() {
  const overlay = useOverlayState()
  if (overlay.kind === 'command-bar') return <CommandBar key={`${overlay.mode}-${overlay.tabId}-${overlay.initial}`} overlay={overlay} />
  if (overlay.kind === 'find') return <FindBar key={overlay.tabId} overlay={overlay} />
  if (overlay.kind === 'site-controls') return <SiteControls key={overlay.partition} overlay={overlay} />
  if (overlay.kind === 'dialog') return <Dialog key={overlay.dialog.id} dialog={overlay.dialog} />
  if (overlay.kind === 'permission') return <PermissionPrompt key={overlay.requestId} overlay={overlay} />
  if (overlay.kind === 'theme-editor') return <ThemeEditor spaceId={overlay.spaceId} />
  if (overlay.kind === 'peek') return <PeekFrame peek={overlay} />
  if (overlay.kind === 'tab-switcher') return <TabSwitcher overlay={overlay} />
  return null
}

const close = () => browsy().dispatch({ type: 'overlay.close' })

// ── Command bar ──────────────────────────────────────────────────────────

/**
 * Pas d'animation d'ouverture : la Command bar s'ouvre des centaines de fois par jour,
 * elle doit apparaître instantanément (comme Raycast).
 */
function CommandBar({ overlay }: { overlay: Extract<OverlayState, { kind: 'command-bar' }> }) {
  const [input, setInput] = useState(overlay.initial)
  // Fin d'adresse proposée en complétion inline, affichée sélectionnée après le texte tapé.
  const [completion, setCompletion] = useState('')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  // En mode « modifier l'URL », on n'affiche pas de suggestions tant que l'URL n'a pas été modifiée.
  const touched = useRef(overlay.mode === 'new-tab')
  // Après un effacement, on ne repropose pas de complétion avant la frappe suivante.
  const deleting = useRef(false)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  useLayoutEffect(() => {
    if (completion) inputRef.current?.setSelectionRange(input.length, input.length + completion.length, 'backward')
  }, [input, completion])

  useEffect(() => {
    if (!touched.current) return
    const current = ++request.current
    browsy()
      .suggest(input)
      .then((results) => {
        // Ignore les réponses arrivées dans le désordre.
        if (current !== request.current) return
        const proposed = results[0]?.autocomplete
        const fits = !!proposed && proposed.toLowerCase().startsWith(input.toLowerCase())
        const next = fits && !deleting.current ? proposed.slice(input.length) : ''
        setCompletion(next)
        setSuggestions(results)
        // Complétion écartée (effacement) : Entrée garde le texte tapé, pas le site proposé.
        setSelected(proposed && !next && proposed.toLowerCase() !== input.toLowerCase() && results.length > 1 ? 1 : 0)
      })
  }, [input])

  const submit = (suggestion?: Suggestion) => {
    if (!input.trim() && !suggestion) return close()
    browsy().dispatch({ type: 'commandBar.submit', input, suggestion })
  }

  const onChange = (value: string) => {
    touched.current = true
    const shown = input + completion
    deleting.current = value.length <= input.length
    if (!deleting.current && completion && shown.toLowerCase().startsWith(value.toLowerCase())) {
      // La frappe suit la complétion : on la garde tout de suite, sans attendre les suggestions.
      setCompletion(shown.slice(value.length))
    } else {
      setCompletion('')
      // Retour arrière sur la seule complétion : le texte tapé ne change pas, les suggestions non plus.
      if (deleting.current && completion) setSelected(suggestions.length > 1 && suggestions[0]?.autocomplete ? 1 : 0)
    }
    setInput(value)
  }

  const acceptCompletion = () => {
    setInput(input + completion)
    setCompletion('')
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (!completion) return close()
      e.preventDefault()
      deleting.current = true
      setCompletion('')
      setSelected(suggestions.length > 1 && suggestions[0]?.autocomplete ? 1 : 0)
      return
    }
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault()
      setCompletion('')
      setSelected((i) => Math.min(i + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault()
      setCompletion('')
      setSelected((i) => Math.max(i - 1, 0))
    } else if (completion && (e.key === 'Tab' || e.key === 'ArrowRight' || e.key === 'End')) {
      // Accepte la complétion ; le curseur se place en fin de champ.
      if (e.key === 'Tab') e.preventDefault()
      acceptCompletion()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // ⌥Entrée : utiliser le texte tel quel, sans la suggestion sélectionnée ni la complétion.
      submit(e.altKey ? undefined : suggestions[selected])
    }
  }

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="command-bar" role="dialog" aria-label="Command bar">
        <div className="command-input">
          <IconSearch />
          <input
            ref={inputRef}
            value={input + completion}
            placeholder="Rechercher ou saisir une URL"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        {suggestions.length > 0 && (
          <ul className="suggestions" role="listbox">
            {suggestions.map((s, i) => (
              <li
                key={`${s.kind}-${s.tabId ?? s.url ?? s.title}-${i}`}
                role="option"
                aria-selected={i === selected}
                className={i === selected ? 'suggestion selected' : 'suggestion'}
                onMouseMove={() => i !== selected && setSelected(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  submit(s)
                }}
              >
                <SuggestionIcon suggestion={s} />
                <span className="suggestion-title">{s.title}</span>
                {s.subtitle && <span className="suggestion-subtitle">{s.kind === 'history' ? displayHost(s.subtitle) : s.subtitle}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function SuggestionIcon({ suggestion }: { suggestion: Suggestion }) {
  if (suggestion.favicon) return <img className="favicon" src={suggestion.favicon} width={16} height={16} alt="" />
  const icons = { tab: <IconTabs />, history: <IconClock />, search: <IconSearch />, url: <IconGlobe />, command: <IconSearch /> }
  return <span className="suggestion-icon">{icons[suggestion.kind]}</span>
}

// ── Recherche dans la page ───────────────────────────────────────────────

function FindBar({ overlay }: { overlay: Extract<OverlayState, { kind: 'find' }> }) {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])

  const find = (value: string, forward = true, findNext = false) =>
    browsy().dispatch({ type: 'find.query', text: value, forward, findNext })

  return (
    <div className="find-bar">
      <input
        ref={inputRef}
        value={text}
        placeholder="Rechercher dans la page"
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value)
          void find(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
          if (e.key === 'Enter') void find(text, !e.shiftKey, true)
        }}
      />
      <span className="find-count">{text ? `${overlay.activeMatch}/${overlay.matches}` : ''}</span>
      <button className="icon-button small" aria-label="Résultat précédent" disabled={!overlay.matches} onClick={() => find(text, false, true)}>
        <IconArrowUp />
      </button>
      <button className="icon-button small" aria-label="Résultat suivant" disabled={!overlay.matches} onClick={() => find(text, true, true)}>
        <IconArrowDown />
      </button>
      <button className="icon-button small" aria-label="Fermer" onClick={close}>
        <IconClose />
      </button>
    </div>
  )
}

// ── Sélecteur ⌃Tab ───────────────────────────────────────────────────────

/**
 * Comme ⌘Tab sous macOS : les onglets du plus récent au plus ancien, la surbrillance suit Tab
 * tant que ⌃ reste enfoncé ; le processus principal change d'onglet au relâchement.
 * Pas d'animation : il apparaît et disparaît au rythme des touches.
 */
function TabSwitcher({ overlay }: { overlay: Extract<OverlayState, { kind: 'tab-switcher' }> }) {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    list.current?.children[overlay.index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [overlay.index])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="scrim tab-switcher-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="tab-switcher" role="listbox" aria-label="Onglets récents" ref={list}>
        {overlay.tabs.map((tab, i) => (
          <div
            key={tab.id}
            role="option"
            aria-selected={i === overlay.index}
            className={`tab-switcher-item${i === overlay.index ? ' selected' : ''}`}
            onMouseDown={(e) => {
              if (e.button !== 0) return
              e.preventDefault()
              browsy().dispatch({ type: 'tabSwitcher.select', tabId: tab.id })
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="tab-switcher-thumb">
              {tab.thumbnail ? <img src={tab.thumbnail} alt="" draggable={false} /> : <Favicon src={tab.favicon} url={tab.url} size={32} />}
            </div>
            <div className="tab-switcher-label">
              <Favicon src={tab.favicon} url={tab.url} size={14} />
              <span>{tab.title || displayHost(tab.url)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
