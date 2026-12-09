import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.resolve(__dirname, '..')
const repoDir = path.resolve(frontendDir, '..')
const electronBin = path.join(
  frontendDir,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron',
)

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.consoleErrors = []
    this.pageErrors = []
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP open timeout')), 10000)
      this.ws.addEventListener('open', () => {
        clearTimeout(t)
        resolve()
      })
      this.ws.addEventListener('error', (err) => {
        clearTimeout(t)
        reject(err)
      })
    })
    this.ws.addEventListener('message', (msg) => {
      const data = JSON.parse(String(msg.data))
      if (typeof data.id === 'number') {
        const entry = this.pending.get(data.id)
        if (entry) {
          this.pending.delete(data.id)
          if (data.error) entry.reject(new Error(`${entry.method}: ${data.error.message}`))
          else entry.resolve(data.result)
        }
        return
      }
      if (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error') {
        this.consoleErrors.push(
          (data.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '),
        )
      } else if (data.method === 'Runtime.exceptionThrown') {
        this.pageErrors.push(data.params?.exceptionDetails?.text || 'exception')
      }
    })
    await this.send('Runtime.enable')
    await this.send('Page.enable')
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Timeout: ${method}`))
      }, 10000)
      this.pending.set(id, {
        method,
        resolve: (r) => {
          clearTimeout(t)
          resolve(r)
        },
        reject: (e) => {
          clearTimeout(t)
          reject(e)
        },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evalJs(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text)
    return res.result?.value
  }

  async waitFor(expr, timeoutMs = 8000, desc = 'condition') {
    const end = Date.now() + timeoutMs
    while (Date.now() < end) {
      const v = await this.evalJs(expr)
      if (v) return v
      await delay(50)
    }
    throw new Error(`Timed out waiting for ${desc}`)
  }

  async sendKey(key, code, keyCode, modifiers = 0) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      modifiers,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    })
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      modifiers,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    })
  }

  close() {
    try {
      this.ws.close()
    } catch {}
  }
}

async function launchElectron({ userDataDir, dialogResponseFile }) {
  const env = {
    ...process.env,
    COMPILECRAFT_CLI_PATH: path.join(
      repoDir,
      'bin',
      process.platform === 'win32' ? 'compilecraft.exe' : 'compilecraft',
    ),
    COMPILECRAFT_USER_DATA_DIR: userDataDir,
    COMPILECRAFT_E2E_DIALOG_RESPONSE_FILE: dialogResponseFile,
  }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(electronBin, [frontendDir, '--remote-debugging-port=0', '--no-sandbox'], {
    cwd: repoDir,
    shell: false,
    windowsHide: true,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let port = null
  let err = ''
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Boot timeout: ${err}`)), 15000)
    child.stderr.on('data', (c) => {
      err += c.toString('utf8')
      const m = err.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
      if (m && !port) {
        port = Number(m[1])
        clearTimeout(t)
        resolve()
      }
    })
  })
  let target = null
  for (let i = 0; i < 50; i++) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    target = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl)
    if (target) break
    await delay(100)
  }
  const cdp = new CdpClient(target.webSocketDebuggerUrl)
  await cdp.connect()
  return { child, cdp }
}

async function replaceMonacoContent(cdp, source) {
  await cdp.evalJs(
    `document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea').focus()`,
  )
  await cdp.sendKey('a', 'KeyA', 65, 2)
  await cdp.evalJs(`(() => {
    const ta = document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea');
    const dt = new DataTransfer();
    dt.setData('text/plain', ${JSON.stringify(source)});
    ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`)
  await delay(80)
}

async function runTests() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-e2e-welcome-'))
  const userDataDir = path.join(tempRoot, 'user-data')
  const dialogResponseFile = path.join(tempRoot, 'dialog-response.json')
  const externalFile = path.join(tempRoot, 'sample.cpp')
  const sampleFolder = path.join(tempRoot, 'project')
  fs.mkdirSync(userDataDir, { recursive: true })
  fs.mkdirSync(path.join(sampleFolder, 'src'), { recursive: true })
  fs.writeFileSync(
    externalFile,
    '#include <iostream>\nusing namespace std;\nint main() {\n    cout << "WELCOME_OPEN_FILE_OK" << endl;\n    return 0;\n}\n',
    'utf8',
  )
  fs.writeFileSync(
    path.join(sampleFolder, 'src', 'app.c'),
    '#include <stdio.h>\nint main() {\n    printf("WELCOME_OPEN_FOLDER_OK\\n");\n    return 0;\n}\n',
    'utf8',
  )
  fs.writeFileSync(dialogResponseFile, JSON.stringify({}), 'utf8')

  const { child, cdp } = await launchElectron({ userDataDir, dialogResponseFile })
  const results = []
  const runCase = async (name, fn) => {
    try {
      await fn()
      results.push({ name, ok: true })
      console.log(`  [PASS] ${name}`)
    } catch (err) {
      results.push({ name, ok: false })
      console.error(`  [FAIL] ${name}: ${err?.message || err}`)
    }
  }

  try {
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="welcome-screen"]'))`,
      15000,
      'Welcome screen on startup',
    )

    await runCase('welcome_screen_displays_title_start_and_three_actions', async () => {
      const info = await cdp.evalJs(`({
        title: document.querySelector('[data-testid="welcome-title"]')?.textContent?.trim(),
        start: document.querySelector('[data-testid="welcome-section-start"]')?.textContent?.trim(),
        newFile: document.querySelector('[data-testid="welcome-new-file-btn"]')?.textContent?.trim(),
        openFile: document.querySelector('[data-testid="welcome-open-file-btn"]')?.textContent?.trim(),
        openFolder: document.querySelector('[data-testid="welcome-open-folder-btn"]')?.textContent?.trim(),
        hasMonaco: Boolean(document.querySelector('.monaco-editor')),
        topbarLogoLoaded: Boolean(
          document.querySelector('[data-testid="topbar-logo"]')?.complete &&
            document.querySelector('[data-testid="topbar-logo"]')?.naturalWidth > 0,
        ),
        welcomeLogoLoaded: Boolean(
          document.querySelector('[data-testid="welcome-logo"]')?.complete &&
            document.querySelector('[data-testid="welcome-logo"]')?.naturalWidth > 0,
        ),
      })`)
      if (
        info.title !== 'CompileCraft' ||
        info.start !== 'Start' ||
        info.newFile !== 'New File...' ||
        info.openFile !== 'Open File...' ||
        info.openFolder !== 'Open Folder...' ||
        info.hasMonaco ||
        !info.topbarLogoLoaded ||
        !info.welcomeLogoLoaded
      ) {
        throw new Error(`Unexpected welcome screen state: ${JSON.stringify(info)}`)
      }
    })

    await runCase('welcome_screen_adapts_to_light_and_dark_theme', async () => {
      await cdp.evalJs(`document.querySelector('[data-settings-trigger="true"]')?.click()`)
      await cdp.waitFor(`Boolean(document.querySelector('select[id$="-theme"]'))`, 4000, 'theme select')
      await cdp.evalJs(`(() => {
        const s = document.querySelector('select[id$="-theme"]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'light');
        s.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
      await cdp.waitFor(
        `document.documentElement.getAttribute('data-theme') === 'light'`,
        4000,
        'light theme on welcome screen',
      )
      await cdp.evalJs(`(() => {
        const s = document.querySelector('select[id$="-theme"]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'dark');
        s.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
      await cdp.waitFor(
        `document.documentElement.getAttribute('data-theme') === 'dark'`,
        4000,
        'dark theme restored on welcome screen',
      )
      await cdp.evalJs(`document.querySelector('[data-settings-trigger="true"]')?.click()`)
    })

    await runCase('welcome_new_file_opens_empty_tab_and_compiles', async () => {
      await cdp.evalJs(`document.querySelector('[data-testid="welcome-new-file-btn"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('button[aria-label="Close untitled.c"]') && document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea') && !document.querySelector('[data-testid="welcome-screen"]'))`,
        8000,
        'untitled.c opened and welcome screen dismissed',
      )
      await replaceMonacoContent(
        cdp,
        '#include <stdio.h>\nint main() {\n    printf("WELCOME_NEW_FILE_OK\\n");\n    return 0;\n}\n',
      )
      await cdp.evalJs(`document.querySelector('button[aria-label="Run compiler"]').click()`)
      await cdp.waitFor(
        `document.querySelector('[data-testid="program-output-stdout"]')?.textContent?.includes('WELCOME_NEW_FILE_OK')`,
        8000,
        'untitled.c compiled and ran',
      )
    })

    await runCase('closing_all_tabs_returns_to_welcome_screen', async () => {
      await cdp.evalJs(`document.querySelector('button[aria-label="Close untitled.c"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="confirm-dialog-confirm-btn"]'))`,
        4000,
        'discard confirm dialog',
      )
      await cdp.evalJs(`document.querySelector('[data-testid="confirm-dialog-confirm-btn"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="welcome-screen"]'))`,
        5000,
        'welcome screen returned after closing last tab',
      )
    })

    await runCase('welcome_open_file_loads_file_and_dismisses_welcome', async () => {
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ openFilePath: externalFile }), 'utf8')
      await cdp.evalJs(`document.querySelector('[data-testid="welcome-open-file-btn"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('button[aria-label="Close sample.cpp"]') && !document.querySelector('[data-testid="welcome-screen"]'))`,
        8000,
        'sample.cpp opened from welcome screen',
      )
    })

    await runCase('welcome_open_folder_loads_directory_and_dismisses_welcome', async () => {
      await cdp.evalJs(`document.querySelector('button[aria-label="Close sample.cpp"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="welcome-screen"]'))`,
        5000,
        'welcome screen visible again',
      )
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ openFolderPath: sampleFolder }), 'utf8')
      await cdp.evalJs(`document.querySelector('[data-testid="welcome-open-folder-btn"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('button[aria-label="Close app.c"]') && document.querySelector('[data-testid="explorer-folder-src"]') && !document.querySelector('[data-testid="welcome-screen"]'))`,
        8000,
        'project folder opened from welcome screen',
      )
    })

    if (cdp.consoleErrors.length || cdp.pageErrors.length) {
      throw new Error(
        `Renderer errors: console=${JSON.stringify(cdp.consoleErrors)} page=${JSON.stringify(cdp.pageErrors)}`,
      )
    }
  } finally {
    cdp.close()
    try {
      child.kill()
    } catch {}
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true })
    } catch {}
  }

  const passed = results.filter((r) => r.ok).length
  const failed = results.length - passed
  console.log(`\nWelcome Screen E2E Summary: ${passed} passed, ${failed} failed out of ${results.length} tests.`)
  process.exit(failed === 0 ? 0 : 1)
}

runTests().catch((err) => {
  console.error('Fatal Welcome Screen E2E error:', err)
  process.exit(1)
})
