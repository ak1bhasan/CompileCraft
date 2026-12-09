import {
  AppWindow,
  ChevronDown,
  FilePlus2,
  FolderClosed,
  FolderInput,
  FolderOpen,
  LogOut,
  Save,
  SaveAll,
  XSquare,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

export interface FileMenuProps {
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

export default function FileMenu({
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
}: FileMenuProps) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({
    top: 40,
    left: 12,
  })
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        buttonRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const handleToggle = () => {
    if (!open && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect()
      setMenuPos({
        top: Math.round(rect.bottom + 4),
        left: Math.round(rect.left),
      })
    }
    setOpen((prev) => !prev)
  }

  const runAction = (action: () => void, disabled = false) => {
    if (disabled) {
      return
    }
    setOpen(false)
    action()
  }

  const itemClass = (disabled = false) =>
    `flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left text-xs transition-colors ${
      disabled
        ? 'cursor-not-allowed text-[var(--cc-text-muted)] opacity-45'
        : 'text-[var(--cc-text)] hover:bg-[var(--cc-primary)]/20'
    }`

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        data-testid="explorer-file-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={handleToggle}
        title="File menu"
        className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
          open
            ? 'bg-[var(--cc-primary)]/20 text-[var(--cc-primary-hover)]'
            : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-surface-elevated)] hover:text-[var(--cc-text)]'
        }`}
      >
        <span>File</span>
        <ChevronDown size={11} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="File menu"
          data-testid="file-dropdown-menu"
          style={{ top: menuPos.top, left: menuPos.left, boxShadow: 'var(--cc-shadow)' }}
          className="fixed z-50 min-w-56 rounded-md border border-[var(--cc-border)] bg-[var(--cc-surface-elevated)] py-1"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-new-file"
            onClick={() => runAction(onNewFile)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <FilePlus2 size={13} className="text-[var(--cc-text-muted)]" />
              <span>New File</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-new-window"
            onClick={() => runAction(onNewWindow)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <AppWindow size={13} className="text-[var(--cc-text-muted)]" />
              <span>New Window</span>
            </span>
          </button>

          <div className="my-1 border-t border-[var(--cc-border)]" role="separator" />

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-open-file"
            onClick={() => runAction(onOpenFile)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <FolderInput size={13} className="text-[var(--cc-text-muted)]" />
              <span>Open File</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-open-folder"
            onClick={() => runAction(onOpenFolder)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <FolderOpen size={13} className="text-[var(--cc-text-muted)]" />
              <span>Open Folder</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-open-workspace"
            onClick={() => runAction(onOpenWorkspaceFromFile)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <FolderOpen size={13} className="text-[var(--cc-text-muted)]" />
              <span>Open Workspace from File</span>
            </span>
          </button>

          <div className="my-1 border-t border-[var(--cc-border)]" role="separator" />

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-save"
            disabled={!canSave}
            onClick={() => runAction(onSave, !canSave)}
            className={itemClass(!canSave)}
          >
            <span className="flex items-center gap-2">
              <Save size={13} className="text-[var(--cc-text-muted)]" />
              <span>Save</span>
            </span>
            <span className="text-[10px] text-[var(--cc-text-muted)]">Ctrl+S</span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-save-as"
            disabled={!canSaveAs}
            onClick={() => runAction(onSaveAs, !canSaveAs)}
            className={itemClass(!canSaveAs)}
          >
            <span className="flex items-center gap-2">
              <SaveAll size={13} className="text-[var(--cc-text-muted)]" />
              <span>Save As</span>
            </span>
          </button>

          <div className="my-1 border-t border-[var(--cc-border)]" role="separator" />

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-close-folder"
            disabled={!canCloseFolder}
            onClick={() => runAction(onCloseFolder, !canCloseFolder)}
            className={itemClass(!canCloseFolder)}
          >
            <span className="flex items-center gap-2">
              <FolderClosed size={13} className="text-[var(--cc-text-muted)]" />
              <span>Close Folder</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-close-window"
            onClick={() => runAction(onCloseWindow)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <XSquare size={13} className="text-[var(--cc-text-muted)]" />
              <span>Close Window</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="file-menu-exit"
            onClick={() => runAction(onExit)}
            className={itemClass()}
          >
            <span className="flex items-center gap-2">
              <LogOut size={13} className="text-[var(--cc-text-muted)]" />
              <span>Exit</span>
            </span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
