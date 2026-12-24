import { BrowserWindow, Menu, app, type MenuItemConstructorOptions } from 'electron'
import type { Browser } from './Browser'
import { COMMANDS, acceleratorOf, type Command, type MenuName } from './commands'

const MENUS: MenuName[] = ['Fichier', 'Édition', 'Présentation', 'Historique', 'Onglets', 'Spaces']

/** Rôles standards de macOS en tête du menu Édition. */
const EDIT_ROLES: MenuItemConstructorOptions[] = [
  { role: 'undo', label: 'Annuler' },
  { role: 'redo', label: 'Rétablir' },
  { type: 'separator' },
  { role: 'cut', label: 'Couper' },
  { role: 'copy', label: 'Copier' },
  { role: 'paste', label: 'Coller' },
  { role: 'pasteAndMatchStyle', label: 'Coller sans mise en forme' },
  { role: 'selectAll', label: 'Tout sélectionner' },
]

/**
 * Menu de l'application, construit depuis le registre des commandes
 * avec les raccourcis personnalisés. Les commandes s'appliquent à la fenêtre active.
 */
export function buildMenu(
  focused: () => Browser | undefined,
  overrides: Record<string, string>,
  actions: { openSettings: () => void; checkUpdates: () => void; isBrowserWindow: (win: BrowserWindow) => boolean },
): void {
  const run = (fn: (b: Browser) => unknown) => () => {
    const browser = focused()
    if (browser) void fn(browser)
  }

  // ⌘W dans une mini-fenêtre, les réglages ou une popup ferme cette fenêtre, pas un onglet de la fenêtre principale.
  const runCommand = (command: Command) => () => {
    const win = BrowserWindow.getFocusedWindow()
    if ((command.id === 'tab.close' || command.id === 'window.close') && win && !actions.isBrowserWindow(win)) win.close()
    else run(command.run)()
  }

  const commandItems = (menu: MenuName): MenuItemConstructorOptions[] => {
    const items: MenuItemConstructorOptions[] = []
    for (const command of COMMANDS.filter((c) => c.menu === menu)) {
      if (command.separator && items.length) items.push({ type: 'separator' })
      items.push({ label: command.label, accelerator: acceleratorOf(command, overrides), click: runCommand(command) })
      // Raccourcis secondaires (⌘= pour zoomer…), invisibles dans le menu.
      if (overrides[command.id] === undefined) {
        for (const alias of command.aliases ?? []) items.push({ label: command.label, accelerator: alias, visible: false, click: runCommand(command) })
      }
    }
    return items
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: `À propos de ${app.name}` },
        { label: 'Rechercher les mises à jour…', click: actions.checkUpdates },
        { type: 'separator' },
        { label: 'Réglages…', accelerator: 'CmdOrCtrl+,', click: actions.openSettings },
        {
          label: 'Définir comme navigateur par défaut',
          type: 'checkbox',
          checked: app.isDefaultProtocolClient('https'),
          enabled: app.isPackaged,
          click: (item) => {
            // macOS demande confirmation à l'utilisateur.
            app.setAsDefaultProtocolClient('http')
            app.setAsDefaultProtocolClient('https')
            item.checked = app.isDefaultProtocolClient('https')
          },
        },
        { type: 'separator' },
        { role: 'services', label: 'Services' },
        { type: 'separator' },
        { role: 'hide', label: `Masquer ${app.name}` },
        { role: 'hideOthers', label: 'Masquer les autres' },
        { role: 'unhide', label: 'Tout afficher' },
        { type: 'separator' },
        { role: 'quit', label: `Quitter ${app.name}` },
      ],
    },
    ...MENUS.map((menu) => ({
      label: menu,
      submenu: menu === 'Édition' ? [...EDIT_ROLES, ...commandItems(menu)] : commandItems(menu),
    })),
    { role: 'windowMenu', label: 'Fenêtre' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
