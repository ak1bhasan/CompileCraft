import type {
  LoadPersistedWorkspaceResult,
  OpenFileResult,
  OpenFolderOrWorkspaceResult,
  ReadWorkspaceFileResult,
  SaveExternalFilePayload,
  SaveFileAsPayload,
  SaveFileAsResult,
  SaveFileResult,
  SaveWorkspacePayload,
  SaveWorkspaceResult,
  SelectWorkspaceDirectoryResult,
  WindowActionResult,
  WorkspacePathMutationResult,
} from '../types/ide'

export interface WorkspaceBridge {
  selectDirectory: () => Promise<SelectWorkspaceDirectoryResult>
  saveAs: (payload: SaveWorkspacePayload) => Promise<SaveWorkspaceResult>
  saveFile: (payload: {
    path: string
    content: string
    activeFilePath?: string | null
    openFilePaths?: string[]
  }) => Promise<SaveFileResult>
  readFile: (payload: { path: string }) => Promise<ReadWorkspaceFileResult>
  createFolder: (payload: {
    folderPath: string
  }) => Promise<WorkspacePathMutationResult>
  renameFile: (payload: {
    oldPath: string
    newPath: string
    fileId: string
    activeFilePath?: string | null
    openFilePaths?: string[]
  }) => Promise<WorkspacePathMutationResult>
  moveFile: (payload: {
    oldPath: string
    newPath: string
    fileId: string
    activeFilePath?: string | null
    openFilePaths?: string[]
  }) => Promise<WorkspacePathMutationResult>
  deleteFile: (payload: {
    path: string
    activeFilePath?: string | null
    openFilePaths?: string[]
  }) => Promise<WorkspacePathMutationResult>
  persistUiState: (payload: {
    activeFilePath?: string | null
    openFilePaths?: string[]
    fileIdsByPath?: Record<string, string>
  }) => Promise<{ ok: boolean }>
  loadPersisted: () => Promise<LoadPersistedWorkspaceResult>
  openFile: () => Promise<OpenFileResult>
  saveExternalFile: (payload: SaveExternalFilePayload) => Promise<SaveFileResult>
  readExternalFile: (payload: { filePath: string }) => Promise<ReadWorkspaceFileResult>
  saveFileAs: (payload: SaveFileAsPayload) => Promise<SaveFileAsResult>
  openFolder: () => Promise<OpenFolderOrWorkspaceResult>
  openWorkspaceFile: () => Promise<OpenFolderOrWorkspaceResult>
  closeFolder: () => Promise<{ ok: boolean; error?: string }>
}

export interface WindowControlsBridge {
  newWindow: () => Promise<WindowActionResult>
  closeWindow: () => Promise<WindowActionResult>
  exitApp: () => Promise<WindowActionResult>
}

interface CompileCraftWithWorkspace {
  workspace?: WorkspaceBridge
  windowControls?: WindowControlsBridge
}

function getWorkspaceBridge(): WorkspaceBridge | null {
  if (typeof window === 'undefined') {
    return null
  }
  const bridge = (window.compilecraft as CompileCraftWithWorkspace | undefined)?.workspace
  return bridge ?? null
}

export function isWorkspaceDiskSupported(): boolean {
  return getWorkspaceBridge() !== null
}

export async function selectWorkspaceDirectory(): Promise<SelectWorkspaceDirectoryResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return {
      canceled: true,
      error: 'Electron desktop host is required to save workspaces to disk.',
    }
  }
  return bridge.selectDirectory()
}

export async function saveWorkspaceAs(
  payload: SaveWorkspacePayload,
): Promise<SaveWorkspaceResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return {
      ok: false,
      error: 'Electron desktop host is required to save workspaces to disk.',
    }
  }
  return bridge.saveAs(payload)
}

export async function saveWorkspaceFile(payload: {
  path: string
  content: string
  activeFilePath?: string | null
  openFilePaths?: string[]
}): Promise<SaveFileResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return {
      ok: false,
      error: 'Electron desktop host is required to save files to disk.',
    }
  }
  return bridge.saveFile(payload)
}

export async function readWorkspaceFile(relPath: string): Promise<ReadWorkspaceFileResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: false, error: 'Electron desktop host is not active.' }
  }
  return bridge.readFile({ path: relPath })
}

export async function createWorkspaceFolderOnDisk(
  folderPath: string,
): Promise<WorkspacePathMutationResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: true }
  }
  return bridge.createFolder({ folderPath })
}

export async function renameWorkspaceFileOnDisk(payload: {
  oldPath: string
  newPath: string
  fileId: string
  activeFilePath?: string | null
  openFilePaths?: string[]
}): Promise<WorkspacePathMutationResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: true }
  }
  return bridge.renameFile(payload)
}

export async function moveWorkspaceFileOnDisk(payload: {
  oldPath: string
  newPath: string
  fileId: string
  activeFilePath?: string | null
  openFilePaths?: string[]
}): Promise<WorkspacePathMutationResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: true }
  }
  return bridge.moveFile(payload)
}

export async function deleteWorkspaceFileOnDisk(payload: {
  path: string
  activeFilePath?: string | null
  openFilePaths?: string[]
}): Promise<WorkspacePathMutationResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: true }
  }
  return bridge.deleteFile(payload)
}

export async function persistWorkspaceUiState(payload: {
  activeFilePath?: string | null
  openFilePaths?: string[]
  fileIdsByPath?: Record<string, string>
}): Promise<void> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return
  }
  await bridge.persistUiState(payload)
}

export async function loadPersistedWorkspace(): Promise<LoadPersistedWorkspaceResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { found: false }
  }
  return bridge.loadPersisted()
}

function getWindowControlsBridge(): WindowControlsBridge | null {
  if (typeof window === 'undefined') {
    return null
  }
  const bridge = (window.compilecraft as CompileCraftWithWorkspace | undefined)?.windowControls
  return bridge ?? null
}

function inferLangFromName(filename: string): 'c' | 'cpp' | 'java' | null {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.c')) return 'c'
  if (lower.endsWith('.cpp')) return 'cpp'
  if (lower.endsWith('.java')) return 'java'
  return null
}

function pickFileInBrowser(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    let settled = false
    const finish = (file: File | null) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(file)
    }
    input.addEventListener('change', () => {
      finish(input.files?.[0] ?? null)
    })
    input.addEventListener('cancel', () => {
      finish(null)
    })
    document.body.appendChild(input)
    input.click()
  })
}

function pickDirectoryInBrowser(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input') as HTMLInputElement & {
      webkitdirectory?: boolean
    }
    input.type = 'file'
    input.webkitdirectory = true
    input.multiple = true
    input.style.display = 'none'
    let settled = false
    const finish = (files: File[]) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => {
      finish(input.files ? Array.from(input.files) : [])
    })
    input.addEventListener('cancel', () => {
      finish([])
    })
    document.body.appendChild(input)
    input.click()
  })
}

export async function openFileFromDisk(): Promise<OpenFileResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    if (typeof document === 'undefined') {
      return { canceled: true, error: 'Cannot open file outside a browser or desktop host.' }
    }
    const picked = await pickFileInBrowser('.c,.cpp,.java')
    if (!picked) {
      return { canceled: true }
    }
    const language = inferLangFromName(picked.name)
    if (!language) {
      return {
        canceled: false,
        ok: false,
        error: 'Unsupported file type. Only .c, .cpp, and .java files are supported.',
      }
    }
    const content = await picked.text()
    return {
      canceled: false,
      ok: true,
      filePath: picked.name,
      relativePath: null,
      name: picked.name,
      language,
      content,
    }
  }
  return bridge.openFile()
}

export async function saveExternalFileOnDisk(
  payload: SaveExternalFilePayload,
): Promise<SaveFileResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return {
      ok: false,
      error: 'Electron desktop host is required to overwrite external files directly.',
    }
  }
  return bridge.saveExternalFile(payload)
}

export async function readExternalFileOnDisk(
  filePath: string,
): Promise<ReadWorkspaceFileResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: false, error: 'Electron desktop host is not active.' }
  }
  return bridge.readExternalFile({ filePath })
}

export async function saveFileAsOnDisk(
  payload: SaveFileAsPayload,
): Promise<SaveFileAsResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    if (typeof document === 'undefined') {
      return { canceled: true, error: 'Cannot save file outside a browser or desktop host.' }
    }
    const blob = new Blob([payload.content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = payload.defaultFileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return {
      canceled: false,
      ok: true,
      filePath: payload.defaultFileName,
      relativePath: null,
      name: payload.defaultFileName,
      language: payload.language,
    }
  }
  return bridge.saveFileAs(payload)
}

export async function openFolderFromDisk(): Promise<OpenFolderOrWorkspaceResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    if (typeof document === 'undefined') {
      return { canceled: true, found: false, error: 'Cannot open folder here.' }
    }
    const picked = await pickDirectoryInBrowser()
    if (picked.length === 0) {
      return { canceled: true, found: false }
    }
    const files: Array<{
      id: string
      name: string
      path: string
      language: 'c' | 'cpp' | 'java'
      content: string
    }> = []
    let rootName = 'Workspace'
    for (const file of picked) {
      const lang = inferLangFromName(file.name)
      if (!lang) continue
      const relRaw = file.webkitRelativePath || file.name
      const parts = relRaw.split('/').filter(Boolean)
      if (parts.length > 1) {
        rootName = parts[0]
      }
      const relPath = parts.length > 1 ? parts.slice(1).join('/') : file.name
      const content = await file.text()
      files.push({
        id: `browser_${relPath.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        name: file.name,
        path: relPath,
        language: lang,
        content,
      })
    }
    return {
      canceled: false,
      ok: true,
      found: true,
      workspaceRoot: rootName,
      workspaceName: rootName,
      folders: [],
      files,
      activeFilePath: files[0]?.path ?? null,
      openFilePaths: files[0] ? [files[0].path] : [],
    }
  }
  return bridge.openFolder()
}

export async function openWorkspaceFromFileOnDisk(): Promise<OpenFolderOrWorkspaceResult> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return {
      canceled: true,
      found: false,
      error: 'Electron desktop host is required to open workspace files.',
    }
  }
  return bridge.openWorkspaceFile()
}

export async function closeFolderOnDisk(): Promise<{ ok: boolean; error?: string }> {
  const bridge = getWorkspaceBridge()
  if (!bridge) {
    return { ok: true }
  }
  return bridge.closeFolder()
}

export async function openNewWindow(): Promise<WindowActionResult> {
  const bridge = getWindowControlsBridge()
  if (!bridge) {
    if (typeof window !== 'undefined') {
      window.open(window.location.href, '_blank')
      return { ok: true }
    }
    return { ok: false, error: 'Electron desktop host is required to open a new window.' }
  }
  return bridge.newWindow()
}

export async function closeCurrentWindow(): Promise<WindowActionResult> {
  const bridge = getWindowControlsBridge()
  if (!bridge) {
    if (typeof window !== 'undefined') {
      window.close()
      return { ok: true }
    }
    return { ok: false, error: 'Electron desktop host is required to close the window.' }
  }
  return bridge.closeWindow()
}

export async function exitApplication(): Promise<WindowActionResult> {
  const bridge = getWindowControlsBridge()
  if (!bridge) {
    if (typeof window !== 'undefined') {
      window.close()
      return { ok: true }
    }
    return { ok: false, error: 'Electron desktop host is required to exit the application.' }
  }
  return bridge.exitApp()
}
