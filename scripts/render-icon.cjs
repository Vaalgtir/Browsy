// Rend build/icon.svg en build/icon.png (1024 px, fond transparent) avec l'Electron du projet.
// Usage : npx electron scripts/render-icon.cjs build/icon.svg build/icon.png

const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path')
const [svgPath, outPath] = process.argv.slice(-2)
app.setPath('userData', path.join(require('os').tmpdir(), 'browsy-icon-render'))
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false,
    useContentSize: true, webPreferences: { offscreen: true, zoomFactor: 1 } })
  const svg = fs.readFileSync(svgPath, 'utf8')
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'))
  await new Promise(r => setTimeout(r, 300))
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 })
  fs.writeFileSync(outPath, img.resize({ width: 1024, height: 1024 }).toPNG())
  app.quit()
})
