import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { build } from 'vite-plus/pack'
import type { UserConfig } from 'vite-plus/pack'
import { afterEach, expect, it, vi } from 'vite-plus/test'

import { liangmi } from '../src/index.ts'
import { derivePack, packCli } from '../src/preset/pack.ts'
import { createTestProject } from './project-fixture.ts'

const workspace = join(import.meta.dirname, 'fixtures/workspace')

afterEach(() => {
  vi.unstubAllEnvs()
})

it('should derive pack config from lib and cli traits', () => {
  expect(derivePack(createTestProject({}))).toBeUndefined()
  expect(derivePack(createTestProject({ packageExports: './dist/index.mjs' }))).toMatchObject({
    exports: { bin: false },
    minify: false
  })
  expect(derivePack(createTestProject({ packageBin: true }))).toMatchObject({
    dts: false,
    minify: true
  })
})

it('should prefer declared traits over facts', () => {
  expect(
    derivePack(createTestProject({ packageExports: './dist/index.mjs' }, { lib: false }))
  ).toBeUndefined()
})

it('should prefer lib defaults for a project shipping both', () => {
  expect(
    derivePack(createTestProject({ packageExports: './dist/index.mjs', packageBin: true }))
  ).toStrictEqual({
    dts: { generator: 'tsgo' },
    exports: { bin: false },
    fixedExtension: true,
    minify: false,
    nodeProtocol: 'strip',
    platform: 'node'
  })
})

it('should merge pack defaults with each build and respect its entry', async () => {
  const config = await liangmi({
    pack: [{}, { dts: false, entry: ['src/cli.ts'] }, { entry: { worker: 'src/worker.ts' } }]
  })

  expect(config.pack).toMatchObject([
    { dts: { generator: 'tsgo' }, entry: ['src/index.ts'], exports: { bin: false } },
    { dts: false, entry: ['src/cli.ts'], exports: { bin: false } },
    { entry: { worker: 'src/worker.ts' }, exports: { bin: false } }
  ])
})

it('should use cli defaults when exports only expose package.json', () => {
  const project = createTestProject({
    packageExports: { './package.json': './package.json' },
    packageBin: true
  })

  expect(derivePack(project)).toStrictEqual(packCli)
})

it('should share one exports object between builds', async () => {
  const config = await liangmi({
    pack: [{ exports: { devExports: true } }, { entry: ['src/cli.ts'] }, { exports: false }]
  })
  const [library, cli, disabled] = config.pack as UserConfig[]

  expect(library.exports).toStrictEqual({ bin: false, devExports: true })
  expect(cli.exports).toBe(library.exports)
  expect(disabled.exports).toBe(false)
})

it('should allow opting in to bin generation', async () => {
  const config = await liangmi({ pack: { exports: { bin: true } } })

  expect(config.pack).toMatchObject({ exports: { bin: true } })
})

it.each([undefined, true, {}, { bin: undefined }])(
  'should keep bin generation off when exports is %o',
  async exports => {
    const single = await liangmi({ pack: { exports } })
    const multiple = await liangmi({ pack: [{ exports }, { exports }] })
    const [first, second] = multiple.pack as UserConfig[]

    expect((single.pack as UserConfig).exports).toStrictEqual({ bin: false })
    expect(first.exports).toStrictEqual({ bin: false })
    expect(second.exports).toBe(first.exports)
  }
)

it('should share options with builds that set empty exports', async () => {
  const config = await liangmi({ pack: [{ exports: {} }, { exports: { devExports: true } }] })
  const [first, second] = config.pack as UserConfig[]

  expect(first.exports).toStrictEqual({ bin: false, devExports: true })
  expect(second.exports).toBe(first.exports)
})

it.each([
  ['true', 'local-only'],
  ['false', 'ci-only'],
  ['false', false]
] as const)(
  'should not disable sibling exports when CI is %s and enabled is %s',
  async (ci, enabled) => {
    vi.stubEnv('CI', ci)

    const config = await liangmi({ pack: [{}, { exports: { enabled } }] })
    const [library, disabled] = config.pack as UserConfig[]

    expect(library.exports).toStrictEqual({ bin: false })
    expect(disabled.exports).toStrictEqual({ enabled })
  }
)

it('should share exports only between builds of the same package', async () => {
  const library = join(workspace, 'packages/lib')
  const config = await liangmi({
    pack: [
      { cwd: library, exports: { bin: true } },
      { cwd: join(library, 'src') },
      { cwd: join(workspace, 'packages/cli') }
    ]
  })
  const [first, samePackage, otherPackage] = config.pack as UserConfig[]

  expect(first.exports).toStrictEqual({ bin: true })
  expect(samePackage.exports).toBe(first.exports)
  expect(otherPackage.exports).toStrictEqual({ bin: false })
})

it('should leave conflicting exports options for tsdown to report', async () => {
  const config = await liangmi({
    pack: [{ exports: { legacy: true } }, { exports: { devExports: true } }]
  })

  expect(config.pack).toMatchObject([
    { exports: { bin: false, legacy: true } },
    { exports: { bin: false, devExports: true } }
  ])
})

it('should not leak changes of a resolved config into later ones', async () => {
  const first = await liangmi()
  Object.assign((first.pack as UserConfig).exports as object, { bin: true })
  Object.assign((first.pack as UserConfig).dts as object, { generator: 'oxc' })
  const second = await liangmi()

  expect(second.pack).toMatchObject({ dts: { generator: 'tsgo' }, exports: { bin: false } })
})

it('should preserve a hand-written bin in a real build', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vp-config-pack-'))
  const bin = { one: './bin/one.mjs', two: './bin/two.mjs', three: './bin/three.mjs' }

  try {
    await mkdir(join(directory, 'src'))
    await writeFile(join(directory, 'src/index.ts'), 'export const value = 1\n')
    await writeFile(join(directory, 'src/cli.ts'), '#!/usr/bin/env node\nconsole.log(1)\n')
    await writeFile(
      join(directory, 'package.json'),
      JSON.stringify({ name: 'fixture', type: 'module', exports: './old.mjs', bin })
    )

    const { pack } = await liangmi({
      pack: {
        config: false,
        cwd: directory,
        dts: false,
        entry: ['src/index.ts', 'src/cli.ts'],
        logLevel: 'silent'
      }
    })
    await build(pack as UserConfig)

    const packageJson = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
    expect(packageJson).toMatchObject({ bin, exports: { '.': './dist/index.mjs' } })
    expect(packageJson.bin).toStrictEqual(bin)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
