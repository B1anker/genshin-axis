import type { Route } from '../http.ts'

const statusErrors: Record<number, string> = {
  400: 'UID 格式无效，请检查 9–10 位数字 UID。',
  404: '未找到该 UID，请确认区服与数字无误。',
  424: '游戏服务器维护中，Enka 暂不可用。',
  429: 'Enka 请求过于频繁，请稍后再试。',
  500: 'Enka 服务暂时异常，可改用离线粘贴 JSON。',
  503: 'Enka 服务维护中，可改用离线粘贴 JSON。',
}

/** Enka asks clients to honour the ttl it returns, so keep recent players. */
function createEnkaClient() {
  const cache = new Map<string, { data: any; expires: number }>()
  return async function fetchPlayer(uid: string, signal: AbortSignal) {
    const cached = cache.get(uid)
    if (cached && cached.expires > Date.now()) return cached.data
    const res = await fetch(`https://enka.network/api/uid/${uid}`, {
      redirect: 'error',
      headers: { 'User-Agent': 'teyvat-dps-lab/0.1 (local)' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    })
    if (!res.ok) {
      throw Object.assign(Error(statusErrors[res.status] ?? `Enka 返回状态 ${res.status}`), {
        status: res.status === 404 || res.status === 400 ? res.status : 502,
      })
    }
    const data: any = await res.json()
    const ttl = Math.max(30, Math.min(600, Number(data.ttl) || 60))
    cache.set(uid, { data, expires: Date.now() + ttl * 1000 })
    if (cache.size > 16) cache.delete(cache.keys().next().value!)
    return data
  }
}

/** Import a player's showcase by UID. */
export function enkaRoutes(): Route[] {
  const fetchPlayer = createEnkaClient()
  return [
    async ({ path, url, respond, clientSignal }) => {
      if (path !== '/import/enka') return false
      const uid = (url.searchParams.get('uid') ?? '').trim()
      if (!/^\d{9,10}$/.test(uid)) return respond(400, { error: '请输入 9–10 位数字 UID。' })
      const signal = clientSignal()
      try {
        respond(200, await fetchPlayer(uid, signal))
      } catch (e) {
        if (signal.aborted) return
        const error =
          e.name === 'TimeoutError'
            ? '连接 Enka 超时，请检查网络或改用离线粘贴 JSON。'
            : e.message || '无法连接 Enka，可改用离线粘贴 JSON。'
        respond(e.status || 502, { error })
      }
    },
  ]
}
