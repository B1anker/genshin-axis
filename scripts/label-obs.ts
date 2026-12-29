import { fileURLToPath } from 'node:url'
import { resolveRecordingPython } from './recording/python.ts'

const scanner = fileURLToPath(new URL('./recording/ml/scan_v4.py', import.meta.url))
const child = Bun.spawn([resolveRecordingPython(), scanner, ...process.argv.slice(2)], {
  stdout: 'inherit',
  stderr: 'inherit',
})
process.exitCode = await child.exited
