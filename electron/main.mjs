import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, Menu, dialog, shell } from 'electron'

const devPort = 5173
const useDevServer = !app.isPackaged && !process.argv.includes('--prod')

let mainWindow = null
let devProcess = null
let prodServer = null
let appOrigin = ''

app.setName('VirtualDoc')

const hasInstanceLock = app.requestSingleInstanceLock()
if (!hasInstanceLock) app.quit()

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

function isAppUrl(url) {
  return appOrigin !== '' && url.startsWith(appOrigin)
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 880,
    minHeight: 640,
    title: 'VirtualDoc',
    backgroundColor: '#f8f9fa',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      partition: 'virtualdoc',
    },
  })

  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAppUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    void shell.openExternal(url)
  })

  mainWindow = win
  return win
}

async function serverIsUp(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(500) })
    return response.status < 500
  } catch {
    return false
  }
}

async function waitForDevServer(child) {
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('本地服务启动失败')
    if (await serverIsUp(devPort)) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('本地服务启动超时')
}

async function ensureDevServer() {
  if (await serverIsUp(devPort)) return
  const node = process.env.npm_node_execpath || 'node'
  const vite = path.join(app.getAppPath(), 'node_modules', 'vite', 'bin', 'vite.js')
  devProcess = spawn(node, [vite, '--host', '127.0.0.1', '--port', String(devPort), '--strictPort'], {
    cwd: app.getAppPath(),
    stdio: 'inherit',
    windowsHide: true,
  })
  await waitForDevServer(devProcess)
}

let prodApi = null

const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
  ['.ttf', 'font/ttf'],
])

async function startProdServer() {
  process.env.VIRTUALDOC_ROOT = app.getPath('userData')
  process.env.VIRTUALDOC_DATA = path.join(app.getPath('userData'), 'documents')
  process.env.VIRTUALDOC_OFFICIAL_LANGUAGES = path.join(app.getAppPath(), 'languages')
  prodApi = await import(pathToFileURL(path.join(app.getAppPath(), 'dist-electron', 'api.js')).href)
  const distDir = path.resolve(app.getAppPath(), 'dist')

  await new Promise((resolve, reject) => {
    prodServer = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        const pathname = decodeURIComponent(url.pathname.replace(/\/$/, '') || '/')
        if (pathname.startsWith('/api/')) {
          await prodApi.handleApi(req, res)
          return
        }

        const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
        const file = path.resolve(distDir, relative)
        const insideDist = file === distDir || file.startsWith(`${distDir}${path.sep}`)
        if (!insideDist) {
          res.statusCode = 403
          res.end('forbidden')
          return
        }

        try {
          const data = await readFile(file)
          res.setHeader('content-type', mimeTypes.get(path.extname(file)) ?? 'application/octet-stream')
          res.end(data)
        } catch {
          const html = await readFile(path.join(distDir, 'index.html'))
          res.setHeader('content-type', 'text/html; charset=utf-8')
          res.end(html)
        }
      })().catch(() => {
        if (!res.headersSent) res.statusCode = 500
        res.end('error')
      })
    })
    prodServer.once('error', reject)
    prodServer.listen(0, '127.0.0.1', resolve)
  })

  const address = prodServer.address()
  if (!address || typeof address === 'string') throw new Error('本地服务启动失败')
  return address.port
}

async function start() {
  Menu.setApplicationMenu(null)
  try {
    if (useDevServer) {
      await ensureDevServer()
      appOrigin = `http://127.0.0.1:${devPort}`
    } else {
      const port = await startProdServer()
      appOrigin = `http://127.0.0.1:${port}`
    }
    const win = createWindow()
    await win.loadURL(appOrigin)
  } catch (error) {
    dialog.showErrorBox('VirtualDoc 无法打开', error instanceof Error ? error.message : '本地服务启动失败')
    app.quit()
  }
}

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', () => {
  if (devProcess && devProcess.exitCode === null) devProcess.kill()
  prodServer?.close()
})

if (hasInstanceLock) {
  app.whenReady().then(start)
}
