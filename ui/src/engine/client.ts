/** What the calculator needs from an engine, wherever it runs. */
export interface EngineClient {
  panel(input: unknown, signal: AbortSignal): Promise<any>
  simulate(input: unknown, signal: AbortSignal, onProgress?: (progress: any) => void): Promise<any>
}
