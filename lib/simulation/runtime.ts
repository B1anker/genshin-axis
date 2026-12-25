export interface SimulationRuntime {
  readonly engineId: 'axis'
  readonly mode: 'native' | 'wasm'
  readonly engine: string
  readonly version: string
  readonly buildId: string
  readonly sourceVersion: string
}

/** What a WASM build advertises about itself, shared by the server and the browser. */
export interface WasmRuntime extends SimulationRuntime {
  readonly mode: 'wasm'
  readonly abi?: 'go' | 'rust'
  readonly glueId: string
  split?: boolean
}

export type SimulationMode = 'batch' | 'panel' | 'sample' | 'replay'
export type SimulationRunner = (mode: SimulationMode, config: string, seed?: number | string) => Promise<any>

// Both transports return the raw Axis JSON. Keep validation and replay
// framing identical for the CLI, the HTTP API and the browser worker.
export async function simulateWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  mode: SimulationMode,
  config: string,
  seed?: number | string,
) {
  if (typeof seed === 'number' && !Number.isSafeInteger(seed)) throw Error('请使用十进制种子字符串')
  const result = await run(mode, config, seed)
  if ((result.version ?? result.sim_version) !== runtime.version) throw Error('模拟引擎版本已变化，请重启服务')
  if (mode === 'replay') {
    const { config, character_details, initial_character, target_details, seed, version, total_damage, dps, ...trace } =
      result
    return {
      config,
      character_details,
      initial_character,
      target_details,
      seed,
      version,
      total_damage,
      dps,
      logs: trace.logs,
      replay: trace,
    }
  }
  return result
}
