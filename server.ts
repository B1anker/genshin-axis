import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRuntime } from './lib/node/axis.ts'
import { rustWasmRuntime, wasmRuntime } from './lib/node/wasm.ts'
import { createAppServer, defaultHost, defaultPort } from './server/app.ts'
import { isWasmOnly } from './server/options.ts'

export { createAppServer }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = (name: string) => process.argv.includes('--' + name)
  const split = flag('wasm-split')
    ? (await import('./scripts/wasm-parts.ts')).buildWasmParts({ compact: flag('compact') })
    : undefined
  const options = { wasmOnly: flag('wasm'), wasmRust: flag('wasm-rust'), split }
  if (split) console.log('Axis WASM core Brotli', split.parts.get('core').br.length, 'bytes')
  // Fail at startup rather than on the first simulation.
  if (options.wasmRust) rustWasmRuntime({})
  else if (isWasmOnly(options)) wasmRuntime({})
  else verifyRuntime()
  createAppServer(options).listen(defaultPort, defaultHost, () =>
    console.log('原轴 http://' + defaultHost + ':' + defaultPort),
  )
}
