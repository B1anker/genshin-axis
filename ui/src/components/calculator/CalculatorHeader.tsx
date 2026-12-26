import {
  BookOpen,
  ClipboardCheck,
  Cpu,
  Film,
  HelpCircle,
  Layers,
  Moon,
  RotateCcw,
  Save,
  Settings,
  Sun,
  Upload,
  UserRound,
} from 'lucide-react'
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher'
import { BrandLogo } from '@/components/common/Ornaments'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useT } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'

/** This page with the other engine, keeping the rest of the address. */
function engineSwitchUrl(wasm: boolean) {
  const url = new URL(location.href)
  if (wasm) url.searchParams.delete('engine')
  else url.searchParams.set('engine', 'wasm')
  return url.href
}

export function CalculatorHeader({
  runtime,
  wasm,
  canUndo,
  onImport,
  onArchive,
  onSave,
  onUndo,
  onHelp,
}: {
  runtime: any
  wasm: boolean
  canUndo: boolean
  onImport: (tab: 'import' | 'roster') => void
  onArchive: () => void
  onSave: () => void
  onUndo: () => void
  onHelp: () => void
}) {
  const t = useT()
  const [dark, toggleTheme] = useTheme()
  return (
    <header className="lab-header">
      <h1>
        <BrandLogo />
      </h1>
      <p>{t('brand.tagline')}</p>
      <nav aria-label={t('nav.toolsAria')}>
        <button
          type="button"
          aria-label={t('nav.roster')}
          title={t('nav.rosterTitle')}
          onClick={() => onImport('roster')}
        >
          <UserRound />
          <span>{t('nav.roster')}</span>
        </button>
        <button type="button" aria-label={t('nav.myTeams')} title={t('nav.myTeams')} onClick={onArchive}>
          <Layers />
          <span>{t('nav.myTeams')}</span>
        </button>
        <LanguageSwitcher variant="nav" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t('nav.settings')} title={t('nav.settings')}>
              <Settings />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={onSave}>
              <Save />
              {t('nav.saveTeam')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onImport('import')}>
              <Upload />
              {t('nav.importBuild')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canUndo} onSelect={onUndo}>
              <RotateCcw />
              {t('common.undo')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {runtime.wasm && runtime.mode === 'native' && (
              <DropdownMenuItem asChild>
                <a href={engineSwitchUrl(wasm)}>
                  <Cpu />
                  {wasm ? t('nav.switchToNative') : t('nav.switchToWasm')}
                </a>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <a href="/video.html">
                <BookOpen />
                {t('nav.videoAudit')}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="/recording.html">
                <Film />
                {t('nav.recordingAudit')}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="/review.html">
                <ClipboardCheck />
                {t('nav.recordingReview')}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onHelp}>
              <HelpCircle />
              {t('nav.help')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={toggleTheme}>
              {dark ? <Sun /> : <Moon />}
              {dark ? t('theme.toLight') : t('theme.toDark')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </header>
  )
}
