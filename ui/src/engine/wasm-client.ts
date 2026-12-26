import type { WasmRuntime } from '@lib/simulation/runtime.ts'
import type { EngineClient } from './client'
import { getLocale, translate } from '../lib/i18n/core'
import '../lib/locales/audit'

type Job = 'panel' | 'simulate' | 'evaluate'
type Pending = {
  request: { id: number; job: Job; input: unknown; runtime: WasmRuntime }
  progress?: (data: any) => void
  finish: (error?: Error, result?: any) => void
}

const spawnWorker = () => new Worker(new URL('./axis-worker.ts', import.meta.url), { type: 'module' })

/** Runs simulations in this browser using one shared Rust WASM worker. */
export function createWasmClient(runtime: WasmRuntime, spawn = spawnWorker): EngineClient {
  let nextId = 0
  let worker: Worker | undefined
  const pending = new Map<number, Pending>()

  function stop(error?: Error) {
    worker?.terminate()
    worker = undefined
    if (error) for (const task of pending.values()) task.finish(error)
  }

  function start() {
    const w = spawn()
    w.onmessage = ({ data }) => {
      if (w !== worker) return
      if (data.fatal) return stop(Error(data.fatal))
      const task = pending.get(data.id)
      if (data.progress) task?.progress?.(data.progress)
      else task?.finish(data.error ? Error(data.error) : undefined, data.result)
    }
    w.onmessageerror = () => {
      if (w === worker) stop(Error(translate(getLocale(), 'engine.client.readResultFailed')))
    }
    w.onerror = (event) => {
      if (w === worker) stop(Error(event.message || translate(getLocale(), 'engine.client.startFailed')))
    }
    return w
  }

  function request(job: Job, input: unknown, signal: AbortSignal, progress?: Pending['progress']) {
    return new Promise<any>((resolve, reject) => {
      signal.throwIfAborted()
      worker ??= start()
      const id = ++nextId
      function finish(error?: Error, result?: any) {
        signal.removeEventListener('abort', cancel)
        pending.delete(id)
        if (error) reject(error)
        else resolve(result)
      }
      function cancel() {
        finish(signal.reason)
        // A synchronous WASM call can't receive a cancel message mid-batch.
        // Preserve any independent panel requests across a worker restart.
        if (job === 'simulate' || job === 'evaluate') {
          stop()
          try {
            for (const task of pending.values()) (worker ??= start()).postMessage(task.request)
          } catch (err: any) {
            stop(err)
          }
        }
      }
      const req = { id, job, input, runtime }
      worker.postMessage(req)
      pending.set(id, { request: req, progress, finish })
      signal.addEventListener('abort', cancel, { once: true })
    })
  }

  return {
    panel: (input: unknown, signal: AbortSignal) => request('panel', input, signal),
    simulate: (input: unknown, signal: AbortSignal, progress?: Pending['progress']) =>
      request('simulate', input, signal, progress),
    evaluate: (payload: unknown, signal: AbortSignal) => request('evaluate', payload, signal),
  }
}
