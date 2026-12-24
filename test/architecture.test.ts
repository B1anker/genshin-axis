import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { Glob } from 'bun'

const root = resolve(import.meta.dir, '..')
const sourceExists = (file: string) => /\.\w+$/.test(file) && existsSync(resolve(root, file))
const aliases = { '@lib/': 'lib/', '@shared/': 'shared/', '@/': 'ui/src/' }

/** Source files with the modules each one loads, as repo paths or package names. Types cost nothing at run time. */
const sources = new Map<string, string[]>()
for (const dir of ['shared', 'lib', 'server', 'ui/src']) {
  for (const file of new Glob(dir + '/**/*.{ts,tsx}').scanSync(root)) {
    const code = readFileSync(resolve(root, file), 'utf8')
    const imports = new Bun.Transpiler({ loader: file.endsWith('x') ? 'tsx' : 'ts' }).scanImports(code)
    sources.set(
      file,
      imports.map(({ path }) => resolveImport(file, path)),
    )
  }
}

function resolveImport(from: string, path: string) {
  const alias = Object.keys(aliases).find((prefix) => path.startsWith(prefix))
  if (!alias && !path.startsWith('.')) return path
  const base = alias ? aliases[alias] + path.slice(alias.length) : relative(root, resolve(root, dirname(from), path))
  const found = ['', '.ts', '.tsx', '/index.ts'].map((end) => base + end).find((file) => sourceExists(file))
  return found ?? base
}

// Vite replaces this module with a generated snapshot, so its file reads never reach the browser.
sources.set('lib/formula-data.ts', [])

/** Everything a file loads, directly or through others. */
function reach(entry: string, seen = new Set<string>()) {
  for (const next of sources.get(entry) ?? []) {
    if (seen.has(next)) continue
    seen.add(next)
    reach(next, seen)
  }
  return seen
}

const isNode = (path: string) => path.startsWith('node:') || path.startsWith('lib/node/')
/** Files in `from` that directly load something `banned`, listed as "file → module". */
const offenders = (from: (file: string) => boolean, banned: (path: string) => boolean) =>
  [...sources].flatMap(([file, imports]) =>
    from(file) ? imports.filter(banned).map((path) => `${file} → ${path}`) : [],
  )

test('shared code depends on nothing but itself', () => {
  expect(
    offenders(
      (file) => file.startsWith('shared/'),
      (path) => isNode(path) || /^(lib|server|ui)\//.test(path),
    ),
  ).toEqual([])
})

test('the simulation core runs without Node, the server or the interface', () => {
  expect(
    offenders(
      (file) => file.startsWith('lib/') && !file.startsWith('lib/node/'),
      (path) => isNode(path) || /^(server|ui)\//.test(path),
    ),
  ).toEqual([])
})

test('the interface never loads Node code', () => {
  const entries = [...sources.keys()].filter((file) => file.startsWith('ui/src/'))
  expect(entries.filter((file) => [...reach(file)].some(isNode))).toEqual([])
})

test('the engine workers do not bundle React', () => {
  const workers = [...sources.keys()].filter((file) => /^ui\/src\/engine\/.*worker\.ts$/.test(file))
  expect(workers.length).toBeGreaterThan(0)
  expect(workers.filter((file) => [...reach(file)].some((path) => /^react(-dom|-i18next)?(\/|$)/.test(path)))).toEqual(
    [],
  )
})

test('public holds only served files', () => {
  expect([...new Glob('public/**/*.{ts,tsx}').scanSync(root)]).toEqual([])
})

test('the interface renders text as text', () => {
  const raw = [...sources.keys()].filter((file) =>
    /dangerouslySetInnerHTML|\.innerHTML\s*=/.test(readFileSync(resolve(root, file), 'utf8')),
  )
  expect(raw).toEqual([])
})
