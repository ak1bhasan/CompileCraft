import { FilePlus2, FileText, FolderOpen } from 'lucide-react'
import compilecraftLogo from '../../assets/compilecraft-logo.png'

interface WelcomeScreenProps {
  onNewFile?: () => void
  onOpenFile?: () => void
  onOpenFolder?: () => void
}

export default function WelcomeScreen({
  onNewFile,
  onOpenFile,
  onOpenFolder,
}: WelcomeScreenProps) {
  return (
    <div
      data-testid="editor-empty-state"
      className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--cc-editor-bg)] px-8 py-12"
    >
      <div data-testid="welcome-screen" className="w-full max-w-lg text-left">
        <div className="flex items-center gap-3.5">
          <img
            src={compilecraftLogo}
            alt="CompileCraft logo"
            data-testid="welcome-logo"
            className="h-12 w-12 shrink-0 object-contain"
          />
          <h1
            data-testid="welcome-title"
            className="text-4xl font-light tracking-tight text-[var(--cc-text)]"
          >
            CompileCraft
          </h1>
        </div>

        <section aria-labelledby="welcome-start-heading" className="mt-10">
          <h2
            id="welcome-start-heading"
            data-testid="welcome-section-start"
            className="text-base font-medium text-[var(--cc-text)]"
          >
            Start
          </h2>

          <div className="mt-3 flex flex-col items-start gap-1">
            <button
              type="button"
              data-testid="welcome-new-file-btn"
              onClick={onNewFile}
              className="group inline-flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-[var(--cc-primary)] transition-colors hover:bg-[var(--cc-hover)] hover:text-[var(--cc-primary-hover)]"
            >
              <FilePlus2 size={16} strokeWidth={1.75} className="shrink-0" />
              <span className="group-hover:underline">New File...</span>
            </button>

            <button
              type="button"
              data-testid="welcome-open-file-btn"
              onClick={onOpenFile}
              className="group inline-flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-[var(--cc-primary)] transition-colors hover:bg-[var(--cc-hover)] hover:text-[var(--cc-primary-hover)]"
            >
              <FileText size={16} strokeWidth={1.75} className="shrink-0" />
              <span className="group-hover:underline">Open File...</span>
            </button>

            <button
              type="button"
              data-testid="welcome-open-folder-btn"
              onClick={onOpenFolder}
              className="group inline-flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-[var(--cc-primary)] transition-colors hover:bg-[var(--cc-hover)] hover:text-[var(--cc-primary-hover)]"
            >
              <FolderOpen size={16} strokeWidth={1.75} className="shrink-0" />
              <span className="group-hover:underline">Open Folder...</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
