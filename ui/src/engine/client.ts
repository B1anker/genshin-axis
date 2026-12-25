import type { ScriptRequest } from '@lib/simulation/fixed-script.ts'

/** What the calculator needs from an engine, wherever it runs. */
export interface EngineClient {
  panel(input: unknown, signal: AbortSignal): Promise<any>
  /** Runs one given script on a team instead of searching for one. */
  evaluate(request: ScriptRequest, signal: AbortSignal): Promise<any>
  simulate(input: unknown, signal: AbortSignal, onProgress?: (progress: any) => void): Promise<any>
}
