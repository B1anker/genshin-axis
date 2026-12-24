import React, { useEffect } from 'react'
import i18next from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import { Check, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { zhCN, type MessageKey, type Messages } from './locales/zh-CN'
import { en } from './locales/en'
import { ko } from './locales/ko'
import { ja } from './locales/ja'

export type Locale = 'zh-CN' | 'en' | 'ko' | 'ja'

export const LOCALE_KEY = 'teyvat.v1.locale'

export const LOCALES: { code: Locale; label: string; short: string }[] = [
  { code: 'zh-CN', label: '中文', short: '中' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ko', label: '한국어', short: '한' },
  { code: 'ja', label: '日本語', short: '日' },
]

export const dictionaries: Record<Locale, Messages> = {
  'zh-CN': zhCN,
  en,
  ko,
  ja,
}

function isLocale(value: unknown): value is Locale {
  return value === 'zh-CN' || value === 'en' || value === 'ko' || value === 'ja'
}

function normalizeLocale(value: unknown): Locale {
  if (isLocale(value)) return value
  if (typeof value === 'string') {
    const low = value.toLowerCase()
    if (low.startsWith('en')) return 'en'
    if (low.startsWith('ko')) return 'ko'
    if (low.startsWith('ja')) return 'ja'
  }
  return 'zh-CN'
}

export function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN'
  try {
    const saved = localStorage.getItem(LOCALE_KEY)
    if (isLocale(saved)) return saved
  } catch {
    /* ignore storage errors */
  }
  return normalizeLocale(navigator.language)
}

export const i18n = i18next.createInstance()

i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: zhCN },
    en: { translation: en },
    ko: { translation: ko },
    ja: { translation: ja },
  },
  lng: detectInitialLocale(),
  fallbackLng: 'zh-CN',
  keySeparator: false,
  nsSeparator: false,
  interpolation: {
    escapeValue: false,
    prefix: '{',
    suffix: '}',
  },
  react: {
    useSuspense: false,
  },
})

export function applyLocale(locale: Locale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale
  }
}

export function getLocale(): Locale {
  return normalizeLocale(i18n.resolvedLanguage ?? i18n.language)
}

export function setLocale(locale: Locale, persist = true) {
  if (getLocale() !== locale) {
    void i18n.changeLanguage(locale)
  }
  applyLocale(locale)
  if (persist && typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCALE_KEY, locale)
    } catch {
      /* ignore storage errors */
    }
  }
}

export function useLocale(): [Locale, (next: Locale) => void] {
  const { i18n: instance } = useTranslation(undefined, { i18n })
  const locale = normalizeLocale(instance.resolvedLanguage ?? instance.language)
  useEffect(() => {
    applyLocale(locale)
  }, [locale])
  return [locale, setLocale]
}

export function registerLocaleBundle(bundle: Record<Locale, Record<string, string>>) {
  for (const { code } of LOCALES) {
    if (bundle[code]) {
      i18n.addResourceBundle(code, 'translation', bundle[code], true, true)
    }
  }
}

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  return i18n.getFixedT(locale)(key, vars)
}

export function useT() {
  const { t } = useTranslation(undefined, { i18n })
  return (key: string, vars?: Record<string, string | number>): string => t(key, vars)
}

export function useDocumentTitle(key: MessageKey) {
  const [locale] = useLocale()
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = translate(locale, key)
    }
  }, [locale, key])
}

// Domain label maps (element, reaction, preset, tier, technique)
const elementMap: Record<Locale, Record<string, string>> = {
  'zh-CN': {
    electro: '雷',
    hydro: '水',
    pyro: '火',
    cryo: '冰',
    dendro: '草',
    anemo: '风',
    geo: '岩',
    physical: '物理',
    none: '无色',
  },
  en: {
    electro: 'Electro',
    hydro: 'Hydro',
    pyro: 'Pyro',
    cryo: 'Cryo',
    dendro: 'Dendro',
    anemo: 'Anemo',
    geo: 'Geo',
    physical: 'Physical',
    none: 'Clear',
  },
  ko: {
    electro: '번개',
    hydro: '물',
    pyro: '불',
    cryo: '얼음',
    dendro: '풀',
    anemo: '바람',
    geo: '바위',
    physical: '물리',
    none: '무속성',
  },
  ja: {
    electro: '雷',
    hydro: '水',
    pyro: '炎',
    cryo: '氷',
    dendro: '草',
    anemo: '風',
    geo: '岩',
    physical: '物理',
    none: '無',
  },
}

const reactionMap: Record<Locale, Record<string, string>> = {
  'zh-CN': {
    electrocharged: '感电',
    overload: '超载',
    vaporize: '蒸发',
    melt: '融化',
    spread: '蔓激化',
    quicken: '原激化',
    aggravate: '超激化',
    superconduct: '超导',
    burning: '燃烧',
    freeze: '冻结',
    shatter: '碎冰',
    'freeze-extend': '延长冻结',
    bountifulcore: '丰穰之核',
    bloom: '绽放',
    burgeon: '烈绽放',
    hyperbloom: '超绽放',
    lunarcharged: '月感电',
    lunarbloom: '月绽放',
    lunarcrystallize: '月结晶',
    'stellar-swirl': '星扩散',
    'stellar-conduct': '星超导',
  },
  en: {
    electrocharged: 'Electro-Charged',
    overload: 'Overloaded',
    vaporize: 'Vaporize',
    melt: 'Melt',
    spread: 'Spread',
    quicken: 'Quicken',
    aggravate: 'Aggravate',
    superconduct: 'Superconduct',
    burning: 'Burning',
    freeze: 'Frozen',
    shatter: 'Shatter',
    'freeze-extend': 'Freeze Extend',
    bountifulcore: 'Bountiful Core',
    bloom: 'Bloom',
    burgeon: 'Burgeon',
    hyperbloom: 'Hyperbloom',
    lunarcharged: 'Lunar-Charged',
    lunarbloom: 'Lunar-Bloom',
    lunarcrystallize: 'Lunar-Crystallize',
    'stellar-swirl': 'Stellar Swirl',
    'stellar-conduct': 'Stellar Conduct',
  },
  ko: {
    electrocharged: '감전',
    overload: '과부하',
    vaporize: '증발',
    melt: '융해',
    spread: '발산',
    quicken: '활성',
    aggravate: '촉진',
    superconduct: '초전도',
    burning: '연소',
    freeze: '빙결',
    shatter: '쇄빙',
    'freeze-extend': '빙결 연장',
    bountifulcore: '풍요의 핵',
    bloom: '개화',
    burgeon: '발화',
    hyperbloom: '만개',
    lunarcharged: '달 감전',
    lunarbloom: '달 개화',
    lunarcrystallize: '달 결정',
    'stellar-swirl': '성 확산',
    'stellar-conduct': '성 초전도',
  },
  ja: {
    electrocharged: '感電',
    overload: '過負荷',
    vaporize: '蒸発',
    melt: '溶解',
    spread: '草激化',
    quicken: '原激化',
    aggravate: '超激化',
    superconduct: '超電導',
    burning: '燃焼',
    freeze: '凍結',
    shatter: '氷砕き',
    'freeze-extend': '凍結延長',
    bountifulcore: '豊穣の核',
    bloom: '開花',
    burgeon: '烈開花',
    hyperbloom: '超開花',
    lunarcharged: '月感電',
    lunarbloom: '月開花',
    lunarcrystallize: '月結晶',
    'stellar-swirl': '星拡散',
    'stellar-conduct': '星超電導',
  },
}

const swirlLabel: Record<Locale, string> = {
  'zh-CN': '扩散',
  en: 'Swirl',
  ko: '확산',
  ja: '拡散',
}

const crystallizeLabel: Record<Locale, string> = {
  'zh-CN': '结晶',
  en: 'Crystallize',
  ko: '결정',
  ja: '結晶',
}

export function localizeElement(key: string, locale: Locale = getLocale()): string {
  return elementMap[locale]?.[key] ?? elementMap['zh-CN'][key] ?? key
}

export function localizeReaction(key: string, locale: Locale = getLocale()): string {
  const direct = reactionMap[locale]?.[key] ?? reactionMap['zh-CN'][key]
  if (direct) return direct
  if (key.startsWith('swirl-')) {
    const elem = localizeElement(key.slice(6), locale)
    return locale === 'en' ? `${elem} ${swirlLabel[locale]}` : `${elem}${swirlLabel[locale]}`
  }
  if (key.startsWith('crystallize-')) {
    const elem = localizeElement(key.slice(12), locale)
    return locale === 'en' ? `${elem} ${crystallizeLabel[locale]}` : `${elem}${crystallizeLabel[locale]}`
  }
  return key
}

const presetMap: Record<Locale, Record<string, string>> = {
  'zh-CN': {},
  en: {
    '原片 · 六命冰神打桩': 'Recording · C6 Cryo Archon',
    雷神国家队: 'Raiden National',
    胡桃双水: 'Hu Tao Double Hydro',
    草行久超绽放: 'Nahida Hyperbloom',
    火神融化: 'Mavuika Melt',
    米提亚星超导: 'Mitya Stellar Conduct',
    薇斯纳星扩散: 'Vesna Stellar Swirl',
    冰神双冰双雷: 'Cryo Archon 2C2E',
    洛恩双魔导: 'Lohen Double Hexerei',
    丝柯克冻结: 'Skirk Freeze',
    那维莱特双水: 'Neuvillette Double Hydro',
    万达国际: 'Childe International',
    神鹤万心: 'Ayaka Freeze (Shenhe)',
    '雷神绫人 · 常规': 'Raiden Ayato · Standard',
    '雷神绫人 · 三精通': 'Raiden Ayato · Triple EM',
    刻菲激化: 'Keqing Fischl Aggravate',
    奥黛塔星扩散: 'Odette Stellar Swirl',
    冰主星超导: 'Cryo Traveler Stellar Conduct',
    菲林斯月感电: 'Flins Lunar-Charged',
    兹白月结晶: 'Zibai Lunar-Crystallize',
    菈乌玛月绽放: 'Lauma Lunar-Bloom',
    菲谢尔双魔导: 'Fischl Double Hexerei',
    杜林双形态: 'Durin Dual Form',
  },
  ko: {
    '原片 · 六命冰神打桩': '원본 영상 · 6돌 얼음 신',
    雷神国家队: '라이덴 국대',
    胡桃双水: '호두 2물',
    草行久超绽放: '나행시 만개',
    火神融化: '마비카 융해',
    米提亚星超导: '미탸 성 초전도',
    薇斯纳星扩散: '베스나 성 확산',
    冰神双冰双雷: '얼음 신 2얼음 2번개',
    洛恩双魔导: '로엔 2마도',
    丝柯克冻结: '스커크 빙결',
    那维莱特双水: '느비예트 2물',
    万达国际: '타카향베 (인터내셔널)',
    神鹤万心: '신학 카즈하 코코미 아야카',
    '雷神绫人 · 常规': '라이덴 아야토 · 기본',
    '雷神绫人 · 三精通': '라이덴 아야토 · 3원마',
    刻菲激化: '각청 피슬 촉진',
    奥黛塔星扩散: '오데타 성 확산',
    冰主星超导: '얼음 행자 성 초전도',
    菲林斯月感电: '플린스 달 감전',
    兹白月结晶: '즈바이 달 결정',
    菈乌玛月绽放: '라우마 달 개화',
    菲谢尔双魔导: '피슬 2마도',
    杜林双形态: '두린 이중 형태',
  },
  ja: {
    '原片 · 六命冰神打桩': '元動画 · 完凸氷神',
    雷神国家队: '雷電ナショナル',
    胡桃双水: '胡桃 往生夜蘭',
    草行久超绽放: '超開花（ナヒ・行秋・忍）',
    火神融化: 'マーヴィカ溶解',
    米提亚星超导: 'ミーチャ星超電導',
    薇斯纳星扩散: 'ヴェスナ星拡散',
    冰神双冰双雷: '氷神 2氷2雷',
    洛恩双魔导: 'ローエン 2魔導',
    丝柯克冻结: 'スカーク凍結',
    那维莱特双水: 'ヌヴィレット2水',
    万达国际: 'タルタリヤ国際',
    神鹤万心: '神鶴万心',
    '雷神绫人 · 常规': '雷電綾人 · 通常',
    '雷神绫人 · 三精通': '雷電綾人 · 熟知3部位',
    刻菲激化: '刻晴フィッシュル激化',
    奥黛塔星扩散: 'オデッタ星拡散',
    冰主星超导: '氷主人公 星超電導',
    菲林斯月感电: 'フリンズ月感電',
    兹白月结晶: 'ズバイ月結晶',
    菈乌玛月绽放: 'ラウマ月開花',
    菲谢尔双魔导: 'フィッシュル 2魔導',
    杜林双形态: 'ドゥリン双形態',
  },
}

export function localizePreset(name: string, locale: Locale = getLocale()): string {
  return presetMap[locale]?.[name] ?? name
}

const techniqueMap: Record<Locale, Record<string, string>> = {
  'zh-CN': {},
  en: {
    'mavuika.standard': 'Standard · Continuous Spin',
    'mavuika.doubleDash': 'Advanced · Double Dash (Approx.)',
    'skirk.standard': 'Standard · Normal String',
    'skirk.chargeCancel': 'Advanced · 2N Dash + Charged Rift',
    'skirk.fiveThree': 'Advanced · 5N Dash + 3N Charged Dash',
  },
  ko: {
    'mavuika.standard': '기본 · 연속 회전',
    'mavuika.doubleDash': '고급 · 더블 대시 (근사)',
    'skirk.standard': '기본 · 평타 연격',
    'skirk.chargeCancel': '고급 · 2평 대시 + 강공 균열',
    'skirk.fiveThree': '고급 · 5평 대시 + 3평 강공 대시',
  },
  ja: {
    'mavuika.standard': '通常 · 連続回転',
    'mavuika.doubleDash': '上級 · 2ダッシュ（近似）',
    'skirk.standard': '通常 · 通常連撃',
    'skirk.chargeCancel': '上級 · 2段ダッシュ＋重撃回収',
    'skirk.fiveThree': '上級 · 5段ダッシュ＋3段重撃',
  },
}

export function localizeTechnique(
  charId: string,
  techKey: string,
  fallback: string,
  locale: Locale = getLocale(),
): string {
  return techniqueMap[locale]?.[`${charId}.${techKey}`] ?? fallback
}

const tierMap: Record<Locale, Record<string, string>> = {
  'zh-CN': {},
  en: {
    kqms20: 'All C0 · KQMS 20 rolls',
    grad24: 'All C0 · Well-built 24 rolls',
    c2_30: 'All C2 · Min-max 30 rolls',
    c6_30: 'All C6 · Crowned 30 rolls',
  },
  ko: {
    kqms20: '전체 명함 · KQMS 20유효',
    grad24: '전체 명함 · 준종결 24유효',
    c2_30: '전체 2돌 · 종결 30유효',
    c6_30: '전체 6돌 · 풀특성 30유효',
  },
  ja: {
    kqms20: '全員無凸 · KQMS 20有効',
    grad24: '全員無凸 · 準厳選 24有効',
    c2_30: '全員2凸 · 厳選 30有効',
    c6_30: '全員完凸 · 王冠 30有効',
  },
}

export function localizeTier(id: string, fallback: string, locale: Locale = getLocale()): string {
  return tierMap[locale]?.[id] ?? fallback
}

export function LanguageSwitcher({
  className = '',
  compact = false,
  variant = 'button',
}: {
  className?: string
  compact?: boolean
  variant?: 'button' | 'nav'
}) {
  const [locale, updateLocale] = useLocale()
  const t = useT()
  const current = LOCALES.find((l) => l.code === locale) ?? LOCALES[0]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'nav' ? (
          <button
            type="button"
            aria-label={t('lang.switch')}
            title={`${t('lang.label')}: ${current.label}`}
            className={className}
          >
            <Globe />
            {!compact && <span>{current.short}</span>}
          </button>
        ) : (
          <Button
            variant="ghost"
            size={compact ? 'icon-sm' : 'sm'}
            aria-label={t('lang.switch')}
            title={`${t('lang.label')}: ${current.label}`}
            className={className}
          >
            <Globe className="size-4" />
            {!compact && <span className="hidden sm:inline text-xs font-medium">{current.short}</span>}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-32">
        {LOCALES.map((item) => (
          <DropdownMenuItem key={item.code} onSelect={() => updateLocale(item.code)}>
            <span className="flex-1">{item.label}</span>
            {item.code === locale && <Check className="size-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
