import type { RuntimeOptions } from '../lib/node/axis.ts'

export interface ServerOptions extends RuntimeOptions {
  /** Serve the page and the WASM engine only; the browser runs every simulation. */
  wasmOnly?: boolean
}

export const isWasmOnly = ({ wasmOnly }: ServerOptions) => !!wasmOnly

export function optionsFromFlags(flag: (name: string) => boolean): ServerOptions {
  return {
    wasmOnly: flag('wasm') || flag('wasm-rust'),
  }
}
