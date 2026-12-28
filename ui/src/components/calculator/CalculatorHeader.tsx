import {
  Activity,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localizePreset, useLocale, useT } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { presets } from '@shared/team/settings.ts'
import { recordingName } from '@shared/team/state.ts'
import { ElementIcon } from './PartyArt'

const custom = '__custom__'

/** This page with the other engine, keeping the rest of the address. */
function engineSwitchUrl(wasm: boolean) {
  const url = new URL(location.href)
  if (wasm) url.searchParams.delete('engine')
  else url.searchParams.set('engine', 'wasm')
  return url.href
}

export function CalculatorHeader({
  presetName,
  element,
  runtime,
  wasm,
  canUndo,
  onPreset,
  onImport,
  onArchive,
  onSave,
  onUndo,
  onHelp,
}: {
  /** Empty for a team that matches no preset. */
  presetName: string
  element: string
  runtime: any
  wasm: boolean
  canUndo: boolean
  onPreset: (name: string) => void
  onImport: (tab: 'import' | 'roster') => void
  onArchive: () => void
  onSave: () => void
  onUndo: () => void
  onHelp: () => void
}) {
  const [locale] = useLocale()
  const t = useT()
  const [dark, toggleTheme] = useTheme()
  return (
    <div className="lab-mast">
      <header className="lab-header">
        <h1>
          <img src="/yuanzhou-light.svg" className="dark:hidden" alt={t('brand.name')} width="1178" height="632" />
          <img src="/yuanzhou-dark.svg" className="hidden dark:block" alt={t('brand.name')} width="1178" height="632" />
        </h1>
        <Select
          value={presetName || custom}
          onValueChange={(name) => {
            if (name !== custom) onPreset(name)
          }}
        >
          <SelectTrigger size="sm" aria-label={t('nav.presetAria')} className="lab-preset">
            <ElementIcon element={element} />
            <SelectValue data-slot="select-value" placeholder={t('nav.customTeam')} />
          </SelectTrigger>
          <SelectContent>
            {!presetName && (
              <SelectItem value={custom} disabled>
                {t('nav.customTeam')}
              </SelectItem>
            )}
            <SelectItem value={recordingName}>{localizePreset(recordingName, locale)}</SelectItem>
            {Object.keys(presets).map((k) => (
              <SelectItem key={k} value={k}>
                {localizePreset(k, locale)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
              <DropdownMenuItem asChild>
                <a href="/combat.html">
                  <Activity />
                  {t('nav.combatReport')}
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
    </div>
  )
}
