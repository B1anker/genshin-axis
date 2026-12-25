import type { RuntimeOptions } from '../lib/node/axis.ts'
import type { WasmParts } from '../lib/node/wasm.ts'

export interface ServerOptions extends RuntimeOptions {
  /** Serve the page and the WASM engine only; the browser runs every simulation. */
  wasmOnly?: boolean
  wasmRust?: boolean
  /** Load the engine per team instead of as a single file. */
  split?: WasmParts
}

export const isWasmOnly = ({ wasmOnly, wasmRust, split }: ServerOptions) => !!(split || wasmOnly || wasmRust)

/** Whether the page gets the Rust WASM. The Go one goes with a Go server, --wasm --go and the split build. */
export const servesRustWasm = (options: ServerOptions) =>
  !!options.wasmRust || (!isWasmOnly(options) && options.engine !== 'go')

/** Rust runs everything unless --go is given. The split build only exists for Go. */
export function optionsFromFlags(flag: (name: string) => boolean, split?: WasmParts): ServerOptions {
  const go = flag('go')
  return {
    engine: go ? 'go' : 'rust',
    wasmOnly: flag('wasm'),
    wasmRust: flag('wasm-rust') || (flag('wasm') && !go && !split),
    split,
  }
}
