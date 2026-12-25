import type { WasmRuntime } from '@lib/simulation/runtime.ts'
import type { EngineClient } from './client'
import { teamParts } from './wasm-parts.ts'
import { getLocale, translate } from '../lib/i18n/core'
import '../lib/locales/audit'

type Job = 'panel' | 'simulate' | 'evaluate'
type Pending = {
  request: { id: number; job: Job; input: unknown; runtime: WasmRuntime }
  progress?: (data: any) => void
  finish: (error?: Error, result?: any) => void
}
type Session = { key: string; worker?: Worker; pending: Map<number, Pending> }

const spawnWorker = () => new Worker(new URL('./axis-worker.ts', import.meta.url), { type: 'module' })

/** Runs simulations in this browser, one worker per loaded engine. */
export function createWasmClient(runtime: WasmRuntime, spawn = spawnWorker): EngineClient {
  let nextId = 0
  let current: Session | undefined
  const sessions = new Map<string, Session>()

  function stop(session: Session, error?: Error) {
    session.worker?.terminate()
    session.worker = undefined
    if (error) for (const task of session.pending.values()) task.finish(error)
  }

  // Keep only the most recent module warm. A preview with different gear
  // must not evict a worker still running a search for the original team.
  function retire(session?: Session) {
    if (session && session !== current && !session.pending.size) {
      stop(session)
      sessions.delete(session.key)
    }
  }

  function select(input: unknown) {
    const teamInput = (input as any)?.input ?? input
    const key = runtime.split ? JSON.stringify(teamParts(teamInput)) : ''
    if (current?.key !== key) {
      const previous = current
      current = sessions.get(key) ?? { key, pending: new Map() }
      sessions.set(key, current)
      retire(previous)
    }
    return current
  }

  function start(session: Session) {
    const w = spawn()
    w.onmessage = ({ data }) => {
      if (w !== session.worker) return
      if (data.fatal) return stop(session, Error(data.fatal))
      const task = session.pending.get(data.id)
      if (data.progress) task?.progress?.(data.progress)
      else task?.finish(data.error ? Error(data.error) : undefined, data.result)
    }
    w.onmessageerror = () => {
      if (w === session.worker) stop(session, Error(translate(getLocale(), 'engine.client.readResultFailed')))
    }
    w.onerror = (event) => {
      if (w === session.worker)
        stop(session, Error(event.message || translate(getLocale(), 'engine.client.startFailed')))
    }
    return w
  }

  function request(job: Job, input: unknown, signal: AbortSignal, progress?: Pending['progress']) {
    return new Promise<any>((resolve, reject) => {
      signal.throwIfAborted()
      const session = select(input)
      session.worker ??= start(session)
      const id = ++nextId
      function finish(error?: Error, result?: any) {
        signal.removeEventListener('abort', cancel)
        session.pending.delete(id)
        retire(session)
        if (error) reject(error)
        else resolve(result)
      }
      function cancel() {
        finish(signal.reason)
        // A synchronous Go call can't receive a cancel message mid-batch.
        // Preserve any independent panel requests across a worker restart.
        if (job === 'simulate' || job === 'evaluate') {
          stop(session)
          try {
            for (const task of session.pending.values()) (session.worker ??= start(session)).postMessage(task.request)
          } catch (err) {
            stop(session, err)
          }
        }
      }
      const request = { id, job, input, runtime }
      session.worker.postMessage(request)
      session.pending.set(id, { request, progress, finish })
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
