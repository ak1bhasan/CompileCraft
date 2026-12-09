import { FolderPlus, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useState } from 'react'
import type { ExampleFile, LanguageId } from '../../types/ide'
import FileExplorer from '../../features/files/FileExplorer'
import FileMenu from '../../features/files/FileMenu'
import { SIDEBAR_WIDTH_BOUNDS } from '../../features/layout/panelLayout'
import ResizeHandle from './ResizeHandle'

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  width: number
  onWidthChange: (width: number) => void
  workspaceLabel?: string
  diskRoot?: string | null
  files: ExampleFile[]
  folders?: string[]
  activeFileId: string | null
  openFileIds: string[]
  dirtyFileIds: string[]
  onSelectFile: (fileId: string) => void
  onRenameFile?: (fileId: string, nextName: string) => void | Promise<boolean | void>
  newFileTrigger?: {
    parentPath: string
    defaultExtension: '.c' | '.cpp' | '.java'
    seq: number
  } | null
  onCreateFile?: (
    parentPath: string,
    fileName: string,
    language: LanguageId,
  ) => void | Promise<boolean | void>
  onCreateFolder?: (parentPath: string, folderName: string) => void | Promise<boolean | void>
  onMoveFile?: (fileId: string, targetFolderPath: string) => void | Promise<boolean | void>
  onCopyPasteFile?: (sourceFileId: string, targetFolderPath: string) => void | Promise<boolean | void>
  onDeleteFile?: (fileId: string) => void
  onNewFile: () => void
  onNewWindow: () => void
  onOpenFile: () => void
  onOpenFolder: () => void
  onOpenWorkspaceFromFile: () => void
  onSave: () => void
  onSaveAs: () => void
  onCloseFolder: () => void
  onCloseWindow: () => void
  onExit: () => void
  canSave: boolean
  canSaveAs: boolean
  canCloseFolder: boolean
}

export default function Sidebar({
  collapsed,
  onToggle,
  width,
  onWidthChange,
  workspaceLabel,
  diskRoot = null,
  files,
  folders = [],
  activeFileId,
  openFileIds,
  dirtyFileIds,
  onSelectFile,
  onRenameFile,
  newFileTrigger = null,
  onCreateFile,
  onCreateFolder,
  onMoveFile,
  onCopyPasteFile,
  onDeleteFile,
  onNewFile,
  onNewWindow,
  onOpenFile,
  onOpenFolder,
  onOpenWorkspaceFromFile,
  onSave,
  onSaveAs,
  onCloseFolder,
  onCloseWindow,
  onExit,
  canSave,
  canSaveAs,
  canCloseFolder,
}: SidebarProps) {
  const [dragging, setDragging] = useState(false)
  const [newFolderTrigger, setNewFolderTrigger] = useState<{
    parentPath: string
    seq: number
  } | null>(null)

  return (
    <div className="flex shrink-0">
      <aside
        data-testid="explorer-sidebar"
        style={collapsed ? undefined : { width: `${width}px`, maxWidth: '45vw' }}
        className={`flex shrink-0 flex-col border-r border-[var(--cc-border)] bg-[var(--cc-sidebar)] ${
          collapsed ? 'w-10 transition-[width] duration-200' : dragging ? 'select-none' : ''
        }`}
        aria-label="Explorer sidebar"
      >
      <div className="flex h-9 items-center gap-1 border-b border-[var(--cc-border)] px-1.5">
        {!collapsed ? (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <h2 className="truncate px-1.5 text-[11px] font-semibold tracking-[0.08em] text-[var(--cc-text-secondary)] uppercase">
              Explorer
            </h2>
            <FileMenu
              onNewFile={onNewFile}
              onNewWindow={onNewWindow}
              onOpenFile={onOpenFile}
              onOpenFolder={onOpenFolder}
              onOpenWorkspaceFromFile={onOpenWorkspaceFromFile}
              onSave={onSave}
              onSaveAs={onSaveAs}
              onCloseFolder={onCloseFolder}
              onCloseWindow={onCloseWindow}
              onExit={onExit}
              canSave={canSave}
              canSaveAs={canSaveAs}
              canCloseFolder={canCloseFolder}
            />
          </div>
        ) : (
          <span className="flex-1" aria-hidden="true" />
        )}
        {!collapsed && onCreateFolder ? (
          <button
            type="button"
            data-testid="explorer-new-folder-btn"
            onClick={() =>
              setNewFolderTrigger((prev) => ({
                parentPath: '',
                seq: (prev?.seq ?? 0) + 1,
              }))
            }
            aria-label="New Folder"
            title="New Folder"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--cc-text-muted)] transition-colors hover:bg-[var(--cc-surface-elevated)] hover:text-[var(--cc-text)]"
          >
            <FolderPlus size={14} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--cc-text-muted)] transition-colors hover:bg-[var(--cc-surface-elevated)] hover:text-[var(--cc-text)]"
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
      </div>

      {collapsed ? (
        <div className="flex flex-1 items-start justify-center pt-3">
          <span className="rotate-180 text-[10px] tracking-[0.2em] text-[var(--cc-text-muted)] [writing-mode:vertical-rl]">
            EXPLORER
          </span>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <FileExplorer
            workspaceLabel={workspaceLabel}
            diskRoot={diskRoot}
            files={files}
            folders={folders}
            activeFileId={activeFileId}
            openFileIds={openFileIds}
            dirtyFileIds={dirtyFileIds}
            newFolderTrigger={newFolderTrigger}
            newFileTrigger={newFileTrigger}
            onSelectFile={onSelectFile}
            onRenameFile={onRenameFile}
            onCreateFile={onCreateFile}
            onCreateFolder={onCreateFolder}
            onMoveFile={onMoveFile}
            onCopyPasteFile={onCopyPasteFile}
            onDeleteFile={onDeleteFile}
          />
        </div>
      )}
    </aside>
    {!collapsed ? (
      <ResizeHandle
        orientation="vertical"
        direction={1}
        value={width}
        min={SIDEBAR_WIDTH_BOUNDS.min}
        max={SIDEBAR_WIDTH_BOUNDS.max}
        label="Resize Explorer sidebar"
        testId="resize-sidebar"
        onChange={onWidthChange}
        onDragStateChange={setDragging}
      />
    ) : null}
    </div>
  )
}
