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
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve() })
      this.ws.addEventListener('error', (err) => { clearTimeout(t); reject(err) })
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
        this.consoleErrors.push((data.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '))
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
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`Timeout: ${method}`)) }, 10000)
      this.pending.set(id, {
        method,
        resolve: (r) => { clearTimeout(t); resolve(r) },
        reject: (e) => { clearTimeout(t); reject(e) },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evalJs(expr) {
    const res = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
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
    try { this.ws.close() } catch {}
  }
}

async function launchElectron({ userDataDir, dialogResponseFile }) {
  const env = {
    ...process.env,
    COMPILECRAFT_CLI_PATH: path.join(repoDir, 'bin', process.platform === 'win32' ? 'compilecraft.exe' : 'compilecraft'),
    COMPILECRAFT_USER_DATA_DIR: userDataDir,
    COMPILECRAFT_E2E_DIALOG_RESPONSE_FILE: dialogResponseFile,
  }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(
    electronBin,
    [
      frontendDir,
      '--remote-debugging-port=0',
      '--no-sandbox',
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
    {
      cwd: repoDir, shell: false, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let port = null
  let err = ''
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Boot timeout: ${err}`)), 15000)
    child.stderr.on('data', (c) => {
      err += c.toString('utf8')
      const m = err.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
      if (m && !port) { port = Number(m[1]); clearTimeout(t); resolve() }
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
  return { child, cdp, port }
}

async function selectLanguage(cdp, language) {
  await cdp.evalJs(`(() => {
    const select = document.getElementById('language-selector');
    if (!select) throw new Error('language-selector missing');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, ${JSON.stringify(language)});
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await delay(40)
}

async function replaceMonacoContent(cdp, source) {
  await cdp.evalJs(`document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea').focus()`)
  await cdp.sendKey('a', 'KeyA', 65, 2)
  await cdp.evalJs(`(() => {
    const ta = document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea');
    const dt = new DataTransfer();
    dt.setData('text/plain', ${JSON.stringify(source)});
    ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`)
  await delay(80)
}

async function setReactInput(cdp, selector, value) {
  await cdp.evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await delay(30)
}

async function clickFileMenuItem(cdp, itemTestId) {
  await cdp.evalJs(`document.querySelector('[data-testid="explorer-file-menu-btn"]').click()`)
  await cdp.waitFor(`Boolean(document.querySelector('[data-testid="${itemTestId}"]'))`, 4000, itemTestId)
  await cdp.evalJs(`document.querySelector('[data-testid="${itemTestId}"]').click()`)
}

async function runTests() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-file-menu-e2e-'))
  const userDataDir = path.join(tempRoot, 'user-data')
  const dialogResponseFile = path.join(tempRoot, 'dialog-response.json')
  const externalDir = path.join(tempRoot, 'external')
  const folderDir = path.join(tempRoot, 'custom-folder')
  const wsDir = path.join(tempRoot, 'ws-folder')
  fs.mkdirSync(userDataDir, { recursive: true })
  fs.mkdirSync(externalDir, { recursive: true })
  fs.mkdirSync(path.join(folderDir, 'nested'), { recursive: true })
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true })

  const externalCppFile = path.join(externalDir, 'hello.cpp')
  fs.writeFileSync(
    externalCppFile,
    '#include <iostream>\nusing namespace std;\nint main() {\n    cout << "OPEN_FILE_CPP_OK" << endl;\n    return 0;\n}\n',
    'utf8',
  )

  fs.writeFileSync(
    path.join(folderDir, 'nested', 'folder_test.c'),
    '#include <stdio.h>\nint main() {\n    printf("OPEN_FOLDER_C_OK\\n");\n    return 0;\n}\n',
    'utf8',
  )

  fs.writeFileSync(
    path.join(wsDir, 'src', 'ws_prog.c'),
    '#include <stdio.h>\nint main() {\n    printf("OPEN_WORKSPACE_FILE_OK\\n");\n    return 0;\n}\n',
    'utf8',
  )
  const wsJsonFile = path.join(tempRoot, 'demo.compilecraft-workspace')
  fs.writeFileSync(
    wsJsonFile,
    JSON.stringify({
      name: 'DemoWorkspace',
      folders: [{ path: './ws-folder' }],
      activeFilePath: 'src/ws_prog.c',
      openFilePaths: ['src/ws_prog.c'],
      settings: {
        selectedLanguage: 'cpp',
        editorSettings: { theme: 'light', fontSize: 16 },
      },
    }),
    'utf8',
  )

  const saveAsTarget = path.join(externalDir, 'saved_new.c')
  fs.writeFileSync(dialogResponseFile, JSON.stringify({}), 'utf8')

  const { child, cdp, port } = await launchElectron({ userDataDir, dialogResponseFile })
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

  let exitedCleanly = false

  try {
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="explorer-file-menu-btn"]') && document.querySelector('[data-testid="explorer-empty-state"]') && document.querySelector('[data-testid="editor-empty-state"]'))`,
      15000,
      'IDE blank boot',
    )
    const initialMonaco = await cdp.evalJs(`Boolean(document.querySelector('.monaco-editor'))`)
    if (initialMonaco) {
      throw new Error('Expected no Monaco editor open on fresh blank startup')
    }

    await runCase('file_menu_items_and_no_tab_save_button', async () => {
      const tabButtons = await cdp.evalJs(`({
        hasTabSave: Boolean(document.querySelector('button[aria-label="Save session baseline"]')),
        hasTabRevert: Boolean(document.querySelector('button[aria-label="Revert session changes"]')),
      })`)
      if (tabButtons.hasTabSave) {
        throw new Error('Save button next to Revert must be removed')
      }
      if (!tabButtons.hasTabRevert) {
        throw new Error('Revert button must remain present')
      }

      await cdp.evalJs(`document.querySelector('[data-testid="explorer-file-menu-btn"]').click()`)
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="file-dropdown-menu"]'))`, 4000, 'dropdown visible')
      const items = await cdp.evalJs(`Array.from(document.querySelectorAll('[data-testid="file-dropdown-menu"] [role="menuitem"]')).map(el => el.dataset.testid)`)
      const expected = [
        'file-menu-new-file',
        'file-menu-new-window',
        'file-menu-open-file',
        'file-menu-open-folder',
        'file-menu-open-workspace',
        'file-menu-save',
        'file-menu-save-as',
        'file-menu-close-folder',
        'file-menu-close-window',
        'file-menu-exit',
      ]
      if (JSON.stringify(items) !== JSON.stringify(expected)) {
        throw new Error(`Unexpected menu items: ${JSON.stringify(items)}`)
      }
      await cdp.sendKey('Escape', 'Escape', 27)
      await cdp.waitFor(`!document.querySelector('[data-testid="file-dropdown-menu"]')`, 3000, 'dropdown closed on Escape')
    })

    await runCase('new_file_creates_tab_and_compiles', async () => {
      // 1) Inline validation + Escape cancel
      await clickFileMenuItem(cdp, 'file-menu-new-file')
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="new-file-input"]'))`, 4000, 'new-file-input opened')
      await setReactInput(cdp, '[data-testid="new-file-input"]', 'notes.txt')
      await cdp.sendKey('Enter', 'Enter', 13)
      const extErr = await cdp.waitFor(`document.querySelector('[data-testid="new-file-error-message"]')?.textContent`, 4000, 'unsupported ext error')
      if (!extErr.includes('.c, .cpp, and .java')) {
        throw new Error(`Unexpected new file error: ${extErr}`)
      }
      await cdp.sendKey('Escape', 'Escape', 27)
      await cdp.waitFor(`!document.querySelector('[data-testid="new-file-input"]')`, 4000, 'new-file-input closed on Escape')

      // 2) Create custom-named file calc_demo.c, edit, compile & run
      await clickFileMenuItem(cdp, 'file-menu-new-file')
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="new-file-input"]'))`, 4000, 'new-file-input reopened')
      await setReactInput(cdp, '[data-testid="new-file-input"]', 'calc_demo.c')
      await cdp.sendKey('Enter', 'Enter', 13)
      await cdp.waitFor(`Boolean(document.querySelector('button[aria-label="Close calc_demo.c"]'))`, 5000, 'calc_demo.c tab opened')
      await delay(80)
      const initialLines = await cdp.evalJs(`document.querySelector('.monaco-editor .view-lines')?.textContent?.trim() || ''`)
      if (initialLines.length > 0) {
        throw new Error(`Expected new file to start empty, got: ${JSON.stringify(initialLines)}`)
      }
      await replaceMonacoContent(cdp, '#include <stdio.h>\nint main() {\n    printf("NEW_FILE_OK\\n");\n    return 0;\n}\n')
      await selectLanguage(cdp, 'c')
      await cdp.evalJs(`document.querySelector('button[aria-label="Run compiler"]').click()`)
      await cdp.waitFor(
        `document.querySelector('[data-testid="program-output-stdout"]')?.textContent?.includes('NEW_FILE_OK')`,
        8000,
        'New File compiled and ran',
      )
    })

    await runCase('save_as_and_save_persist_external_file', async () => {
      // File -> Save on unsaved in-memory file opens Save File dialog and writes it
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ saveAsFilePath: saveAsTarget }), 'utf8')
      await clickFileMenuItem(cdp, 'file-menu-save')
      await cdp.waitFor(`Boolean(document.querySelector('button[aria-label="Close saved_new.c"]'))`, 5000, 'tab updated to saved_new.c')
      const content1 = fs.readFileSync(saveAsTarget, 'utf8')
      if (!content1.includes('NEW_FILE_OK')) {
        throw new Error(`File -> Save did not write expected content: ${content1}`)
      }

      // Edit and overwrite via File -> Save
      await replaceMonacoContent(cdp, '#include <stdio.h>\nint main() {\n    printf("SAVED_V2_OK\\n");\n    return 0;\n}\n')
      await cdp.waitFor(`Boolean(document.querySelector('[aria-label="Unsaved changes"]'))`, 4000, 'dirty indicator after edit')
      await clickFileMenuItem(cdp, 'file-menu-save')
      await cdp.waitFor(`!document.querySelector('[aria-label="Unsaved changes"]')`, 5000, 'dirty indicator cleared after Save')
      const content2 = fs.readFileSync(saveAsTarget, 'utf8')
      if (!content2.includes('SAVED_V2_OK')) {
        throw new Error(`Save did not update file on disk: ${content2}`)
      }

      // File -> Save As creates a separate copy on disk without clobbering saved_new.c
      const saveAsCopyTarget = path.join(externalDir, 'saved_copy.c')
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ saveAsFilePath: saveAsCopyTarget }), 'utf8')
      await clickFileMenuItem(cdp, 'file-menu-save-as')
      await cdp.waitFor(`Boolean(document.querySelector('button[aria-label="Close saved_copy.c"]'))`, 5000, 'saved_copy.c tab opened')
      if (!fs.readFileSync(saveAsCopyTarget, 'utf8').includes('SAVED_V2_OK')) {
        throw new Error('Save As did not write saved_copy.c')
      }
    })

    await runCase('open_file_loads_external_cpp_and_runs', async () => {
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ openFilePath: externalCppFile }), 'utf8')
      await clickFileMenuItem(cdp, 'file-menu-open-file')
      await cdp.waitFor(`Boolean(document.querySelector('button[aria-label="Close hello.cpp"]'))`, 5000, 'hello.cpp tab opened')
      await selectLanguage(cdp, 'cpp')
      await cdp.evalJs(`document.querySelector('button[aria-label="Run compiler"]').click()`)
      await cdp.waitFor(
        `document.querySelector('[data-testid="program-output-stdout"]')?.textContent?.includes('OPEN_FILE_CPP_OK')`,
        8000,
        'Opened C++ file compiled and ran',
      )
    })

    await runCase('open_folder_loads_directory_tree', async () => {
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ openFolderPath: folderDir }), 'utf8')
      await clickFileMenuItem(cdp, 'file-menu-open-folder')
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="explorer-folder-nested"]') && document.querySelector('button[aria-label="Close folder_test.c"]'))`,
        6000,
        'folder_test.c loaded from Open Folder',
      )
      await selectLanguage(cdp, 'c')
      await cdp.evalJs(`document.querySelector('button[aria-label="Run compiler"]').click()`)
      await cdp.waitFor(
        `document.querySelector('[data-testid="program-output-stdout"]')?.textContent?.includes('OPEN_FOLDER_C_OK')`,
        8000,
        'Open Folder file executed',
      )
    })

    await runCase('open_workspace_from_file_loads_workspace', async () => {
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ openWorkspaceFilePath: wsJsonFile }), 'utf8')
      await clickFileMenuItem(cdp, 'file-menu-open-workspace')
      await cdp.waitFor(
        `Boolean(document.querySelector('button[aria-label="Close ws_prog.c"]')) && document.querySelector('[data-testid="topbar-workspace-label"]')?.textContent?.includes('DemoWorkspace')`,
        6000,
        'DemoWorkspace loaded from workspace file',
      )
      const restored = await cdp.evalJs(`({
        lang: document.getElementById('language-selector')?.value,
        theme: document.documentElement.getAttribute('data-theme'),
      })`)
      if (restored.lang !== 'cpp' || restored.theme !== 'light') {
        throw new Error(`Workspace settings not restored: ${JSON.stringify(restored)}`)
      }
      // Switch theme back to dark for remaining tests and select C for ws_prog.c
      await cdp.evalJs(`document.querySelector('[data-settings-trigger="true"]')?.click()`)
      await cdp.waitFor(`Boolean(document.querySelector('select[id$="-theme"]'))`, 4000, 'theme select')
      await cdp.evalJs(`(() => {
        const s = document.querySelector('select[id$="-theme"]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'dark');
        s.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
      await cdp.evalJs(`document.querySelector('[data-settings-trigger="true"]')?.click()`)
      await selectLanguage(cdp, 'c')
      await cdp.evalJs(`document.querySelector('button[aria-label="Run compiler"]').click()`)
      await cdp.waitFor(
        `document.querySelector('[data-testid="program-output-stdout"]')?.textContent?.includes('OPEN_WORKSPACE_FILE_OK')`,
        8000,
        'Open Workspace from File executed',
      )
    })

    await runCase('close_folder_clears_explorer_and_tabs', async () => {
      await clickFileMenuItem(cdp, 'file-menu-close-folder')
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="explorer-empty-state"]')) && !document.querySelector('button[aria-label^="Close "]')`,
        5000,
        'Explorer cleared after Close Folder',
      )
      // Verify New File also works cleanly when no folder is open
      await clickFileMenuItem(cdp, 'file-menu-new-file')
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="new-file-input"]'))`, 4000, 'new-file-input in empty explorer')
      await setReactInput(cdp, '[data-testid="new-file-input"]', 'fresh_file.c')
      await cdp.sendKey('Enter', 'Enter', 13)
      await cdp.waitFor(`Boolean(document.querySelector('button[aria-label="Close fresh_file.c"]'))`, 5000, 'fresh_file.c created after Close Folder')
    })

    await runCase('new_window_and_close_window_work', async () => {
      const initialList = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const initialIds = new Set(initialList.filter((x) => x.type === 'page').map((x) => x.id))

      await clickFileMenuItem(cdp, 'file-menu-new-window')
      let secondTarget = null
      let pages = []
      const deadline = Date.now() + 10000
      while (Date.now() < deadline) {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
        pages = list.filter((x) => x.type === 'page' && x.webSocketDebuggerUrl)
        secondTarget = pages.find((x) => !initialIds.has(x.id)) || null
        if (pages.length >= 2 && secondTarget) break
        await delay(100)
      }
      if (pages.length < 2 || !secondTarget) {
        throw new Error(`Expected 2 Electron windows, found ${pages.length}`)
      }
      const cdp2 = new CdpClient(secondTarget.webSocketDebuggerUrl)
      await cdp2.connect()
      try {
        await cdp2.waitFor(
          `Boolean(document.querySelector('[data-testid="explorer-file-menu-btn"]')) && Boolean(document.querySelector('[data-testid="explorer-empty-state"]')) && Boolean(document.querySelector('[data-testid="editor-empty-state"]'))`,
          10000,
          'second window booted independently',
        )
        // Create a blank file in 2nd window, dirty it, and test Close Window unsaved prompt
        await clickFileMenuItem(cdp2, 'file-menu-new-file')
        await cdp2.waitFor(`Boolean(document.querySelector('[data-testid="new-file-input"]'))`, 4000, '2nd window new-file-input')
        await cdp2.sendKey('Enter', 'Enter', 13)
        await cdp2.waitFor(
          `Boolean(document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea'))`,
          8000,
          '2nd window Monaco ready',
        )
        await replaceMonacoContent(cdp2, '#include <stdio.h>\nint main() { return 0; }\n')
        await cdp2.waitFor(`Boolean(document.querySelector('[aria-label="Unsaved changes"]'))`, 4000, '2nd window dirty dot')
        await clickFileMenuItem(cdp2, 'file-menu-close-window')
        await cdp2.waitFor(
          `Boolean(document.querySelector('[data-testid="confirm-dialog-secondary-btn"]'))`,
          4000,
          'Close Window unsaved changes prompt',
        )
        await cdp2.evalJs(`document.querySelector('[data-testid="confirm-dialog-cancel-btn"]').click()`)
        await cdp2.waitFor(`!document.querySelector('[data-testid="confirm-dialog-secondary-btn"]')`, 3000, 'Cancel kept 2nd window open')

        await clickFileMenuItem(cdp2, 'file-menu-close-window')
        await cdp2.waitFor(
          `Boolean(document.querySelector('[data-testid="confirm-dialog-secondary-btn"]'))`,
          4000,
          'Close Window unsaved changes prompt reopened',
        )
        void cdp2.evalJs(`document.querySelector('[data-testid="confirm-dialog-secondary-btn"]').click()`).catch(() => {})
      } finally {
        cdp2.close()
      }

      const closeDeadline = Date.now() + 8000
      let remaining = pages.length
      while (Date.now() < closeDeadline) {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
        remaining = list.filter((x) => x.type === 'page').length
        if (remaining === 1) break
        await delay(100)
      }
      if (remaining !== 1) {
        throw new Error(`Expected 1 window after Close Window, got ${remaining}`)
      }
    })

    await runCase('exit_closes_application_cleanly', async () => {
      // Type into fresh_file.c so Exit prompts to save
      await replaceMonacoContent(cdp, '#include <stdio.h>\nint main() {\n    printf("EXIT_SAVE_OK\\n");\n    return 0;\n}\n')
      await cdp.waitFor(`Boolean(document.querySelector('[aria-label="Unsaved changes"]'))`, 4000, 'dirty dot before exit')

      await clickFileMenuItem(cdp, 'file-menu-exit')
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="confirm-dialog-secondary-btn"]'))`,
        4000,
        'Exit unsaved changes prompt',
      )
      await cdp.evalJs(`document.querySelector('[data-testid="confirm-dialog-cancel-btn"]').click()`)
      await cdp.waitFor(`!document.querySelector('[data-testid="confirm-dialog-secondary-btn"]')`, 3000, 'Cancel kept app running')

      const exitSavePath = path.join(externalDir, 'exit_saved.c')
      fs.writeFileSync(dialogResponseFile, JSON.stringify({ saveAsFilePath: exitSavePath }), 'utf8')
      const exitPromise = new Promise((resolve) => {
        child.once('exit', (code) => resolve(code))
      })
      await clickFileMenuItem(cdp, 'file-menu-exit')
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="confirm-dialog-confirm-btn"]'))`,
        4000,
        'Exit Save & Exit button',
      )
      void cdp.evalJs(`document.querySelector('[data-testid="confirm-dialog-confirm-btn"]').click()`).catch(() => {})
      const code = await Promise.race([
        exitPromise,
        delay(8000).then(() => 'TIMEOUT'),
      ])
      if (code === 'TIMEOUT') {
        throw new Error('Electron did not exit after clicking Save & Exit')
      }
      if (!fs.existsSync(exitSavePath) || !fs.readFileSync(exitSavePath, 'utf8').includes('EXIT_SAVE_OK')) {
        throw new Error('Exit -> Save & Exit did not save untitled file to disk')
      }
      exitedCleanly = true
    })

    if (cdp.consoleErrors.length || cdp.pageErrors.length) {
      throw new Error(`Renderer errors: console=${JSON.stringify(cdp.consoleErrors)} page=${JSON.stringify(cdp.pageErrors)}`)
    }
  } finally {
    cdp.close()
    if (!exitedCleanly) {
      try { child.kill() } catch {}
    }
    try { fs.rmSync(tempRoot, { recursive: true, force: true }) } catch {}
  }

  const passed = results.filter((r) => r.ok).length
  const failed = results.length - passed
  console.log(`\nElectron File Menu E2E Summary: ${passed} passed, ${failed} failed out of ${results.length} tests.`)
  process.exit(failed === 0 ? 0 : 1)
}

runTests().catch((err) => {
  console.error('Fatal File Menu E2E error:', err)
  process.exit(1)
})
