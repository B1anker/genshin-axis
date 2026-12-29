import { CalculatorApp } from '@/components/calculator/CalculatorApp'
import { mountPage } from '@/components/common/ErrorBoundary'
import { getLocale, loadGameText, translate } from '@/lib/i18n'
import { resetCalculator } from '@/lib/storage'
import { parseImport } from '@shared/team/importer.ts'
import { initial, type TeamState } from '@shared/team/settings.ts'
import '@/styles/shadcn.css'
import '@/styles/lab.css'
import '@/styles/rotation.css'
import '@/styles/motion.css'
import '@/styles/theme.css'
import '@/styles/hud.css'

/** The team behind one of the video page's scripts, or null to start normally. */
async function loadVideoTeam(id: string, db: any): Promise<TeamState | null> {
  try {
    const res = await fetch(`/video-${id}.txt`)
    const text = res.ok ? await res.text() : ''
    if (!text) return null
    const { characters, options } = parseImport(text, db)
    if (characters.length !== 4) return null
    const base = initial(db)
    return {
      ...base,
      team: characters.map((c) => c.build),
      duration: options?.duration ?? base.duration,
      empty: options?.empty ?? base.empty,
      enemy: { ...base.enemy, level: options?.enemyLevel ?? base.enemy.level },
    }
  } catch {
    return null
  }
}

async function boot() {
  const json = (path: string) => fetch(path).then((r) => r.json())
  const [db, recording, runtime] = await Promise.all([
    json('/catalog.json?calculator'),
    json('/recording-team.json'),
    json('/runtime.json').catch(() => null),
    loadGameText(getLocale()),
  ])
  const query = new URLSearchParams(location.search)
  const wasm = runtime?.mode === 'wasm' || query.get('engine') === 'wasm'
  const root = document.getElementById('root')
  if (!runtime || runtime.error || (wasm && !runtime.wasm)) {
    root.textContent = runtime?.error || translate(getLocale(), wasm ? 'boot.wasmUnavailable' : 'boot.runtimeError')
    return
  }
  const video = query.get('video')
  const videoTeam = /^(ice|danica|swirl)$/.test(video) ? await loadVideoTeam(video, db) : null
  mountPage(
    <CalculatorApp db={db} recording={recording} videoTeam={videoTeam} runtime={runtime} wasm={wasm} />,
    resetCalculator,
  )
}

boot().catch((e) => {
  console.error(e)
  document.getElementById('root').textContent = translate(getLocale(), 'boot.loadFailed')
})
