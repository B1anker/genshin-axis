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
