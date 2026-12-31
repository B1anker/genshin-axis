import React from 'react'
import {
  Activity,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  Cpu,
  Film,
  HelpCircle,
  Layers,
  Menu,
  Moon,
  Settings,
  Sun,
  Upload,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { localizePreset, useLocale, useT } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { presets } from '@shared/team/settings.ts'
import { recordingName } from '@shared/team/state.ts'
import { ElementIcon } from './PartyArt'
import '@/styles/import.css'

const custom = '__custom__'

const PRESET_GROUPS: { labelKey: string; names: string[] }[] = [
  {
    labelKey: 'nav.presetGroup.stellar',
    names: ['冰神双冰双雷', '米提亚星超导', '薇斯纳星扩散', '奥黛塔星扩散', '冰主星超导'],
  },
  {
    labelKey: 'nav.presetGroup.lunarHexerei',
    names: ['菲林斯月感电', '兹白月结晶', '菈乌玛月绽放', '洛恩双魔导', '菲谢尔双魔导', '杜林双形态'],
  },
  {
    labelKey: 'nav.presetGroup.ampFreeze',
    names: ['火神融化', '丝柯克冻结', '那维莱特双水', '雷神国家队', '胡桃双水', '万达国际', '神鹤万心'],
  },
  {
    labelKey: 'nav.presetGroup.dendroElectro',
    names: ['草行久超绽放', '刻菲激化', '雷神绫人 · 常规', '雷神绫人 · 三精通'],
  },
  {
    labelKey: 'nav.presetGroup.recording',
    names: [recordingName],
  },
]

const VALIDATION_LINKS = [
  { href: '/video.html', icon: BookOpen, labelKey: 'nav.videoAudit' },
  { href: '/recording.html', icon: Film, labelKey: 'nav.recordingAudit' },
  { href: '/review.html', icon: ClipboardCheck, labelKey: 'nav.recordingReview' },
  { href: '/combat.html', icon: Activity, labelKey: 'nav.combatReport' },
] as const

/** This page with the other engine, keeping the rest of the address. */
function engineSwitchUrl(wasm: boolean) {
  if (typeof location === 'undefined') return wasm ? '/' : '/?engine=wasm'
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
  onPreset,
  onCompose,
  onImport,
  onArchive,
  onHelp,
}: {
  /** Empty for a team that matches no preset. */
  presetName: string
  element: string
  runtime: any
  wasm: boolean
  onPreset: (name: string) => void
  onCompose?: () => void
  onImport: (tab: 'import' | 'roster') => void
  onArchive: () => void
  onHelp: () => void
}) {
  const [locale] = useLocale()
  const t = useT()
  const [dark, toggleTheme] = useTheme()
  const canSwitchEngine = Boolean(runtime.wasm && runtime.mode === 'native')

  const presetKeys = Object.keys(presets)
  const listed = new Set(PRESET_GROUPS.flatMap((g) => g.names))
  const ungrouped = presetKeys.filter((k) => !listed.has(k))
  const groups = [
    ...PRESET_GROUPS.map((g) => ({
      labelKey: g.labelKey,
      names: g.names.filter((name) => name === recordingName || Object.hasOwn(presets, name)),
    })).filter((g) => g.names.length > 0),
    ...(ungrouped.length ? [{ labelKey: 'nav.presetGroup.other', names: ungrouped }] : []),
  ]

  const renderValidationItems = () =>
    VALIDATION_LINKS.map(({ href, icon: Icon, labelKey }) => (
      <DropdownMenuItem key={href} asChild className="whitespace-nowrap">
        <a href={href}>
          <Icon />
          {t(labelKey)}
        </a>
      </DropdownMenuItem>
    ))

  const renderPreferenceItems = () => (
    <>
      {canSwitchEngine && (
        <DropdownMenuItem asChild className="whitespace-nowrap">
          <a href={engineSwitchUrl(wasm)}>
            <Cpu />
            {wasm ? t('nav.switchToNative') : t('nav.switchToWasm')}
          </a>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={toggleTheme} className="whitespace-nowrap">
        {dark ? <Sun /> : <Moon />}
        {dark ? t('theme.toLight') : t('theme.toDark')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onHelp} className="whitespace-nowrap">
        <HelpCircle />
        {t('nav.help')}
      </DropdownMenuItem>
    </>
  )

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
          <SelectTrigger
            size="sm"
            aria-label={t('nav.presetAria')}
            title={presetName ? localizePreset(presetName, locale) : t('nav.customTeam')}
            className="lab-preset"
          >
            <ElementIcon element={element} />
            {presetName && <small>{t('nav.example')}</small>}
            <SelectValue data-slot="select-value" placeholder={t('nav.customTeam')} />
          </SelectTrigger>
          <SelectContent className="max-h-80">
            {!presetName && (
              <SelectItem value={custom} disabled>
                {t('nav.customTeam')}
              </SelectItem>
            )}
            {groups.map((group, idx) => (
              <React.Fragment key={group.labelKey}>
                {idx > 0 && <SelectSeparator />}
                <SelectGroup>
                  <SelectLabel>{t(group.labelKey)}</SelectLabel>
                  {group.names.map((name) => (
                    <SelectItem key={name} value={name}>
                      {localizePreset(name, locale)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </React.Fragment>
            ))}
          </SelectContent>
        </Select>
        <nav aria-label={t('nav.toolsAria')}>
          {onCompose && (
            <button
              type="button"
              className="lab-nav-compose"
              aria-label={t('compose.title')}
              title={t('compose.title')}
              onClick={onCompose}
            >
              <UsersRound />
              <span>{t('compose.title')}</span>
              <span className="lab-import-short">{t('compose.short')}</span>
            </button>
          )}
          <button
            type="button"
            className="lab-nav-import"
            aria-label={t('nav.importBuild')}
            title={t('nav.importBuild')}
            onClick={() => onImport('import')}
          >
            <Upload />
            <span>{t('nav.importBuild')}</span>
            <span className="lab-import-short">{t('nav.importShort')}</span>
          </button>
          <button
            type="button"
            className="lab-nav-desktop"
            aria-label={t('nav.roster')}
            title={t('nav.rosterTitle')}
            onClick={() => onImport('roster')}
          >
            <UserRound />
            <span>{t('nav.roster')}</span>
          </button>
          <button
            type="button"
            className="lab-nav-desktop"
            aria-label={t('nav.myTeams')}
            title={t('nav.myTeams')}
            onClick={onArchive}
          >
            <Layers />
            <span>{t('nav.myTeams')}</span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="lab-nav-desktop"
                aria-label={t('nav.validation')}
                title={t('nav.validation')}
              >
                <ClipboardCheck />
                <span>{t('nav.validation')}</span>
                <ChevronDown className="lab-nav-caret" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44 w-auto">
              {renderValidationItems()}
            </DropdownMenuContent>
          </DropdownMenu>
          <LanguageSwitcher variant="nav" className="lab-nav-language" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="lab-nav-desktop"
                aria-label={t('nav.settings')}
                title={t('nav.settings')}
              >
                <Settings />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52 w-auto">
              {renderPreferenceItems()}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="lab-nav-mobile" aria-label={t('nav.menu')} title={t('nav.menu')}>
                <Menu />
                <span>{t('nav.menu')}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56 w-auto">
              <DropdownMenuLabel>{t('nav.menuGroupTeam')}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onImport('roster')} className="whitespace-nowrap">
                <UserRound />
                {t('nav.roster')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onArchive} className="whitespace-nowrap">
                <Layers />
                {t('nav.myTeams')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('nav.validation')}</DropdownMenuLabel>
              {renderValidationItems()}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('nav.settings')}</DropdownMenuLabel>
              {renderPreferenceItems()}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
      </header>
    </div>
  )
}
