import { getLocale, translate } from '../lib/i18n/core'
import type { EngineClient } from './client'

async function post(path: string, input: unknown, signal: AbortSignal) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

async function simulate(input: unknown, signal: AbortSignal, onProgress?: (progress: any) => void) {
  const response = await fetch('/simulate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify(input),
    signal,
  })
  const ct = response.headers.get('content-type') || ''
  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw Error(err.error || translate(getLocale(), 'app.reqFailed', { status: response.status }))
  }
  if (!ct.includes('text/event-stream') || !response.body) {
    return response.json()
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResult = null
  let streamError = null

  const processChunk = (rawEvent) => {
    const lines = rawEvent.split('\n')
    let eventName = 'message'
    const dataLines = []
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
    }
    if (!dataLines.length) return
    const payload = JSON.parse(dataLines.join('\n'))
    if (eventName === 'progress') onProgress?.(payload)
    else if (eventName === 'done') finalResult = payload
    else if (eventName === 'error') streamError = payload.error || translate(getLocale(), 'app.simFailed')
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let sep
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      if (chunk.trim()) processChunk(chunk)
    }
  }
  if (buffer.trim()) processChunk(buffer)
  if (streamError) throw Error(streamError)
  if (!finalResult) throw Error(translate(getLocale(), 'app.streamEnded'))
  return finalResult
}

/** Runs simulations on the local server's native engine. */
export const httpClient: EngineClient = {
  panel: (input, signal) => post('/panel', input, signal),
  evaluate: (request, signal) => post('/evaluate', request, signal),
  simulate,
}
