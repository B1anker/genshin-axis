import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRuntime } from './lib/node/axis.ts'
import { wasmRuntime } from './lib/node/wasm.ts'
import { createAppServer, defaultHost, defaultPort } from './server/app.ts'
import { isWasmOnly, optionsFromFlags } from './server/options.ts'

export { createAppServer }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = (name: string) => process.argv.includes('--' + name)
  const options = optionsFromFlags(flag)
  // Fail at startup rather than on the first simulation.
  if (isWasmOnly(options)) wasmRuntime({})
  else verifyRuntime(options)
  createAppServer(options).listen(defaultPort, defaultHost, () =>
    console.log('原轴 http://' + defaultHost + ':' + defaultPort),
  )
}
