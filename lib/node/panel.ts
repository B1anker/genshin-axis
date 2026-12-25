import { prepare } from '../config.ts'
import { nativeRunner } from './engine.ts'
import { verifyRuntime, type RuntimeOptions } from './axis.ts'
import { initialPanelWith } from '../simulation/panel.ts'

export async function initialPanel(input: any, signal?: AbortSignal, runtimeOpts?: RuntimeOptions) {
  const runtime = verifyRuntime(runtimeOpts)
  return initialPanelWith(runtime, nativeRunner(runtime, signal), input, signal)
}

// Identical panels share a child process, but each HTTP request owns its
// cancellation. A disconnected client must not cancel another client's panel.
export function createPanelCache(runtimeOpts: RuntimeOptions, compute = initialPanel) {
  type Panel = Awaited<ReturnType<typeof initialPanel>>
  type Job = { controller: AbortController; clients: number; result: Promise<Panel> }
  const cache = new Map<string, Panel>()
  const pending = new Map<string, Job>()

  return async function cachedPanel(input: any, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const { base } = prepare(input)
    const { buildId } = verifyRuntime(runtimeOpts)
    const key = JSON.stringify([buildId, base])
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit
    }
    let job = pending.get(key)
    if (!job) {
      const controller = new AbortController()
      const result = compute(input, controller.signal, runtimeOpts)
        .then((panel) => {
          controller.signal.throwIfAborted()
          cache.set(key, panel)
          if (cache.size > 32) cache.delete(cache.keys().next().value!)
          return panel
        })
        .finally(() => {
          if (pending.get(key)?.controller === controller) pending.delete(key)
        })
      job = { controller, clients: 0, result }
      pending.set(key, job)
    }
    job.clients++
    return new Promise<Panel>((resolve, reject) => {
      function cancel() {
        reject(signal.reason)
        if (--job.clients === 0 && pending.get(key) === job) {
          pending.delete(key)
          job.controller.abort()
        }
      }
      signal?.addEventListener('abort', cancel, { once: true })
      job.result.then(resolve, reject).finally(() => signal?.removeEventListener('abort', cancel))
    })
  }
}
