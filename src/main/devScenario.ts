import { writeFileSync } from 'node:fs'
import type { App } from './App'
import type { Browser } from './Browser'
import { permissionDecisions } from './permissions'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Dev : scénarios de captures automatisées (BROWSY_SCENARIO=site-controls,toast,toast-qr,floating,fullscreen,fullscreen-sidebar,sidebar-icons,screen-time,sites),
 * pour vérifier le rendu sans permission d'enregistrement d'écran.
 */
export async function runScenarios(app: App, browser: Browser, names: string[], prefix: string): Promise<void> {
  const shot = async (wc: Electron.WebContents, name: string) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        writeFileSync(`${prefix}-${name}.png`, (await wc.capturePage()).toPNG())
        console.log(`[scenario] ${name}`)
        return
      } catch (error) {
        await delay(600)
        if (attempt === 2) console.log(`[scenario] ${name} : capture impossible (${String(error)})`)
      }
    }
  }
  const views = browser.devViews()
  views.overlay.on('console-message', (event) => event.level === 'error' && console.log('[overlay]', event.message.slice(0, 400)))
  await delay(9000)
  for (const name of names) {
    if (name === 'site-controls') {
      await browser.openSiteControls({ x: 200, y: 50, width: 28, height: 28 })
      await delay(700)
      await shot(views.overlay, name)
      await browser.dispatch({ type: 'overlay.close' })
    } else if (name.startsWith('popup:')) {
      // Popup d'une extension (ex. popup:NomDeLExtension), ouvert depuis les contrôles du site : position, puis capture.
      const label = name.slice('popup:'.length)
      const { BrowserWindow } = await import('electron')
      const anchor = await browser.win.webContents.executeJavaScript(
        `(() => { const r = document.querySelector('[aria-label="Contrôles du site"]')?.getBoundingClientRect(); return r && { x: r.left, y: r.top, width: r.width, height: r.height } })()`,
      )
      await browser.openSiteControls(anchor)
      await delay(60)
      await shot(views.overlay, 'site-controls-arrivee')
      await delay(1200)
      await shot(views.overlay, 'site-controls-extensions')
      const clicked = await views.overlay.executeJavaScript(
        `(() => { const b = [...document.querySelectorAll('.extension-tile')].find((x) => (x.title || '').includes(${JSON.stringify(label)})); b?.click(); return !!b })()`,
      )
      console.log(`[scenario] ${name} ancre`, JSON.stringify(anchor), 'tuile trouvée :', clicked)
      await delay(4000)
      const popup = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('chrome-extension://'))
      if (!popup) console.log(`[scenario] ${name} : aucun popup`)
      else {
        console.log(`[scenario] ${name} popup`, JSON.stringify(popup.getBounds()), 'fenêtre', JSON.stringify(browser.win.getBounds()))
        await shot(popup.webContents, name.replace(':', '-'))
        await shot(browser.win.webContents, `${name.replace(':', '-')}-sidebar`)
        popup.destroy()
      }
    } else if (name === 'toggle') {
      // Vrais clics souris sur le bouton des contrôles du site : ouvre, referme, rouvre.
      const wc = browser.win.webContents
      const r = await wc.executeJavaScript(
        `(() => { const r = document.querySelector('[aria-label="Contrôles du site"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`,
      )
      const click = async () => {
        wc.focus()
        wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 })
        await delay(60)
        wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 })
        await delay(500)
        return browser.overlayState().kind === 'site-controls' ? 'ouvert' : 'fermé'
      }
      console.log(`[scenario] toggle : ${await click()} → ${await click()} → ${await click()}`)
      await browser.dispatch({ type: 'overlay.close' })
    } else if (name === 'tab-switcher') {
      // ⌃Tab : sept onglets (X1…X4, puis A, B, C), puis ⌃ maintenu + deux Tab, relâchement de ⌃.
      // Quatre onglets plus anciens d'abord : le sélecteur n'en garde que 5 (C, B, A, X4, X3).
      for (const label of ['X1', 'X2', 'X3', 'X4']) {
        await browser.dispatch({ type: 'tab.new', url: `data:text/html,<title>Onglet ${label}</title><body style="margin:0;background:gray;font:120px sans-serif;color:white">${label}</body>` })
        await delay(600)
      }
      const titles: string[] = []
      for (const [label, color] of [['A', 'crimson'], ['B', 'seagreen'], ['C', 'royalblue']]) {
        await browser.dispatch({ type: 'tab.new', url: `data:text/html,<title>Onglet ${label}</title><body style="margin:0;background:${color};font:120px sans-serif;color:white">${label}</body>` })
        await delay(1200)
        titles.push(browser.activeTabId ?? '')
      }
      const [a, b, c] = titles
      const who = (id: string | null) => (id === a ? 'A' : id === b ? 'B' : id === c ? 'C' : String(id))
      const releaseCtrl = () => views.overlay.sendInputEvent({ type: 'keyUp', keyCode: 'Control' })
      browser.selectRelativeTab(1)
      browser.selectRelativeTab(1)
      await delay(500)
      const shown = browser.overlayState()
      console.log('[scenario] sélecteur :', shown.kind, shown.kind === 'tab-switcher' ? `surbrillance ${shown.index}, ordre ${shown.tabs.map((t) => t.title).join(' > ')}, miniatures ${shown.tabs.filter((t) => t.thumbnail).length}` : '')
      console.log('[scenario] onglet actif pendant le parcours :', who(browser.activeTabId), '(attendu C)')
      await shot(views.overlay, 'tab-switcher')
      releaseCtrl()
      await delay(600)
      console.log('[scenario] après relâchement de ⌃ :', who(browser.activeTabId), '(attendu A), overlay', browser.overlayState().kind)
      browser.selectRelativeTab(1)
      releaseCtrl()
      await delay(600)
      console.log('[scenario] appui bref :', who(browser.activeTabId), '(attendu C), overlay', browser.overlayState().kind)
      browser.selectRelativeTab(1)
      await delay(400)
      await browser.dispatch({ type: 'overlay.close' })
      await delay(400)
      console.log('[scenario] Échap :', who(browser.activeTabId), '(attendu C), overlay', browser.overlayState().kind)
    } else if (name === 'toast') {
      browser.copyUrl()
      await delay(500)
      await shot(views.toast, name)
    } else if (name === 'toast-qr') {
      await browser.dispatch({ type: 'tab.new', url: 'https://example.com/un/lien/a/scanner' })
      await delay(1500)
      browser.copyUrl()
      await delay(300)
      browser.copyUrl()
      await delay(600)
      await shot(views.toast, name)
    } else if (name === 'floating') {
      browser.toggleSidebar()
      await delay(300)
      await shot(browser.win.webContents, 'hidden')
      views.floating.show()
      await delay(700)
      await shot(views.floating.view.webContents, name)
      views.floating.hide()
      browser.toggleSidebar()
    } else if (name === 'fullscreen') {
      browser.toggleSidebar()
      browser.win.setFullScreen(true)
      await delay(1800)
      await shot(browser.win.webContents, name)
      const id = browser.activeTabId
      const view = id ? browser.viewOf(id) : undefined
      console.log('[scenario] bounds page', JSON.stringify(view?.getBounds()), 'window', JSON.stringify(browser.win.getContentSize()))
      browser.win.setFullScreen(false)
      await delay(1500)
      browser.toggleSidebar()
    } else if (name === 'fullscreen-sidebar') {
      // Sidebar affichée en plein écran : sans feux tricolores, le bouton de sidebar se cale à gauche.
      browser.win.setFullScreen(true)
      await delay(1800)
      await shot(browser.win.webContents, name)
      browser.win.setFullScreen(false)
      await delay(1500)
    } else if (name === 'swipe') {
      // Gestes de trackpad simulés (contact puis inertie), enchaînés sans pause, à plusieurs hauteurs.
      while (browser.uiState().persisted.spaces.length < 4) {
        await browser.dispatch({ type: 'space.new' })
        await delay(300)
      }
      await browser.dispatch({ type: 'overlay.close' })
      await browser.dispatch({ type: 'space.select', id: browser.uiState().persisted.spaces[0].id })
      await delay(600)
      const wc = browser.win.webContents
      const [, height] = browser.win.getContentSize()
      const index = () => browser.uiState().persisted.spaces.findIndex((sp) => sp.id === browser.uiState().spaceId)
      const wheel = (y: number, dx: number) =>
        wc.sendInputEvent({ type: 'mouseWheel', x: 120, y, deltaX: -dx, deltaY: 0, hasPreciseScrollingDeltas: true, canScroll: true } as Electron.MouseWheelInputEvent)
      const swipe = async (y: number, sign: number, momentumEvents: number) => {
        for (let i = 0; i < 8; i++) {
          wheel(y, sign * Math.min(14, 2 + i * 3))
          await delay(16)
        }
        for (let i = 1; i <= momentumEvents; i++) {
          wheel(y, sign * 14 * 0.9 ** i)
          await delay(16)
        }
      }
      for (const [label, y] of [['bas (sous les onglets)', height - 120], ['milieu', Math.round(height / 2)], ['favoris', 130]] as const) {
        const sign = index() === 0 ? 1 : -1
        const before = index()
        for (let k = 0; k < 3; k++) await swipe(y, sign, 6)
        await delay(800)
        console.log(`[scenario] swipe ${label} : 3 swipes enchaînés → ${Math.abs(index() - before)} Space(s) parcouru(s)`)
      }
      // Capture en plein glissement : le contenu ne doit pas déborder de la sidebar.
      await delay(400)
      const y = height - 120
      const sign = index() === 0 ? 1 : -1
      for (let i = 0; i < 6; i++) {
        wheel(y, sign * 9)
        await delay(16)
      }
      await shot(wc, 'swipe-mid')
      await delay(300)
    } else if (name === 'sidebar-icons') {
      // Taille des icônes de la sidebar : deux dossiers, des onglets avec favicon.
      const spaceId = browser.uiState().persisted.activeSpaceId
      for (const title of ['Roadtrip', 'Films']) {
        await browser.dispatch({ type: 'folder.new', spaceId })
        const folder = browser.uiState().persisted.spaces.find((sp) => sp.id === spaceId)?.pinned.find((n) => n.type === 'folder' && n.title !== 'Roadtrip')
        if (folder) await browser.dispatch({ type: 'folder.rename', spaceId, id: folder.id, title })
      }
      for (const url of ['https://github.com', 'https://www.wikipedia.org']) await browser.dispatch({ type: 'tab.new', url })
      await delay(5000)
      await shot(browser.win.webContents, name)
    } else if (name === 'page-fullscreen') {
      // Plein écran demandé par la page (touche F sur YouTube) : la vue doit couvrir toute la fenêtre.
      await browser.dispatch({ type: 'tab.new', url: 'data:text/html,<body style="background:%23c00"><h1>video</h1></body>' })
      await delay(1500)
      const id = browser.activeTabId
      const view = id ? browser.viewOf(id) : undefined
      const report = (label: string) => {
        const children = browser.win.contentView.children
        console.log(`[scenario] ${name} ${label}`, JSON.stringify({ bounds: view?.getBounds(), window: browser.win.getContentSize(), top: view ? children.indexOf(view) === children.length - 1 : null, fullscreen: browser.win.isFullScreen() }))
      }
      report('avant')
      await view?.webContents.executeJavaScript('document.body.requestFullscreen()', true)
      await delay(2500)
      report('pendant')
      await view?.webContents.executeJavaScript('document.exitFullscreen()', true)
      await delay(2500)
      report('après')
    } else if (name === 'dev-url') {
      // Barre du Developer Mode (localhost) : clic sur l'URL, saisie, Entrée.
      await browser.dispatch({ type: 'tab.new', url: 'http://localhost:5555/' })
      await delay(1500)
      const wc = browser.win.webContents
      await wc.executeJavaScript(`document.querySelector('.dev-url')?.click()`)
      await delay(300)
      console.log(`[scenario] ${name} champ`, await wc.executeJavaScript(`(() => { const i = document.querySelector('input.dev-url-input'); return i ? { value: i.value, focused: document.activeElement === i, selected: i.selectionEnd - i.selectionStart } : null })()`))
      wc.insertText('example.com')
      await delay(200)
      await shot(wc, name)
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
      wc.sendInputEvent({ type: 'char', keyCode: '\r' })
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
      await delay(3000)
      const id = browser.activeTabId
      console.log(`[scenario] ${name} après Entrée`, id && browser.viewOf(id)?.webContents.getURL(), 'champ encore là :', await wc.executeJavaScript(`!!document.querySelector('input.dev-url-input')`))
    } else if (name === 'ui') {
      await shot(browser.win.webContents, name)
    } else if (name === 'theme') {
      browser.openThemeEditor()
      await delay(1200)
      await shot(views.overlay, name)
      await browser.dispatch({ type: 'overlay.close' })
    } else if (name === 'update') {
      // Mise à jour (avec BROWSY_UPDATE_FEED) : vérification, pop-up, puis Réglages › À propos.
      await app.updater.check()
      await delay(1500)
      console.log(`[scenario] ${name} état`, JSON.stringify({ ...app.updater.state, latest: app.updater.state.latest?.version }))
      await shot(views.update, name)
      app.openSettings('about')
      await delay(2000)
      const settings = (await import('electron')).BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=settings'))
      if (settings) await shot(settings.webContents, `${name}-reglages`)
    } else if (name === 'update-shot') {
      // Pop-up telle qu'au lancement (ex. « Nouveautés » après une mise à jour).
      await shot(views.update, name)
    } else if (name === 'update-install') {
      // Télécharge, vérifie, remplace l'app à son emplacement et relance (Browsy quitte).
      const started = Date.now()
      const timer = setInterval(() => console.log(`[scenario] ${name}`, app.updater.state.status, Math.round(app.updater.state.progress * 100), app.updater.state.error ?? ''), 500)
      await app.updater.install()
      clearInterval(timer)
      console.log(`[scenario] ${name} fin après ${Date.now() - started} ms`, app.updater.state.status, app.updater.state.error ?? '')
      if (app.updater.state.status === 'downloading' || app.updater.state.status === 'installing') await shot(views.update, `${name}-progression`)
    } else if (name === 'settings') {
      app.openSettings()
      await delay(2500)
      const { BrowserWindow } = await import('electron')
      const win = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Réglages' || w.webContents.getURL().includes('view=settings'))
      if (win) await shot(win.webContents, name)
    } else if (name === 'onboarding') {
      // Fenêtre d'accueil du premier lancement : étape 1, puis étape 2 (sans lancer l'import).
      app.openOnboarding(browser)
      await delay(2500)
      const { BrowserWindow } = await import('electron')
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=onboarding'))
      if (win) {
        await shot(win.webContents, 'onboarding-source')
        await win.webContents.executeJavaScript("document.querySelector('.import-primary')?.click()")
        await delay(1500)
        await shot(win.webContents, 'onboarding-data')
      }
    } else if (name === 'reset') {
      // Réglages > Réinitialiser : la page seulement (le bouton efface tout et relance).
      app.openSettings('reset')
      await delay(2500)
      const { BrowserWindow } = await import('electron')
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=settings'))
      if (win) await shot(win.webContents, name)
    } else if (name === 'sites') {
      // Réglages > Sites : ajout d'un site, blocage de sa caméra, puis oubli. Modifie les autorisations : profil jetable.
      if (!process.env.BROWSY_USER_DATA) {
        console.log('[scenario] sites : profil jetable requis (BROWSY_USER_DATA)')
        continue
      }
      app.openSettings('sites')
      await delay(2500)
      const { BrowserWindow } = await import('electron')
      const wc = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=settings'))?.webContents
      if (!wc) continue
      const run = async (code: string) => {
        await wc.executeJavaScript(code)
        await delay(500)
      }
      const denied = () => permissionDecisions()['https://exemple.com|media:video'] === 'deny'
      await run(`(() => {
        const input = document.querySelector('.settings-add input')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'exemple.com')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      await run("document.querySelector('.settings-add button').click()")
      await run(`(() => {
        const select = document.querySelector('.site-permission select')
        select.value = 'deny'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })()`)
      console.log(`[scenario] sites blocage : ${denied() ? 'OK' : 'ÉCHEC'}`)
      await shot(wc, name)
      await run("document.querySelector('.site-group-body .settings-button').click()")
      console.log(`[scenario] sites oubli : ${denied() ? 'ÉCHEC' : 'OK'}`)
    } else if (name === 'import') {
      // Réglages > Importer : étape 1 (navigateur), puis étape 2 (données).
      app.openSettings('import')
      await delay(2500)
      const { BrowserWindow } = await import('electron')
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=settings'))
      if (win) {
        await shot(win.webContents, 'import-source')
        await win.webContents.executeJavaScript("document.querySelector('.import-primary')?.click()")
        await delay(1500)
        await shot(win.webContents, 'import-data')
        // L'import lui-même modifie l'état : seulement avec un dossier de données jetable.
        if (process.env.BROWSY_USER_DATA) {
          await win.webContents.executeJavaScript("document.querySelector('.import-primary')?.click()")
          await delay(8000)
          await shot(win.webContents, 'import-done')
          await shot(browser.win.webContents, 'import-sidebar')
        }
      }
    } else if (name === 'private') {
      const priv = app.newWindow({ private: true })
      await delay(2500)
      await shot(priv.win.webContents, name)
      priv.win.close()
    } else if (name === 'little') {
      // Ouverture dans un Space du même profil, puis d'un autre profil ; ⌘W (menu) ferme la mini-fenêtre seule.
      const { createSpace, tabIdsIn } = await import('../shared/model')
      const url = process.env.BROWSY_START_URL ?? 'https://example.com/'
      const same = createSpace(app.state, 'Même profil')
      app.state.profiles.push({ id: 'scenario', name: 'Autre' })
      const other = createSpace(app.state, 'Autre profil', 'scenario')
      for (const [label, space] of [['même profil', same], ['autre profil', other]] as const) {
        const little = app.openLittle(url)
        await delay(2500)
        await shot(little.win.webContents, space === same ? name : 'little-autre')
        const [first, before] = [tabIdsIn(app.state.spaces[0].today).length, tabIdsIn(space.today).length]
        await little.expand(space.id)
        await delay(1500)
        const ok = tabIdsIn(space.today).length === before + 1 && tabIdsIn(app.state.spaces[0].today).length === first && little.win.isDestroyed()
        console.log(`[scenario] little ${label} : ${ok ? 'OK' : 'ÉCHEC'} (${browser.space.name}, ${browser.activeWebContents()?.getURL()})`)
      }
      const little = app.openLittle(url)
      await delay(2500)
      const { Menu } = await import('electron')
      const tabs = Object.keys(app.state.tabs).length
      const focused = little.win.isFocused()
      Menu.getApplicationMenu()?.items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.accelerator === 'CmdOrCtrl+W')?.click()
      await delay(500)
      console.log(`[scenario] little ⌘W : ${little.win.isDestroyed() && Object.keys(app.state.tabs).length === tabs ? 'OK' : 'ÉCHEC'} (focus ${focused})`)
    } else if (name === 'open-file') {
      // Fichier ouvert depuis le Finder, au nom à échapper : mini-fenêtre, ressources relatives comprises, puis onglet.
      const { app: electronApp } = await import('electron')
      const path = `${prefix}-été #1.html`
      writeFileSync(`${prefix}-local.js`, "document.title = 'script chargé'")
      writeFileSync(path, `<meta charset="utf-8"><h1>Fichier local</h1><script src="${prefix.split('/').pop()}-local.js"></script>`)
      electronApp.emit('open-file', { preventDefault() {} }, path)
      await delay(2500)
      const little = [...app.littles].pop()
      if (little) await shot(little.win.webContents, name)
      const title = little?.state()?.title
      const bar = await little?.win.webContents.executeJavaScript("document.querySelector('.little-host').textContent + (document.querySelector('.little-open') ? '' : ' (sans bouton)')")
      await little?.expand()
      await delay(1000)
      const tabUrl = browser.activeWebContents()?.getURL() ?? ''
      console.log(`[scenario] open-file : ${title === 'script chargé' && bar === path.split('/').pop() && tabUrl.startsWith('file:') ? 'OK' : 'ÉCHEC'} (${title}, barre « ${bar} », ${tabUrl})`)
    } else if (name === 'pinned-redirect') {
      // Onglet épinglé dont la page redirige d'elle-même vers un autre site (session expirée) : ni Peek, ni page blanche.
      const { createServer } = await import('node:http')
      const server = createServer((req, res) => {
        res.setHeader('content-type', 'text/html')
        const port = (server.address() as { port: number }).port
        if (req.url === '/expired') res.end(`<script>setTimeout(() => location.assign('http://localhost:${port}/login'), 200)</script>`)
        else if (req.url === '/link') res.end(`<a href="http://localhost:${port}/page" style="position:fixed;inset:0">lien</a>`)
        else res.end(`<title>${req.url}</title>${req.url}`)
      })
      await new Promise<void>((done) => server.listen(0, () => done()))
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      const id = await browser.newTab(`${base}/home`)
      await delay(1000)
      browser.togglePinActive()
      const wc = browser.viewOf(id)!.webContents
      const check = (label: string, ok: boolean) => console.log(`[scenario] ${label} : ${ok ? 'OK' : 'ÉCHEC'} (${wc.getURL()}, overlay ${browser.overlayState().kind})`)
      await wc.loadURL(`${base}/expired`)
      await delay(1500)
      check('redirection sans clic', wc.getURL().endsWith('/login') && browser.overlayState().kind !== 'peek')
      await wc.loadURL(`${base}/link`)
      wc.sendInputEvent({ type: 'mouseMove', x: 100, y: 100 })
      await delay(400)
      wc.sendInputEvent({ type: 'mouseDown', x: 100, y: 100, button: 'left', clickCount: 1 })
      wc.sendInputEvent({ type: 'mouseUp', x: 100, y: 100, button: 'left', clickCount: 1 })
      await delay(1500)
      check('lien cliqué dans Peek', wc.getURL().endsWith('/link') && browser.overlayState().kind === 'peek')
      await browser.dispatch({ type: 'peek.close' })
      await wc.executeJavaScript(`{ const w = window.open('about:blank'); setTimeout(() => { w.location.href = '${base}/opened' }, 300) }`, true)
      await delay(1500)
      const opened = browser.activeWebContents()
      console.log(`[scenario] window.open vide puis rempli : ${opened !== wc && opened?.getURL().endsWith('/opened') ? 'OK' : 'ÉCHEC'} (${opened?.getURL()})`)
      // Processus de la page arrêté en arrière-plan : elle revient quand on affiche l'onglet.
      wc.forcefullyCrashRenderer()
      await delay(500)
      await browser.selectTab(id)
      await delay(1500)
      check('page plantée relancée', !wc.isCrashed() && (await wc.executeJavaScript('document.body.innerText.length')) > 0)
      server.close()
    } else if (name === 'screen-time') {
      await screenTimeScenario(app, browser, shot)
    } else if (name === 'peek') {
      const id = browser.activeTabId
      if (id) await browser.openPeek('https://example.com/', id)
      await delay(4000)
      await shot(views.overlay, name)
      // Peek doit rester au-dessus de l'overlay (et de son fond flouté) après chaque mise à jour.
      const peek = browser.devPeek()
      if (!peek) console.log('[scenario] peek : aucune vue')
      else {
        console.log(`[scenario] peek pile ${peek.index + 1}/${peek.count} ${peek.index === peek.count - 1 ? 'OK au premier plan' : 'ÉCHEC recouverte'}`)
        console.log('[scenario] peek bornes', JSON.stringify(peek.view.getBounds()), 'focus', peek.view.webContents.isFocused())
        await shot(peek.view.webContents, 'peek-page')
      }
      await browser.dispatch({ type: 'peek.close' })
    }
  }
}

/** Temps d'écran : temps injecté, blocage dans chaque type de fenêtre, rallonge, puis captures. Modifie les limites : profil jetable. */
async function screenTimeScenario(app: App, browser: Browser, shot: (wc: Electron.WebContents, name: string) => Promise<void>): Promise<void> {
  if (!process.env.BROWSY_USER_DATA) return console.log('[scenario] screen-time : profil jetable requis (BROWSY_USER_DATA)')
  const { createServer } = await import('node:http')
  // Vidéo produite par la page elle-même : une vraie lecture, sans fichier ni réseau.
  const page = `<title>Vidéo</title><video muted style="width:640px;height:360px"></video><canvas width="640" height="360" hidden></canvas><script>
    const c = document.querySelector('canvas'), x = c.getContext('2d'), v = document.querySelector('video')
    setInterval(() => { x.fillStyle = 'hsl(' + (Date.now() / 20 % 360) + ' 60% 50%)'; x.fillRect(0, 0, 640, 360) }, 40)
    v.srcObject = c.captureStream(25); v.play()</script>`
  const server = createServer((_req, res) => res.setHeader('content-type', 'text/html; charset=utf-8').end(page))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()))
  const { port } = server.address() as { port: number }
  const [site, other] = [`http://video.localhost:${port}/`, `http://127.0.0.1:${port}/`]
  const { screenTime } = app
  const check = (label: string, ok: boolean, detail = '') => console.log(`[scenario] screen-time ${label} : ${ok ? 'OK' : 'ÉCHEC'} ${detail}`)
  const visible = (id: string) => !!browser.viewOf(id)?.getVisible()
  const paused = (wc?: Electron.WebContents) => wc?.executeJavaScript("document.querySelector('video').paused")
  const exhaust = () => {
    screenTime.setLimit('video.localhost', 1)
    screenTime.record('video.localhost', 'active', 60_000)
    app.checkScreenTime()
  }

  const id = await browser.newTab(site)
  await delay(1500)
  const before = screenTime.usageFor(site)?.usedMs ?? 0
  await delay(11_000)
  const counted = (screenTime.usageFor(site)?.usedMs ?? 0) - before
  check('vidéo visible comptée sans focus', counted >= 5000 && counted <= 15_000, `(${counted} ms)`)

  exhaust()
  await delay(600)
  check('page masquée', !visible(id) && browser.uiState().blocked.length === 1)
  check('vidéo en pause', (await paused(browser.viewOf(id)?.webContents)) === true)
  await browser.viewOf(id)?.webContents.executeJavaScript("document.querySelector('video').play().catch(() => {})", true)
  await delay(600)
  check('vidéo relancée, remise en pause', (await paused(browser.viewOf(id)?.webContents)) === true)
  await shot(browser.win.webContents, 'screen-time-bloque')

  const free = await browser.newTab(other)
  await delay(1200)
  check('autre site libre', visible(free) && !browser.uiState().blocked.length)
  await browser.selectTab(id)
  check('retour sur le site bloqué', !visible(id))
  await browser.dispatch({ type: 'split.create', ids: [id, free] })
  await delay(600)
  check('Split View : un seul panneau bloqué', !visible(id) && visible(free) && browser.uiState().blocked.length === 1)
  await shot(browser.win.webContents, 'screen-time-split')

  await browser.openPeek(site, free)
  await delay(1500)
  check('Peek bloqué', !!browser.uiState().peekBlock && !browser.devPeek()?.view.getVisible())
  await shot(browser.overlayWebContents, 'screen-time-peek')
  await browser.dispatch({ type: 'peek.close' })

  const little = app.openLittle(site)
  await delay(2500)
  check('mini-fenêtre bloquée', !!little.state()?.block)
  await shot(little.win.webContents, 'screen-time-mini')

  await browser.win.webContents.executeJavaScript("document.querySelector('.limit-extend').click()")
  await delay(600)
  const usage = screenTime.usageFor(site)
  check('+ 15 min', visible(id) && !little.state()?.block && Math.round(((usage?.limit?.allowedMs ?? 0) - (usage?.usedMs ?? 0)) / 60_000) === 15)
  little.win.close()

  await browser.selectTab(id)
  await browser.openSiteControls({ x: 200, y: 50, width: 28, height: 28 })
  await delay(700)
  await shot(browser.overlayWebContents, 'screen-time-menu')
  await browser.dispatch({ type: 'overlay.close' })
  server.close()
  app.openSettings('screen-time')
  await delay(2500)
  const { BrowserWindow } = await import('electron')
  const settings = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=settings'))
  if (!settings) return
  await shot(settings.webContents, 'screen-time-reglages')
  // Semaine précédente, souris sur le troisième jour : infobulle.
  await settings.webContents.executeJavaScript("document.querySelector('.st-period button').click()")
  await delay(500)
  const column = await settings.webContents.executeJavaScript("(() => { const r = document.querySelectorAll('.st-column')[2].getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.bottom - 20) } })()")
  settings.webContents.sendInputEvent({ type: 'mouseMove', ...column })
  await delay(400)
  check('infobulle au survol', await settings.webContents.executeJavaScript("!!document.querySelector('.st-tooltip')"))
  await shot(settings.webContents, 'screen-time-infobulle')
  await settings.webContents.executeJavaScript("[...document.querySelectorAll('.st-toolbar .segment')].at(-1).click()")
  await delay(500)
  await shot(settings.webContents, 'screen-time-jour')
  await settings.webContents.executeJavaScript("document.querySelector('.settings-main').scrollTo(0, 1e5)")
  await delay(300)
  await shot(settings.webContents, 'screen-time-limites')
}
