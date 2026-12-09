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

  async sendKey(key, code, keyCode, modifiers = 0, text = undefined) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      modifiers,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
      ...(text ? { text, unmodifiedText: text } : {}),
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

async function launchElectron(userDataDir, dialogResponseFile) {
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

async function openFileContextMenu(cdp, fileId) {
  await cdp.evalJs(`(() => {
    const row = document.querySelector('[data-testid="explorer-file-${fileId}"]')?.closest('div');
    if (!row) throw new Error('Missing explorer file row: ${fileId}');
    const r = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 8 }));
  })()`)
  await cdp.waitFor(
    `Boolean(document.querySelector('[data-testid="file-context-menu"]'))`,
    4000,
    'file context menu',
  )
}

async function openFolderContextMenu(cdp, folderTestId) {
  await cdp.evalJs(`(() => {
    const el = document.querySelector('[data-testid="${folderTestId}"]');
    if (!el) throw new Error('Missing explorer folder: ${folderTestId}');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 8 }));
  })()`)
  await cdp.waitFor(
    `Boolean(document.querySelector('[data-testid="folder-context-menu"]'))`,
    4000,
    'folder context menu',
  )
}

async function setRenameDraft(cdp, stem) {
  await cdp.evalJs(`(() => {
    const el = document.querySelector('[data-testid="rename-file-input"]');
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(stem)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await delay(30)
}

async function runTests() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-e2e-ctx-menu-'))
  const userDataDir = path.join(tempRoot, 'user-data')
  const sampleDir = path.join(tempRoot, 'sample-ws')
  const dialogResponseFile = path.join(tempRoot, 'dialog-response.json')
  fs.mkdirSync(userDataDir, { recursive: true })
  fs.mkdirSync(path.join(sampleDir, 'src', 'c'), { recursive: true })
  fs.mkdirSync(path.join(sampleDir, 'src', 'cpp'), { recursive: true })
  fs.mkdirSync(path.join(sampleDir, 'src', 'java'), { recursive: true })
  fs.writeFileSync(
    path.join(sampleDir, 'src', 'c', 'Main.c'),
    '#include <stdio.h>\nint main() { printf("C OK\\n"); return 0; }\n',
    'utf8',
  )
  fs.writeFileSync(
    path.join(sampleDir, 'src', 'cpp', 'Main.cpp'),
    '#include <iostream>\nint main() { std::cout << "CPP OK" << std::endl; return 0; }\n',
    'utf8',
  )
  fs.writeFileSync(
    path.join(sampleDir, 'src', 'java', 'Main.java'),
    'public class Main { public static void main(String[] args) { System.out.println("JAVA OK"); } }\n',
    'utf8',
  )
  fs.writeFileSync(dialogResponseFile, JSON.stringify({ openFolderPath: sampleDir }), 'utf8')

  const { child, cdp } = await launchElectron(userDataDir, dialogResponseFile)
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
      `Boolean(document.querySelector('[data-testid="explorer-empty-state"]') && document.querySelector('[data-testid="editor-empty-state"]'))`,
      15000,
      'IDE blank boot',
    )

    await cdp.evalJs(`document.querySelector('[data-testid="explorer-file-menu-btn"]').click()`)
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="file-menu-open-folder"]'))`, 4000, 'file menu')
    await cdp.evalJs(`document.querySelector('[data-testid="file-menu-open-folder"]').click()`)

    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="explorer-file-demo-c"]') && document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea'))`,
      15000,
      'sample folder loaded',
    )

    await runCase('file_context_menu_has_only_rename_copy_cut_delete', async () => {
      await openFileContextMenu(cdp, 'demo-c')
      const menuInfo = await cdp.evalJs(`(() => {
        const menu = document.querySelector('[data-testid="file-context-menu"]');
        const items = [...menu.querySelectorAll('[role="menuitem"]')].map((el) => ({
          testId: el.getAttribute('data-testid'),
          text: el.textContent?.trim(),
        }));
        return {
          items,
          fullText: menu.textContent || '',
        };
      })()`)

      const expected = [
        { testId: 'context-menu-rename', text: 'Rename' },
        { testId: 'context-menu-copy', text: 'Copy' },
        { testId: 'context-menu-cut', text: 'Cut' },
        { testId: 'context-menu-delete', text: 'Delete' },
      ]
      if (JSON.stringify(menuInfo.items) !== JSON.stringify(expected)) {
        throw new Error(`Unexpected menu items: ${JSON.stringify(menuInfo.items)}`)
      }
      if (/move to folder/i.test(menuInfo.fullText)) {
        throw new Error(`Unexpected Move to folder section found: ${menuInfo.fullText}`)
      }
      await cdp.sendKey('Escape', 'Escape', 27)
      await cdp.waitFor(`!document.querySelector('[data-testid="file-context-menu"]')`, 4000, 'menu closed')
    })

    await runCase('rename_via_context_menu_syncs_explorer_and_tab', async () => {
      await openFileContextMenu(cdp, 'demo-c')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-rename"]').click()`)
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="rename-file-input"]'))`, 4000, 'rename input')
      await setRenameDraft(cdp, 'app_main')
      await cdp.sendKey('Enter', 'Enter', 13, 0, '\r')
      await cdp.waitFor(
        `document.querySelector('[data-testid="explorer-file-demo-c"]')?.textContent?.trim() === 'app_main.c'`,
        5000,
        'app_main.c in explorer',
      )
      const tabExists = await cdp.evalJs(`Boolean(document.querySelector('button[aria-label="Close app_main.c"]'))`)
      if (!tabExists) {
        throw new Error('Renamed filename app_main.c not synced to open editor tab')
      }
    })

    await runCase('copy_and_paste_via_ctrl_v_handles_name_conflicts', async () => {
      await openFileContextMenu(cdp, 'demo-c')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-copy"]').click()`)
      await cdp.waitFor(`!document.querySelector('[data-testid="file-context-menu"]')`, 4000, 'menu closed after copy')

      // First Ctrl+V inside same folder -> app_main_copy.c
      await cdp.sendKey('v', 'KeyV', 86, 2)
      await cdp.waitFor(
        `[...document.querySelectorAll('[data-testid^="explorer-file-"]')].some((el) => el.textContent?.trim() === 'app_main_copy.c')`,
        5000,
        'app_main_copy.c created',
      )

      // Second Ctrl+V inside same folder -> app_main_copy2.c
      await cdp.sendKey('v', 'KeyV', 86, 2)
      await cdp.waitFor(
        `[...document.querySelectorAll('[data-testid^="explorer-file-"]')].some((el) => el.textContent?.trim() === 'app_main_copy2.c')`,
        5000,
        'app_main_copy2.c created',
      )
    })

    await runCase('copy_and_paste_via_folder_context_menu_and_conflict', async () => {
      await openFolderContextMenu(cdp, 'explorer-folder-src__cpp')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-paste"]').click()`)
      await cdp.waitFor(
        `[...document.querySelectorAll('[data-testid^="explorer-file-"]')].some((el) => (el.getAttribute('title') || '').includes('src/cpp/app_main.c'))`,
        5000,
        'src/cpp/app_main.c created',
      )

      // Paste again into src/cpp -> src/cpp/app_main_copy.c
      await openFolderContextMenu(cdp, 'explorer-folder-src__cpp')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-paste"]').click()`)
      await cdp.waitFor(
        `[...document.querySelectorAll('[data-testid^="explorer-file-"]')].some((el) => (el.getAttribute('title') || '').includes('src/cpp/app_main_copy.c'))`,
        5000,
        'src/cpp/app_main_copy.c created',
      )
    })

    await runCase('cut_dims_file_and_paste_moves_and_clears_dim', async () => {
      await openFileContextMenu(cdp, 'demo-c')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-cut"]').click()`)
      await cdp.waitFor(
        `document.querySelector('[data-testid="explorer-file-demo-c"]')?.closest('div')?.getAttribute('data-cut') === 'true'`,
        4000,
        'cut file dimmed',
      )

      // Move app_main.c into src/java via folder context menu Paste
      await openFolderContextMenu(cdp, 'explorer-folder-src__java')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-paste"]').click()`)
      await cdp.waitFor(
        `(document.querySelector('[data-testid="explorer-file-demo-c"]')?.getAttribute('title') || '').includes('src/java/app_main.c')`,
        5000,
        'demo-c moved to src/java',
      )

      const stillDimmed = await cdp.evalJs(
        `document.querySelector('[data-testid="explorer-file-demo-c"]')?.closest('div')?.getAttribute('data-cut') === 'true'`,
      )
      if (stillDimmed) {
        throw new Error('Cut file remained dimmed after paste')
      }

      const oldLocationExists = await cdp.evalJs(
        `[...document.querySelectorAll('[data-testid^="explorer-file-"]')].some((el) => (el.getAttribute('title') || '').includes('src/c/app_main.c'))`,
      )
      if (oldLocationExists) {
        throw new Error('Original src/c/app_main.c still exists after Cut & Paste')
      }
    })

    await runCase('delete_prompts_confirmation_removes_file_and_closes_open_tab', async () => {
      // Cancel first
      await openFileContextMenu(cdp, 'demo-c')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-delete"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="confirm-dialog-confirm-btn"]'))`,
        4000,
        'delete confirmation dialog',
      )
      await cdp.evalJs(`document.querySelector('[data-testid="confirm-dialog-cancel-btn"]').click()`)
      await cdp.waitFor(
        `!document.querySelector('[data-testid="confirm-dialog-confirm-btn"]')`,
        4000,
        'delete dialog cancelled',
      )
      const stillPresent = await cdp.evalJs(`Boolean(document.querySelector('[data-testid="explorer-file-demo-c"]'))`)
      if (!stillPresent) {
        throw new Error('File was deleted despite cancelling confirmation')
      }

      // Confirm delete
      await openFileContextMenu(cdp, 'demo-c')
      await cdp.evalJs(`document.querySelector('[data-testid="context-menu-delete"]').click()`)
      await cdp.waitFor(
        `Boolean(document.querySelector('[data-testid="confirm-dialog-confirm-btn"]'))`,
        4000,
        'delete confirmation dialog reopened',
      )
      await cdp.evalJs(`document.querySelector('[data-testid="confirm-dialog-confirm-btn"]').click()`)
      await cdp.waitFor(
        `!document.querySelector('[data-testid="explorer-file-demo-c"]')`,
        5000,
        'demo-c removed from explorer',
      )
      const tabStillOpen = await cdp.evalJs(`Boolean(document.querySelector('button[aria-label="Close app_main.c"]'))`)
      if (tabStillOpen) {
        throw new Error('Deleted file tab remained open')
      }
    })

    await runCase('ctrl_v_inside_monaco_editor_still_pastes_text_normally', async () => {
      await cdp.evalJs(`document.querySelector('[data-testid="explorer-file-demo-cpp"]').click()`)
      await delay(100)
      const before = await cdp.evalJs(`document.querySelectorAll('[data-testid^="explorer-file-"]').length`)
      await cdp.evalJs(`document.querySelector('.monaco-editor [role="textbox"], .monaco-editor textarea').focus()`)
      await cdp.sendKey('v', 'KeyV', 86, 2)
      await delay(120)
      const after = await cdp.evalJs(`document.querySelectorAll('[data-testid^="explorer-file-"]').length`)
      if (after !== before) {
        throw new Error(`Expected Ctrl+V in Monaco not to paste explorer files (${before} -> ${after})`)
      }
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
  console.log(`\nFile Context Menu E2E Summary: ${passed} passed, ${failed} failed out of ${results.length} tests.`)
  process.exit(failed === 0 ? 0 : 1)
}

runTests().catch((err) => {
  console.error('Fatal File Context Menu E2E error:', err)
  process.exit(1)
})
