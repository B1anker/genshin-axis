import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRuntime } from './lib/node/axis.ts'
import { wasmRuntime } from './lib/node/wasm.ts'
import { startAppServer } from './server/app.ts'
import { isWasmOnly, optionsFromFlags } from './server/options.ts'

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = (name: string) => process.argv.includes('--' + name)
  const options = optionsFromFlags(flag)
  // Fail at startup rather than on the first simulation.
  if (isWasmOnly(options)) wasmRuntime({})
  else verifyRuntime(options)
  const { hostname, port } = startAppServer(options)
  console.log('原轴 http://' + hostname + ':' + port)
}
