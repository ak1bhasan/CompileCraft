import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../components/common/ConfirmDialog'
import Sidebar from '../components/layout/Sidebar'
import StatusBar from '../components/layout/StatusBar'
import TopBar from '../components/layout/TopBar'
import Workspace from '../components/layout/Workspace'
import SaveWorkspaceDialog from '../components/workspace/SaveWorkspaceDialog'
import { EXAMPLE_FILES } from '../data/examples'
import type {
  EditorJumpTarget,
  EditorPaneHandle,
} from '../features/editor/EditorPane'
import {
  BOTTOM_HEIGHT_BOUNDS,
  RESULTS_WIDTH_BOUNDS,
  SIDEBAR_WIDTH_BOUNDS,
  clampPanelSize,
  loadPanelLayout,
  savePanelLayout,
  type PanelLayoutState,
} from '../features/layout/panelLayout'
import {
  normalizeRelativePath,
  resolveUniqueCopyName,
} from '../features/files/fileRenameValidation'
import {
  isDocumentDirty,
  useWorkspace,
} from '../features/editor/useWorkspace'
import { useIdeKeyboardShortcuts } from '../features/editor/useIdeKeyboardShortcuts'
import {
  sendExecutionEof,
  sendExecutionInput,
  startInteractiveRun,
  stopExecution,
  subscribeExecutionEvents,
} from '../services/compilerService'
import {
  closeCurrentWindow,
  closeFolderOnDisk,
  createWorkspaceFolderOnDisk,
  deleteWorkspaceFileOnDisk,
  exitApplication,
  loadPersistedWorkspace,
  moveWorkspaceFileOnDisk,
  openFileFromDisk,
  openFolderFromDisk,
  openNewWindow,
  openWorkspaceFromFileOnDisk,
  persistWorkspaceUiState,
  readExternalFileOnDisk,
  readWorkspaceFile,
  renameWorkspaceFileOnDisk,
  saveExternalFileOnDisk,
  saveFileAsOnDisk,
  saveWorkspaceAs,
  saveWorkspaceFile,
  selectWorkspaceDirectory,
} from '../services/workspaceService'
import {
  DEFAULT_EDITOR_SETTINGS,
  type BottomTabId,
  type CompileResult,
  type ConsoleEntry,
  type CursorPosition,
  type EditorSettings,
  type LanguageId,
  type ResultsTabId,
  type WorkspaceProblem,
} from '../types/ide'

type PendingAction =
  | { type: 'close'; fileId: string }
  | { type: 'revert'; fileId: string }
  | { type: 'delete'; fileId: string; fileName: string }
  | { type: 'close-window'; dirtyNames: string[] }
  | { type: 'exit-app'; dirtyNames: string[] }
  | null

type SaveDialogState = {
  open: boolean
  parentDir: string
  initialProjectName: string
  needsOverwriteConfirmation: boolean
  existingEntriesCount: number
  isSaving: boolean
  errorMessage: string
}

type WorkspaceToast = {
  id: number
  kind: 'success' | 'error'
  message: string
} | null

export default function App() {
  const workspace = useWorkspace()
  const editorRef = useRef<EditorPaneHandle>(null)

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [bottomCollapsed, setBottomCollapsed] = useState(false)
  const [resultsDrawerOpen, setResultsDrawerOpen] = useState(false)
  const [resultsTab, setResultsTab] = useState<ResultsTabId>('tokens')
  const [bottomTab, setBottomTab] = useState<BottomTabId>('output')
  const [cursor, setCursor] = useState<CursorPosition>({ line: 1, column: 1 })
  const [selectedLanguage, setSelectedLanguage] = useState<LanguageId>('c')
  const [pendingAction, setPendingAction] = useState<PendingAction>(null)
  const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => {
    try {
      const saved = localStorage.getItem('compilecraft_editor_settings')
      if (saved) {
        const parsed = JSON.parse(saved)
        return {
          ...DEFAULT_EDITOR_SETTINGS,
          ...parsed,
          theme: parsed.theme === 'light' ? 'light' : 'dark',
        }
      }
    } catch {
      // Ignore localStorage read errors
    }
    return DEFAULT_EDITOR_SETTINGS
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', editorSettings.theme)
  }, [editorSettings.theme])

  const handleEditorSettingsChange = useCallback((next: EditorSettings) => {
    setEditorSettings(next)
    try {
      localStorage.setItem('compilecraft_editor_settings', JSON.stringify(next))
    } catch {
      // Ignore storage write errors
    }
  }, [])
  const [compileResultsByFile, setCompileResultsByFile] = useState<
    Record<string, CompileResult | null>
  >({})
  const [consoleEntriesByFile, setConsoleEntriesByFile] = useState<
    Record<string, ConsoleEntry[]>
  >({})
  const [stdinClosedByFile, setStdinClosedByFile] = useState<
    Record<string, boolean>
  >({})
  const [compilingFileId, setCompilingFileId] = useState<string | null>(null)
  const [runningFileId, setRunningFileId] = useState<string | null>(null)
  const [panelLayout, setPanelLayout] = useState<PanelLayoutState>(loadPanelLayout)
  const [jumpTarget, setJumpTarget] = useState<EditorJumpTarget | null>(null)
  const [saveDialog, setSaveDialog] = useState<SaveDialogState>({
    open: false,
    parentDir: '',
    initialProjectName: 'CompileCraft-Workspace',
    needsOverwriteConfirmation: false,
    existingEntriesCount: 0,
    isSaving: false,
    errorMessage: '',
  })
  const [toast, setToast] = useState<WorkspaceToast>(null)
  const [newFileTrigger, setNewFileTrigger] = useState<{
    parentPath: string
    defaultExtension: '.c' | '.cpp' | '.java'
    seq: number
  } | null>(null)
  const compileSeqRef = useRef(0)
  const newFileTriggerSeqRef = useRef(0)
  const entrySeqRef = useRef(0)
  const jumpNonceRef = useRef(0)
  const toastSeqRef = useRef(0)
  const runInFlightRef = useRef(false)
  const activeRunIdRef = useRef<string | undefined>(undefined)
  const runToDocRef = useRef<Map<string, string>>(new Map())

  const showToast = useCallback((kind: 'success' | 'error', message: string) => {
    const id = ++toastSeqRef.current
    setToast({ id, kind, message })
  }, [])

  useEffect(() => {
    if (!toast) {
      return
    }
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current))
    }, 6500)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const windowMode =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('windowMode')
        : null
    if (windowMode === 'new') {
      return
    }
    let cancelled = false
    void loadPersistedWorkspace().then((result) => {
      if (cancelled) {
        return
      }
      if (result.found) {
        workspace.loadDiskWorkspace(result)
      } else if (result.error) {
        showToast('error', result.error)
      }
    })
    return () => {
      cancelled = true
    }
    // Load persisted disk workspace once on startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const updatePanelLayout = useCallback((patch: Partial<PanelLayoutState>) => {
    setPanelLayout((previous) => {
      const next: PanelLayoutState = {
        sidebarWidth: clampPanelSize(
          patch.sidebarWidth ?? previous.sidebarWidth,
          SIDEBAR_WIDTH_BOUNDS,
        ),
        resultsWidth: clampPanelSize(
          patch.resultsWidth ?? previous.resultsWidth,
          RESULTS_WIDTH_BOUNDS,
        ),
        bottomHeight: clampPanelSize(
          patch.bottomHeight ?? previous.bottomHeight,
          BOTTOM_HEIGHT_BOUNDS,
        ),
      }
      savePanelLayout(next)
      return next
    })
  }, [])

  // Auto-collapse sidebar on narrow viewports; close results drawer on desktop.
  useEffect(() => {
    const mobileQuery = window.matchMedia('(max-width: 640px)')
    const desktopQuery = window.matchMedia('(min-width: 901px)')

    const onMobileChange = () => {
      if (mobileQuery.matches) {
        setSidebarCollapsed(true)
      }
    }
    const onDesktopChange = () => {
      if (desktopQuery.matches) {
        setResultsDrawerOpen(false)
      }
    }

    onMobileChange()
    onDesktopChange()
    mobileQuery.addEventListener('change', onMobileChange)
    desktopQuery.addEventListener('change', onDesktopChange)
    return () => {
      mobileQuery.removeEventListener('change', onMobileChange)
      desktopQuery.removeEventListener('change', onDesktopChange)
    }
  }, [])

  const activeDocument = workspace.activeDocument
  const language: LanguageId = selectedLanguage
  const activeDirty = activeDocument ? isDocumentDirty(activeDocument) : false
  const activeCompileResult = activeDocument
    ? (compileResultsByFile[activeDocument.id] ?? null)
    : null
  const activeConsoleEntries = activeDocument
    ? (consoleEntriesByFile[activeDocument.id] ?? [])
    : []
  const activeStdinClosed = activeDocument
    ? Boolean(stdinClosedByFile[activeDocument.id])
    : false
  const isCompilingActive =
    activeDocument !== null && compilingFileId === activeDocument.id
  const isRunningActive =
    activeDocument !== null && runningFileId === activeDocument.id
  const isBusyActive = isCompilingActive || isRunningActive

  useEffect(() => {
    return subscribeExecutionEvents((event) => {
      const docId = runToDocRef.current.get(event.runId)
      if (!docId || event.runId !== activeRunIdRef.current) {
        return
      }

      if (event.type === 'stdout' || event.type === 'stderr') {
        const entryId = `entry-${++entrySeqRef.current}`
        const kind = event.type
        setConsoleEntriesByFile((previous) => ({
          ...previous,
          [docId]: [...(previous[docId] ?? []), { id: entryId, kind, text: event.data }],
        }))
        setCompileResultsByFile((previous) => {
          const current = previous[docId]
          if (!current) {
            return previous
          }
          return {
            ...previous,
            [docId]: {
              ...current,
              programOutput:
                kind === 'stdout'
                  ? current.programOutput + event.data
                  : current.programOutput,
              executionStderr:
                kind === 'stderr'
                  ? current.executionStderr + event.data
                  : current.executionStderr,
            },
          }
        })
        return
      }

      runToDocRef.current.delete(event.runId)
      activeRunIdRef.current = undefined
      setRunningFileId(null)
      setCompileResultsByFile((previous) => {
        const current = previous[docId]
        if (!current) {
          return previous
        }
        const mergedDiagnostics = [...current.diagnostics, ...event.diagnostics]
        const fullStderr = [current.rawStderr, current.executionStderr]
          .filter(Boolean)
          .join('\n')
          .trim()
        return {
          ...previous,
          [docId]: {
            ...current,
            executionStatus: event.executionStatus,
            executionOk: event.executionStatus === 'succeeded',
            executionExitCode: event.exitCode,
            executionDurationMs: event.durationMs,
            diagnostics: mergedDiagnostics,
            rawStderr: fullStderr,
            errorSummary: event.errorSummary,
          },
        }
      })
    })
  }, [])

  const dirtyFileIds = useMemo(
    () =>
      Object.values(workspace.documents)
        .filter(isDocumentDirty)
        .map((document) => document.id),
    [workspace.documents],
  )

  const explorerFiles = useMemo(
    () => Object.values(workspace.documents),
    [workspace.documents],
  )

  useEffect(() => {
    if (!workspace.diskRoot) {
      return
    }
    const activePath = activeDocument?.path ?? null
    const openPaths = workspace.openTabs.map((doc) => doc.path)
    void persistWorkspaceUiState({
      activeFilePath: activePath,
      openFilePaths: openPaths,
    })
  }, [workspace.diskRoot, activeDocument?.path, workspace.openTabs])

  const workspaceProblems = useMemo<WorkspaceProblem[]>(() => {
    const orderedIds = Object.keys(compileResultsByFile)
    if (activeDocument && compileResultsByFile[activeDocument.id]) {
      const idx = orderedIds.indexOf(activeDocument.id)
      if (idx > 0) {
        orderedIds.splice(idx, 1)
        orderedIds.unshift(activeDocument.id)
      }
    }

    const items: WorkspaceProblem[] = []
    for (const fileId of orderedIds) {
      const result = compileResultsByFile[fileId]
      if (!result || result.diagnostics.length === 0) {
        continue
      }
      const doc = workspace.documents[fileId] ?? EXAMPLE_FILES.find((f) => f.id === fileId)
      const fileName = doc?.name ?? fileId
      for (const diagnostic of result.diagnostics) {
        items.push({ fileId, fileName, diagnostic })
      }
    }
    return items
  }, [activeDocument, compileResultsByFile, workspace.documents])

  const captureActiveViewState = useCallback(() => {
    const currentId = workspace.activeTabId
    if (!currentId) {
      return
    }
    workspace.saveViewState(currentId, editorRef.current?.captureViewState() ?? null)
  }, [workspace])

  const handleOpenFile = (fileId: string) => {
    if (fileId === workspace.activeTabId) {
      return
    }
    captureActiveViewState()
    workspace.openFile(fileId)
  }

  const handleActivateTab = (fileId: string) => {
    if (fileId === workspace.activeTabId) {
      return
    }
    captureActiveViewState()
    workspace.activateTab(fileId)
  }

  const requestCloseTab = (fileId: string) => {
    if (workspace.isDirty(fileId)) {
      setPendingAction({ type: 'close', fileId })
      return
    }
    if (fileId === workspace.activeTabId) {
      captureActiveViewState()
    }
    workspace.closeTab(fileId)
  }

  const handleStartSaveWorkspaceAs = useCallback(async () => {
    const selection = await selectWorkspaceDirectory()
    if (selection.canceled) {
      if (selection.error) {
        showToast('error', selection.error)
      }
      return
    }
    const parentDir = selection.parentDir ?? ''
    if (!parentDir) {
      return
    }
    const suggestedName = workspace.diskRoot
      ? workspace.workspaceName
      : selection.defaultProjectName || 'CompileCraft-Workspace'
    setSaveDialog({
      open: true,
      parentDir,
      initialProjectName: suggestedName,
      needsOverwriteConfirmation: false,
      existingEntriesCount: 0,
      isSaving: false,
      errorMessage: '',
    })
  }, [showToast, workspace.diskRoot, workspace.workspaceName])

  const handleConfirmSaveWorkspaceAs = useCallback(
    async (projectName: string, overwrite: boolean) => {
      const liveContentsById: Record<string, string> = {}
      const activeId = workspace.activeTabId
      if (activeId) {
        const liveVal = editorRef.current?.getValue()
        if (typeof liveVal === 'string') {
          liveContentsById[activeId] = liveVal
        }
      }

      const files = Object.values(workspace.documents).map((doc) => ({
        id: doc.id,
        name: doc.name,
        path: doc.path,
        language: doc.language,
        content: liveContentsById[doc.id] ?? doc.content,
      }))

      setSaveDialog((prev) => ({ ...prev, isSaving: true, errorMessage: '' }))

      const result = await saveWorkspaceAs({
        parentDir: saveDialog.parentDir,
        projectName,
        folders: workspace.folders,
        files,
        activeFilePath: activeDocument?.path ?? null,
        openFilePaths: workspace.openTabs.map((doc) => doc.path),
        overwrite,
        settings: {
          selectedLanguage,
          editorSettings,
        },
      })

      if (result.needsConfirmation) {
        setSaveDialog((prev) => ({
          ...prev,
          isSaving: false,
          needsOverwriteConfirmation: true,
          existingEntriesCount: result.existingEntriesCount ?? 0,
          errorMessage: '',
        }))
        return
      }

      if (!result.ok || !result.workspaceRoot) {
        setSaveDialog((prev) => ({
          ...prev,
          isSaving: false,
          errorMessage: result.error || 'Failed to save workspace.',
        }))
        return
      }

      workspace.markWorkspaceSavedOnDisk({
        workspaceRoot: result.workspaceRoot,
        workspaceName: result.projectName || projectName,
        savedContentsById: liveContentsById,
      })
      setSaveDialog((prev) => ({
        ...prev,
        open: false,
        isSaving: false,
        needsOverwriteConfirmation: false,
        errorMessage: '',
      }))
      showToast('success', `Saved workspace to ${result.workspaceRoot}`)
    },
    [activeDocument?.path, editorSettings, saveDialog.parentDir, selectedLanguage, showToast, workspace],
  )

  const handleSaveFileAs = useCallback(async () => {
    if (!activeDocument) {
      return
    }
    captureActiveViewState()
    const editorVal = editorRef.current?.getValue()
    const liveContent =
      typeof editorVal === 'string' ? editorVal : activeDocument.content
    const res = await saveFileAsOnDisk({
      defaultFileName: activeDocument.name,
      defaultPath: activeDocument.externalPath,
      relativePath: activeDocument.externalPath ? undefined : activeDocument.path,
      language: activeDocument.language,
      content: liveContent,
    })
    if (res.canceled) {
      return
    }
    if (!res.ok || !res.filePath || !res.name || !res.language) {
      showToast('error', res.error || `Failed to save ${activeDocument.name}.`)
      return
    }
    const nextPath = res.relativePath || res.name
    const nextExternalPath = res.relativePath ? undefined : res.filePath
    const isAlreadyDiskBacked = Boolean(workspace.diskRoot || activeDocument.externalPath)
    const isSameLocation =
      (activeDocument.externalPath &&
        nextExternalPath &&
        activeDocument.externalPath.toLowerCase() === nextExternalPath.toLowerCase()) ||
      (!activeDocument.externalPath &&
        workspace.diskRoot &&
        res.relativePath &&
        activeDocument.path.toLowerCase() === res.relativePath.toLowerCase())

    if (isAlreadyDiskBacked && !isSameLocation) {
      workspace.openExternalDocument({
        name: res.name,
        path: nextPath,
        language: res.language,
        content: liveContent,
        externalPath: nextExternalPath,
      })
    } else {
      workspace.updateDocumentAfterSaveAs(activeDocument.id, {
        name: res.name,
        path: nextPath,
        language: res.language,
        content: liveContent,
        externalPath: nextExternalPath,
      })
    }
    showToast('success', `Saved as ${res.filePath}`)
  }, [activeDocument, captureActiveViewState, showToast, workspace])

  const handleSave = useCallback(async () => {
    if (!activeDocument) {
      return
    }
    captureActiveViewState()

    const editorVal = editorRef.current?.getValue()
    const liveContent =
      typeof editorVal === 'string' ? editorVal : activeDocument.content
    if (liveContent !== activeDocument.content) {
      workspace.updateContent(activeDocument.id, liveContent)
    }

    if (activeDocument.isUntitled) {
      await handleSaveFileAs()
      return
    }

    if (activeDocument.externalPath) {
      const extResult = await saveExternalFileOnDisk({
        filePath: activeDocument.externalPath,
        content: liveContent,
      })
      if (!extResult.ok) {
        showToast('error', extResult.error || `Failed to save ${activeDocument.name}.`)
        return
      }
      workspace.saveDocument(activeDocument.id, liveContent)
      showToast('success', `Saved ${activeDocument.name} to ${extResult.filePath}`)
      return
    }

    if (!workspace.diskRoot) {
      await handleSaveFileAs()
      return
    }

    const result = await saveWorkspaceFile({
      path: activeDocument.path,
      content: liveContent,
      activeFilePath: activeDocument.path,
      openFilePaths: workspace.openTabs.map((doc) => doc.path),
    })

    if (!result.ok) {
      showToast('error', result.error || `Failed to save ${activeDocument.name}.`)
      return
    }

    workspace.saveDocument(activeDocument.id, liveContent)
    showToast('success', `Saved ${activeDocument.name} to ${result.filePath}`)
  }, [
    activeDocument,
    captureActiveViewState,
    handleSaveFileAs,
    showToast,
    workspace,
  ])

  const handleNewFile = useCallback(() => {
    setSidebarCollapsed(false)
    const parentFolder =
      activeDocument && !activeDocument.externalPath && activeDocument.path.includes('/')
        ? activeDocument.path.slice(0, activeDocument.path.lastIndexOf('/'))
        : ''
    const defaultExtension: '.c' | '.cpp' | '.java' =
      selectedLanguage === 'cpp' ? '.cpp' : selectedLanguage === 'java' ? '.java' : '.c'
    const seq = ++newFileTriggerSeqRef.current
    setNewFileTrigger({ parentPath: parentFolder, defaultExtension, seq })
  }, [activeDocument, selectedLanguage])

  const handleCreateFile = useCallback(
    async (parentPath: string, fileName: string, fileLanguage: LanguageId) => {
      captureActiveViewState()
      const filePath = parentPath ? `${parentPath}/${fileName}` : fileName
      workspace.createNamedFile({
        name: fileName,
        path: filePath,
        language: fileLanguage,
      })
      return true
    },
    [captureActiveViewState, workspace],
  )

  const handleWelcomeNewFile = useCallback(() => {
    captureActiveViewState()
    const ext =
      selectedLanguage === 'cpp'
        ? '.cpp'
        : selectedLanguage === 'java'
          ? '.java'
          : '.c'
    const basePrefix = selectedLanguage === 'java' ? 'Untitled' : 'untitled'
    const existingNames = new Set(
      Object.values(workspace.documents).map((doc) => doc.name.toLowerCase()),
    )
    let index = 1
    let candidateName = `${basePrefix}${ext}`
    while (existingNames.has(candidateName.toLowerCase())) {
      index += 1
      candidateName = `${basePrefix}${index}${ext}`
    }
    workspace.createNamedFile({
      name: candidateName,
      path: candidateName,
      language: selectedLanguage,
    })
  }, [captureActiveViewState, selectedLanguage, workspace])

  const handleNewWindow = useCallback(() => {
    void openNewWindow().then((res) => {
      if (!res.ok && res.error) {
        showToast('error', res.error)
      }
    })
  }, [showToast])

  const handleOpenFileFromDisk = useCallback(async () => {
    const res = await openFileFromDisk()
    if (res.canceled) {
      return
    }
    if (!res.ok || !res.filePath || !res.name || !res.language || typeof res.content !== 'string') {
      showToast('error', res.error || 'Failed to open file.')
      return
    }
    captureActiveViewState()
    workspace.openExternalDocument({
      name: res.name,
      path: res.relativePath || res.name,
      language: res.language,
      content: res.content,
      externalPath: res.relativePath ? undefined : res.filePath,
    })
    showToast('success', `Opened ${res.name}`)
  }, [captureActiveViewState, showToast, workspace])

  const handleOpenFolder = useCallback(async () => {
    const res = await openFolderFromDisk()
    if (res.canceled) {
      return
    }
    if (!res.ok || !res.found || !res.workspaceRoot) {
      showToast('error', res.error || 'Failed to open folder.')
      return
    }
    void stopExecution(activeRunIdRef.current)
    activeRunIdRef.current = undefined
    setCompileResultsByFile({})
    setConsoleEntriesByFile({})
    setStdinClosedByFile({})
    setCompilingFileId(null)
    setRunningFileId(null)
    setJumpTarget(null)
    workspace.loadDiskWorkspace(res)
    showToast('success', `Opened folder ${res.workspaceName || res.workspaceRoot}`)
  }, [showToast, workspace])

  const handleOpenWorkspaceFromFile = useCallback(async () => {
    const res = await openWorkspaceFromFileOnDisk()
    if (res.canceled) {
      return
    }
    if (!res.ok || !res.found || !res.workspaceRoot) {
      showToast('error', res.error || 'Failed to open workspace file.')
      return
    }
    void stopExecution(activeRunIdRef.current)
    activeRunIdRef.current = undefined
    setCompileResultsByFile({})
    setConsoleEntriesByFile({})
    setStdinClosedByFile({})
    setCompilingFileId(null)
    setRunningFileId(null)
    setJumpTarget(null)
    workspace.loadDiskWorkspace(res)
    if (res.settings?.selectedLanguage) {
      setSelectedLanguage(res.settings.selectedLanguage)
    }
    if (res.settings?.editorSettings) {
      handleEditorSettingsChange({
        ...editorSettings,
        ...res.settings.editorSettings,
        theme:
          res.settings.editorSettings.theme === 'light'
            ? 'light'
            : res.settings.editorSettings.theme === 'dark'
              ? 'dark'
              : editorSettings.theme,
      })
    }
    showToast('success', `Opened workspace ${res.workspaceName || res.workspaceRoot}`)
  }, [editorSettings, handleEditorSettingsChange, showToast, workspace])

  const getDirtyDocumentsWithLiveContent = useCallback(() => {
    const activeId = workspace.activeTabId
    const liveVal = activeId ? editorRef.current?.getValue() : undefined
    if (
      activeId &&
      typeof liveVal === 'string' &&
      workspace.documents[activeId] &&
      liveVal !== workspace.documents[activeId].content
    ) {
      workspace.updateContent(activeId, liveVal)
    }
    return Object.values(workspace.documents)
      .map((doc) =>
        doc.id === activeId && typeof liveVal === 'string'
          ? { ...doc, content: liveVal }
          : doc,
      )
      .filter((doc) => doc.content !== doc.baseline)
  }, [workspace])

  const saveAllDirtyDocuments = useCallback(async (): Promise<boolean> => {
    const dirtyDocs = getDirtyDocumentsWithLiveContent()
    for (const doc of dirtyDocs) {
      if (doc.isUntitled || (!doc.externalPath && !workspace.diskRoot)) {
        const res = await saveFileAsOnDisk({
          defaultFileName: doc.name,
          defaultPath: doc.externalPath,
          relativePath: doc.externalPath ? undefined : doc.path,
          language: doc.language,
          content: doc.content,
        })
        if (res.canceled || !res.ok || !res.filePath || !res.name || !res.language) {
          if (!res.canceled && res.error) {
            showToast('error', res.error)
          }
          return false
        }
        workspace.updateDocumentAfterSaveAs(doc.id, {
          name: res.name,
          path: res.relativePath || res.name,
          language: res.language,
          content: doc.content,
          externalPath: res.relativePath ? undefined : res.filePath,
        })
      } else if (doc.externalPath) {
        const res = await saveExternalFileOnDisk({
          filePath: doc.externalPath,
          content: doc.content,
        })
        if (!res.ok) {
          showToast('error', res.error || `Failed to save ${doc.name}.`)
          return false
        }
        workspace.saveDocument(doc.id, doc.content)
      } else {
        const res = await saveWorkspaceFile({
          path: doc.path,
          content: doc.content,
          activeFilePath: activeDocument?.path ?? null,
          openFilePaths: workspace.openTabs.map((t) => t.path),
        })
        if (!res.ok) {
          showToast('error', res.error || `Failed to save ${doc.name}.`)
          return false
        }
        workspace.saveDocument(doc.id, doc.content)
      }
    }
    return true
  }, [activeDocument?.path, getDirtyDocumentsWithLiveContent, showToast, workspace])

  const handleCloseFolder = useCallback(async () => {
    void stopExecution(activeRunIdRef.current)
    activeRunIdRef.current = undefined
    const res = await closeFolderOnDisk()
    if (!res.ok && res.error) {
      showToast('error', res.error)
      return
    }
    setCompileResultsByFile({})
    setConsoleEntriesByFile({})
    setStdinClosedByFile({})
    setCompilingFileId(null)
    setRunningFileId(null)
    setJumpTarget(null)
    workspace.closeFolder()
    showToast('success', 'Closed folder')
  }, [showToast, workspace])

  const handleCloseWindow = useCallback(() => {
    const dirtyDocs = getDirtyDocumentsWithLiveContent()
    if (dirtyDocs.length > 0) {
      setPendingAction({
        type: 'close-window',
        dirtyNames: dirtyDocs.map((d) => d.name),
      })
      return
    }
    void closeCurrentWindow().then((res) => {
      if (!res.ok && res.error) {
        showToast('error', res.error)
      }
    })
  }, [getDirtyDocumentsWithLiveContent, showToast])

  const handleExitApp = useCallback(() => {
    const dirtyDocs = getDirtyDocumentsWithLiveContent()
    if (dirtyDocs.length > 0) {
      setPendingAction({
        type: 'exit-app',
        dirtyNames: dirtyDocs.map((d) => d.name),
      })
      return
    }
    void exitApplication().then((res) => {
      if (!res.ok && res.error) {
        showToast('error', res.error)
      }
    })
  }, [getDirtyDocumentsWithLiveContent, showToast])

  const handleCreateFolder = useCallback(
    async (parentPath: string, folderName: string) => {
      const nextFolderPath = parentPath ? `${parentPath}/${folderName}` : folderName
      if (workspace.diskRoot) {
        const res = await createWorkspaceFolderOnDisk(nextFolderPath)
        if (!res.ok) {
          showToast('error', res.error || 'Failed to create folder on disk.')
          return false
        }
      }
      workspace.createFolder(parentPath, folderName)
      return true
    },
    [showToast, workspace],
  )

  const handleRenameFile = useCallback(
    async (fileId: string, nextName: string) => {
      const doc = workspace.documents[fileId]
      if (!doc || doc.name === nextName) {
        return true
      }
      const slashIdx = doc.path.lastIndexOf('/')
      const nextPath =
        slashIdx >= 0 ? `${doc.path.slice(0, slashIdx + 1)}${nextName}` : nextName
      if (workspace.diskRoot && !doc.externalPath) {
        const res = await renameWorkspaceFileOnDisk({
          oldPath: doc.path,
          newPath: nextPath,
          fileId,
          activeFilePath:
            workspace.activeTabId === fileId ? nextPath : activeDocument?.path ?? null,
          openFilePaths: workspace.openTabs.map((item) =>
            item.id === fileId ? nextPath : item.path,
          ),
        })
        if (!res.ok) {
          showToast('error', res.error || 'Failed to rename file on disk.')
          return false
        }
      }
      workspace.renameDocument(fileId, nextName)
      return true
    },
    [activeDocument?.path, showToast, workspace],
  )

  const handleMoveFile = useCallback(
    async (fileId: string, targetFolderPath: string) => {
      const doc = workspace.documents[fileId]
      if (!doc) {
        return false
      }
      const cleanTarget = targetFolderPath.replace(/^\/+|\/+$/g, '')
      const nextPath = cleanTarget ? `${cleanTarget}/${doc.name}` : doc.name
      if (nextPath === doc.path) {
        return true
      }

      const collision = Object.values(workspace.documents).some(
        (other) => other.id !== fileId && other.path.toLowerCase() === nextPath.toLowerCase(),
      )
      if (collision) {
        showToast(
          'error',
          `A file named "${doc.name}" already exists in "${cleanTarget || '/'}".`,
        )
        return false
      }

      if (workspace.diskRoot && !doc.externalPath) {
        const res = await moveWorkspaceFileOnDisk({
          oldPath: doc.path,
          newPath: nextPath,
          fileId,
          activeFilePath:
            workspace.activeTabId === fileId ? nextPath : activeDocument?.path ?? null,
          openFilePaths: workspace.openTabs.map((item) =>
            item.id === fileId ? nextPath : item.path,
          ),
        })
        if (!res.ok) {
          showToast('error', res.error || 'Failed to move file on disk.')
          return false
        }
      }
      workspace.moveDocument(fileId, cleanTarget)
      return true
    },
    [activeDocument?.path, showToast, workspace],
  )

  const handleCopyPasteFile = useCallback(
    async (sourceFileId: string, targetFolderPath: string) => {
      const sourceDoc = workspace.documents[sourceFileId]
      if (!sourceDoc) {
        return false
      }
      const liveContent =
        sourceFileId === workspace.activeTabId
          ? (editorRef.current?.getValue() ?? sourceDoc.content)
          : sourceDoc.content
      const cleanTarget = normalizeRelativePath(targetFolderPath)
      const nextName = resolveUniqueCopyName(
        sourceDoc.name,
        cleanTarget,
        Object.values(workspace.documents),
        workspace.folders,
      )
      const nextPath = cleanTarget ? `${cleanTarget}/${nextName}` : nextName

      if (workspace.diskRoot) {
        const res = await saveWorkspaceFile({
          path: nextPath,
          content: liveContent,
          activeFilePath: activeDocument?.path ?? null,
          openFilePaths: workspace.openTabs.map((doc) => doc.path),
        })
        if (!res.ok) {
          showToast('error', res.error || `Failed to paste ${nextName}.`)
          return false
        }
      }

      const created = workspace.createCopiedFile({
        name: nextName,
        path: nextPath,
        language: sourceDoc.language,
        content: liveContent,
      })

      if (workspace.diskRoot) {
        void persistWorkspaceUiState({
          fileIdsByPath: { [nextPath]: created.id },
        })
      }
      showToast('success', `Pasted ${nextName}`)
      return true
    },
    [activeDocument?.path, showToast, workspace],
  )

  const handleRequestDeleteFile = useCallback(
    (fileId: string) => {
      const doc = workspace.documents[fileId]
      if (!doc) {
        return
      }
      setPendingAction({ type: 'delete', fileId: doc.id, fileName: doc.name })
    },
    [workspace.documents],
  )

  const requestRevert = () => {
    if (!activeDocument || !activeDirty) {
      return
    }
    setPendingAction({ type: 'revert', fileId: activeDocument.id })
  }

  const handleLanguageChange = (nextLanguage: LanguageId) => {
    setSelectedLanguage(nextLanguage)
  }

  const handleEditorChange = (value: string) => {
    if (!activeDocument || value === activeDocument.content) {
      return
    }
    editorRef.current?.clearHighlight()
    workspace.updateContent(activeDocument.id, value)
  }

  const cycleTab = (direction: 1 | -1) => {
    const ids = workspace.openTabIds
    if (ids.length < 2 || !workspace.activeTabId) {
      return
    }
    const index = ids.indexOf(workspace.activeTabId)
    if (index < 0) {
      return
    }
    const nextIndex = (index + direction + ids.length) % ids.length
    handleActivateTab(ids[nextIndex])
  }

  const handleRun = useCallback(async () => {
    if (
      !activeDocument ||
      runInFlightRef.current ||
      compilingFileId !== null ||
      runningFileId !== null
    ) {
      return
    }

    runInFlightRef.current = true
    const docId = activeDocument.id
    const liveEditorValue = editorRef.current?.getValue()
    const liveSource =
      typeof liveEditorValue === 'string' ? liveEditorValue : activeDocument.content
    if (liveSource !== activeDocument.content) {
      workspace.updateContent(docId, liveSource)
    }

    editorRef.current?.clearHighlight()
    const seq = ++compileSeqRef.current
    const runId = `run-${seq}`
    activeRunIdRef.current = runId
    setCompilingFileId(docId)
    // Clear previous console output and compile results only when starting a new execution.
    setCompileResultsByFile((previous) => ({ ...previous, [docId]: null }))
    setConsoleEntriesByFile((previous) => ({ ...previous, [docId]: [] }))
    setStdinClosedByFile((previous) => ({ ...previous, [docId]: false }))
    setBottomTab('output')
    setBottomCollapsed(false)

    try {
      const response = await startInteractiveRun({
        language: selectedLanguage,
        source: liveSource,
        fileName: activeDocument.name,
        runId,
      })

      if (seq !== compileSeqRef.current) {
        if (response.started) {
          void stopExecution(runId)
        }
        return
      }

      const result = response.compileResult
      setCompileResultsByFile((previous) => ({ ...previous, [docId]: result }))
      if (response.started && result.ok) {
        runToDocRef.current.set(runId, docId)
        setRunningFileId(docId)
        setResultsTab('tac')
        setBottomTab('output')
        setBottomCollapsed(false)
      } else if (result.ok) {
        activeRunIdRef.current = undefined
        setResultsTab('tac')
        setBottomTab('output')
        setBottomCollapsed(false)
      } else {
        activeRunIdRef.current = undefined
        setResultsTab('errors')
        setBottomTab('problems')
      }
    } finally {
      runInFlightRef.current = false
      if (seq === compileSeqRef.current) {
        setCompilingFileId(null)
      }
    }
  }, [activeDocument, compilingFileId, runningFileId, selectedLanguage, workspace])

  const handleStop = useCallback(() => {
    void stopExecution(activeRunIdRef.current)
  }, [])

  const handleSendInput = useCallback(
    async (text: string) => {
      const runId = activeRunIdRef.current
      const docId = runningFileId
      if (!runId || !docId || stdinClosedByFile[docId]) {
        return
      }
      const line = `${text}\n`
      const ok = await sendExecutionInput(runId, line)
      if (!ok || runId !== activeRunIdRef.current) {
        return
      }
      const entryId = `entry-${++entrySeqRef.current}`
      setConsoleEntriesByFile((previous) => ({
        ...previous,
        [docId]: [...(previous[docId] ?? []), { id: entryId, kind: 'stdin', text: line }],
      }))
    },
    [runningFileId, stdinClosedByFile],
  )

  const handleSendEof = useCallback(async () => {
    const runId = activeRunIdRef.current
    const docId = runningFileId
    if (!runId || !docId || stdinClosedByFile[docId]) {
      return
    }
    const ok = await sendExecutionEof(runId)
    if (!ok || runId !== activeRunIdRef.current) {
      return
    }
    const entryId = `entry-${++entrySeqRef.current}`
    setStdinClosedByFile((previous) => ({ ...previous, [docId]: true }))
    setConsoleEntriesByFile((previous) => ({
      ...previous,
      [docId]: [
        ...(previous[docId] ?? []),
        { id: entryId, kind: 'system', text: '[EOF sent — stdin closed]\n' },
      ],
    }))
  }, [runningFileId, stdinClosedByFile])

  const handleJumpToLocation = useCallback(
    (fileId: string, line: number, column = 1) => {
      if (!fileId) {
        return
      }
      const nonce = ++jumpNonceRef.current
      if (workspace.activeTabId !== fileId) {
        const currentId = workspace.activeTabId
        if (currentId) {
          workspace.saveViewState(
            currentId,
            editorRef.current?.captureViewState() ?? null,
          )
        }
        workspace.openFile(fileId)
      }
      setJumpTarget({ fileId, line, column, nonce })
    },
    [workspace],
  )

  const handleJumpToActiveLine = useCallback(
    (line: number, column = 1) => {
      if (!activeDocument) {
        return
      }
      handleJumpToLocation(activeDocument.id, line, column)
    },
    [activeDocument, handleJumpToLocation],
  )

  useIdeKeyboardShortcuts({
    enabled: pendingAction === null && !saveDialog.open,
    handlers: {
      onRun: handleRun,
      onSave: () => {
        void handleSave()
      },
      onCloseActiveTab: () => {
        if (!workspace.activeTabId) {
          return
        }
        requestCloseTab(workspace.activeTabId)
      },
      onNextTab: () => cycleTab(1),
      onPreviousTab: () => cycleTab(-1),
    },
  })

  const confirmPending = async () => {
    if (!pendingAction) {
      return
    }

    const action = pendingAction
    setPendingAction(null)

    if (action.type === 'close') {
      if (action.fileId === workspace.activeTabId) {
        captureActiveViewState()
      }
      // Discard session edits before closing so closed docs are clean.
      workspace.revertDocument(action.fileId)
      workspace.closeTab(action.fileId)
      return
    }

    if (action.type === 'revert') {
      let diskContent: string | undefined
      const doc = workspace.documents[action.fileId]
      if (doc?.externalPath) {
        const res = await readExternalFileOnDisk(doc.externalPath)
        if (res.ok && typeof res.content === 'string') {
          diskContent = res.content
        }
      } else if (workspace.diskRoot && doc) {
        const res = await readWorkspaceFile(doc.path)
        if (res.ok && typeof res.content === 'string') {
          diskContent = res.content
        }
      }
      workspace.revertDocument(action.fileId, diskContent)
      editorRef.current?.resetView()
      setCursor({ line: 1, column: 1 })
      return
    }

    if (action.type === 'delete') {
      const doc = workspace.documents[action.fileId]
      if (!doc) {
        return
      }
      const remainingOpenTabs = workspace.openTabs.filter((tab) => tab.id !== doc.id)
      const deletedIdx = workspace.openTabIds.indexOf(doc.id)
      const nextActiveDoc =
        workspace.activeTabId === doc.id
          ? remainingOpenTabs[Math.min(Math.max(deletedIdx, 0), remainingOpenTabs.length - 1)] ??
            null
          : activeDocument

      if (workspace.diskRoot && !doc.externalPath) {
        const res = await deleteWorkspaceFileOnDisk({
          path: doc.path,
          activeFilePath: nextActiveDoc?.path ?? null,
          openFilePaths: remainingOpenTabs.map((tab) => tab.path),
        })
        if (!res.ok) {
          showToast('error', res.error || `Failed to delete ${doc.name}.`)
          return
        }
      }

      if (runningFileId === doc.id) {
        void stopExecution(activeRunIdRef.current)
        activeRunIdRef.current = undefined
        setRunningFileId(null)
      }

      setCompileResultsByFile((previous) => {
        const next = { ...previous }
        delete next[doc.id]
        return next
      })
      setConsoleEntriesByFile((previous) => {
        const next = { ...previous }
        delete next[doc.id]
        return next
      })
      setStdinClosedByFile((previous) => {
        const next = { ...previous }
        delete next[doc.id]
        return next
      })

      workspace.deleteDocument(doc.id)
      showToast('success', `Deleted ${doc.name}`)
      return
    }

    if (action.type === 'close-window') {
      const saved = await saveAllDirtyDocuments()
      if (!saved) {
        return
      }
      const res = await closeCurrentWindow()
      if (!res.ok && res.error) {
        showToast('error', res.error)
      }
      return
    }

    if (action.type === 'exit-app') {
      const saved = await saveAllDirtyDocuments()
      if (!saved) {
        return
      }
      const res = await exitApplication()
      if (!res.ok && res.error) {
        showToast('error', res.error)
      }
    }
  }

  const handleSecondaryPending = () => {
    if (!pendingAction) {
      return
    }
    const action = pendingAction
    setPendingAction(null)
    if (action.type === 'close-window') {
      void closeCurrentWindow().then((res) => {
        if (!res.ok && res.error) {
          showToast('error', res.error)
        }
      })
    } else if (action.type === 'exit-app') {
      void exitApplication().then((res) => {
        if (!res.ok && res.error) {
          showToast('error', res.error)
        }
      })
    }
  }

  const dialogCopy =
    pendingAction?.type === 'close'
      ? {
          title: 'Discard unsaved changes?',
          description: workspace.diskRoot
            ? 'This file has unsaved changes. Discarding will revert to the last saved version on disk.'
            : 'This file has unsaved session changes. Discarding will lose those edits. Nothing is written to disk yet.',
          confirmLabel: 'Discard',
          secondaryLabel: undefined,
        }
      : pendingAction?.type === 'close-window'
        ? {
            title: 'Save changes before closing window?',
            description: `You have unsaved changes in: ${pendingAction.dirtyNames.join(', ')}. Do you want to save them before closing the window?`,
            confirmLabel: 'Save & Close',
            secondaryLabel: "Don't Save",
          }
        : pendingAction?.type === 'delete'
          ? {
              title: `Delete "${pendingAction.fileName}"?`,
              description: workspace.diskRoot
                ? `Are you sure you want to permanently delete "${pendingAction.fileName}" from the workspace and close its tab if open?`
                : `Are you sure you want to remove "${pendingAction.fileName}" from the workspace and close its tab if open?`,
              confirmLabel: 'Delete',
              secondaryLabel: undefined,
            }
          : pendingAction?.type === 'exit-app'
          ? {
              title: 'Save changes before exiting?',
              description: `You have unsaved changes in: ${pendingAction.dirtyNames.join(', ')}. Do you want to save them before exiting CompileCraft?`,
              confirmLabel: 'Save & Exit',
              secondaryLabel: "Don't Save",
            }
          : {
              title: 'Revert unsaved changes?',
              description: workspace.diskRoot
                ? 'Restore this file to its last saved version on disk? Current edits will be discarded.'
                : 'Restore this file to its last session baseline? Current edits will be discarded. Changes are not persisted to disk.',
              confirmLabel: 'Revert',
              secondaryLabel: undefined,
            }

  const statusText = useMemo(() => {
    if (!activeDocument) {
      return 'Ready — use File → New File, Open File, or Open Folder'
    }
    if (isCompilingActive) {
      return `Compiling ${activeDocument.name} via bin/compilecraft.exe…`
    }
    if (isRunningActive) {
      return `Running ${activeDocument.name} interactively via CompileCraft VM…`
    }
    if (activeCompileResult) {
      if (activeCompileResult.ok && activeCompileResult.executionOk) {
        return `Ran ${activeDocument.name} cleanly (${activeCompileResult.durationMs} ms)`
      }
      if (activeCompileResult.ok) {
        const firstDiag = activeCompileResult.diagnostics[0]
        if (firstDiag?.line) {
          return `${firstDiag.stage} error at line ${firstDiag.line} — TAC available`
        }
        return `${activeCompileResult.errorSummary || 'Runtime error'} — TAC available`
      }
      const firstDiag = activeCompileResult.diagnostics[0]
      if (firstDiag?.line) {
        return `${firstDiag.stage} error at line ${firstDiag.line} — execution skipped`
      }
      return `${activeCompileResult.errorSummary || 'Compilation failed'} — execution skipped`
    }
    return activeDirty
      ? 'Unsaved session changes — press Run (Ctrl+Enter) to compile & run'
      : 'Ready — press Run (Ctrl+Enter) to compile & run'
  }, [activeCompileResult, activeDirty, activeDocument, isCompilingActive, isRunningActive])

  return (
    <div className="flex h-screen min-h-0 flex-col overflow-hidden bg-[var(--cc-bg)] text-[var(--cc-text)]">
      <TopBar
        projectName={workspace.workspaceName}
        diskRoot={workspace.diskRoot}
        language={language}
        onLanguageChange={handleLanguageChange}
        onRun={handleRun}
        onStop={handleStop}
        onSaveWorkspaceAs={() => {
          void handleStartSaveWorkspaceAs()
        }}
        canRun={activeDocument !== null}
        isCompiling={isBusyActive}
        editorSettings={editorSettings}
        onEditorSettingsChange={handleEditorSettingsChange}
      />
      <div className="flex min-h-0 flex-1">
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed((value) => !value)}
          width={panelLayout.sidebarWidth}
          onWidthChange={(sidebarWidth) => updatePanelLayout({ sidebarWidth })}
          workspaceLabel={workspace.workspaceName}
          diskRoot={workspace.diskRoot}
          files={explorerFiles}
          folders={workspace.folders}
          activeFileId={workspace.activeTabId}
          openFileIds={workspace.openTabIds}
          dirtyFileIds={dirtyFileIds}
          onSelectFile={handleOpenFile}
          onRenameFile={handleRenameFile}
          newFileTrigger={newFileTrigger}
          onCreateFile={handleCreateFile}
          onCreateFolder={handleCreateFolder}
          onMoveFile={handleMoveFile}
          onCopyPasteFile={handleCopyPasteFile}
          onDeleteFile={handleRequestDeleteFile}
          onNewFile={handleNewFile}
          onNewWindow={handleNewWindow}
          onOpenFile={() => {
            void handleOpenFileFromDisk()
          }}
          onOpenFolder={() => {
            void handleOpenFolder()
          }}
          onOpenWorkspaceFromFile={() => {
            void handleOpenWorkspaceFromFile()
          }}
          onSave={() => {
            void handleSave()
          }}
          onSaveAs={() => {
            void handleSaveFileAs()
          }}
          onCloseFolder={() => {
            void handleCloseFolder()
          }}
          onCloseWindow={handleCloseWindow}
          onExit={handleExitApp}
          canSave={activeDocument !== null}
          canSaveAs={activeDocument !== null}
          canCloseFolder={
            workspace.diskRoot !== null ||
            explorerFiles.length > 0 ||
            workspace.folders.length > 0
          }
        />
        <Workspace
          tabs={workspace.openTabs}
          activeTabId={workspace.activeTabId}
          activeDocument={activeDocument}
          selectedLanguage={selectedLanguage}
          editorRef={editorRef}
          editorSettings={editorSettings}
          jumpTarget={jumpTarget}
          onActivateTab={handleActivateTab}
          onCloseTab={requestCloseTab}
          onRevert={requestRevert}
          canRevert={activeDirty}
          onEditorChange={handleEditorChange}
          onCursorChange={setCursor}
          onWelcomeNewFile={handleWelcomeNewFile}
          onWelcomeOpenFile={() => {
            void handleOpenFileFromDisk()
          }}
          onWelcomeOpenFolder={() => {
            void handleOpenFolder()
          }}
          resultsWidth={panelLayout.resultsWidth}
          onResultsWidthChange={(resultsWidth) =>
            updatePanelLayout({ resultsWidth })
          }
          resultsTab={resultsTab}
          onResultsTabChange={setResultsTab}
          resultsDrawerOpen={resultsDrawerOpen}
          onResultsDrawerChange={setResultsDrawerOpen}
          bottomCollapsed={bottomCollapsed}
          onBottomToggle={() => setBottomCollapsed((value) => !value)}
          bottomHeight={panelLayout.bottomHeight}
          onBottomHeightChange={(bottomHeight) =>
            updatePanelLayout({ bottomHeight })
          }
          bottomTab={bottomTab}
          onBottomTabChange={setBottomTab}
          compileResult={activeCompileResult}
          workspaceProblems={workspaceProblems}
          consoleEntries={activeConsoleEntries}
          isCompiling={isCompilingActive}
          isRunning={isRunningActive}
          stdinClosed={activeStdinClosed}
          onSendInput={handleSendInput}
          onSendEof={handleSendEof}
          onStop={handleStop}
          onJumpToLine={handleJumpToActiveLine}
          onJumpToProblem={handleJumpToLocation}
        />
      </div>
      <StatusBar
        language={activeDocument ? selectedLanguage : null}
        cursor={cursor}
        editorSettings={editorSettings}
        status={statusText}
      />

      {toast ? (
        <div
          role="status"
          data-testid="workspace-toast"
          style={{ boxShadow: 'var(--cc-shadow)' }}
          className={`fixed right-4 bottom-8 z-50 flex max-w-md items-center gap-2.5 rounded-md border px-3 py-2 text-xs ${
            toast.kind === 'error'
              ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-bg-strong)] text-[var(--cc-danger-text)]'
              : 'border-[var(--cc-primary)]/50 bg-[var(--cc-surface-elevated)] text-[var(--cc-text)]'
          }`}
        >
          <span className="min-w-0 flex-1 break-all">{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="shrink-0 rounded px-1 text-[var(--cc-text-muted)] hover:bg-[var(--cc-hover)] hover:text-[var(--cc-text)]"
          >
            ×
          </button>
        </div>
      ) : null}

      {saveDialog.open ? (
        <SaveWorkspaceDialog
          key={`${saveDialog.parentDir}:${saveDialog.initialProjectName}`}
          open={saveDialog.open}
          parentDir={saveDialog.parentDir}
          initialProjectName={saveDialog.initialProjectName}
          needsOverwriteConfirmation={saveDialog.needsOverwriteConfirmation}
          existingEntriesCount={saveDialog.existingEntriesCount}
          isSaving={saveDialog.isSaving}
          errorMessage={saveDialog.errorMessage}
          onChangeDirectory={() => {
            void handleStartSaveWorkspaceAs()
          }}
          onConfirm={(projectName, overwrite) => {
            void handleConfirmSaveWorkspaceAs(projectName, overwrite)
          }}
          onCancel={() =>
            setSaveDialog((prev) => ({
              ...prev,
              open: false,
              needsOverwriteConfirmation: false,
              errorMessage: '',
            }))
          }
        />
      ) : null}

      <ConfirmDialog
        open={pendingAction !== null}
        title={dialogCopy.title}
        description={dialogCopy.description}
        confirmLabel={dialogCopy.confirmLabel}
        secondaryLabel={dialogCopy.secondaryLabel}
        onConfirm={() => {
          void confirmPending()
        }}
        onSecondary={handleSecondaryPending}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  )
}
