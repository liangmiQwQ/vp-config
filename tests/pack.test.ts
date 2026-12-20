import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

import { buildWithConfigs, resolveUserConfig } from 'vite-plus/pack'
import type { PackUserConfig } from 'vite-plus/pack'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

import { liangmi } from '../src/index.ts'
import { keepBin } from '../src/preset/keep-bin.ts'
import { derivePack, packCli } from '../src/preset/pack.ts'
import type { PackageJson } from '../src/project/facts/manifest.ts'
import { createTestProject } from './project-fixture.ts'

const handWrittenBin = { one: './bin/one.mjs', two: './bin/two.mjs' }
const generatedBin = { fixture: './dist/cli.mjs' }
let directory: string

beforeEach(async () => {
  // The temporary directory is a symlink on macOS, but tsdown matches `bin` with real paths.
  const temporary = await realpath(tmpdir())
  directory = await mkdtemp(join(temporary, 'vp-config-pack-'))
  await createPackage(directory)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})

it('should derive pack config from lib and cli traits', () => {
  expect(derivePack(createTestProject({}))).toBeUndefined()
  expect(derivePack(createTestProject({ packageExports: './dist/index.mjs' }))).toMatchObject({
    exports: true,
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
    exports: true,
    fixedExtension: true,
    minify: false,
    nodeProtocol: 'strip',
    platform: 'node',
    plugins: [keepBin]
  })
})

it('should merge pack defaults with each build and respect its entry', async () => {
  const config = await liangmi({
    pack: [{}, { dts: false, entry: ['src/cli.ts'] }, { entry: { worker: 'src/worker.ts' } }]
  })

  expect(config.pack).toMatchObject([
    { dts: { generator: 'tsgo' }, entry: ['src/index.ts'], exports: true },
    { dts: false, entry: ['src/cli.ts'], exports: true },
    { entry: { worker: 'src/worker.ts' }, exports: true }
  ])
})

it('should use cli defaults when exports only expose package.json', () => {
  const project = createTestProject({
    packageExports: { './package.json': './package.json' },
    packageBin: true
  })

  expect(derivePack(project)).toStrictEqual(packCli)
})

it.each<PackUserConfig>([
  {},
  { exports: true },
  { exports: {} },
  { exports: { bin: undefined } },
  { exports: { legacy: true } },
  { format: { esm: { exports: true } } },
  { format: { esm: {}, cjs: { exports: {} } } }
])('should generate exports and keep the hand-written bin with %j', async config => {
  await pack(config)

  const { bin, exports } = await readPackage(directory)
  expect(bin).toStrictEqual(handWrittenBin)
  expect(exports).toHaveProperty(['./cli'])
})

it.each<PackUserConfig>([
  { exports: { bin: true } },
  { exports: { bin: './src/cli.ts' } },
  { format: { esm: { exports: { bin: true } } } }
])('should generate bin when opting in with %j', async config => {
  await pack(config)

  expect(await readPackage(directory)).toMatchObject({ bin: generatedBin })
})

it('should apply the options of one build to the whole package', async () => {
  await pack([{ exports: { packageJson: false } }, { exports: {} }, { exports: false }, {}])

  const { bin, exports } = await readPackage(directory)
  expect(bin).toStrictEqual(handWrittenBin)
  expect(exports).toStrictEqual({ '.': './dist/index.mjs', './cli': './dist/cli.mjs' })
})

it('should accept one options object used by several builds', async () => {
  const exports = { packageJson: false }
  await pack([{ exports }, { exports }])

  expect((await readPackage(directory)).bin).toStrictEqual(handWrittenBin)
})

it('should leave conflicting exports options for tsdown to report', async () => {
  await expect(
    pack([{ exports: { legacy: true } }, { exports: { packageJson: false } }])
  ).rejects.toThrow('Conflicting exports options')
})

it.each([
  ['true', 'ci-only', true],
  ['true', 'local-only', false],
  ['false', 'ci-only', false],
  ['false', 'local-only', true]
] as const)('should respect CI=%s when exports is %s', async (ci, exports, enabled) => {
  const builds = await loadBuilds({ exports })
  // Tsdown reads it when building, not when the config is loaded.
  vi.stubEnv('CI', ci)
  await build(builds)

  const packageJson = await readPackage(directory)
  expect(packageJson.bin).toStrictEqual(handWrittenBin)
  expect(packageJson.exports !== './old.mjs').toBe(enabled)
})

it('should not share options with other packages', async () => {
  const other = join(directory, 'other')
  await createPackage(other)
  await pack([{ exports: { bin: true } }, { cwd: other }])

  expect((await readPackage(directory)).bin).toStrictEqual(generatedBin)
  expect((await readPackage(other)).bin).toStrictEqual(handWrittenBin)
})

it('should resolve bin from the build which sets it', async () => {
  const slow = { name: 'slow', buildStart: () => setTimeout(300) }
  await pack([
    { exports: { bin: './src/cli.ts' }, plugins: [slow] },
    { cwd: join(directory, 'src'), entry: ['./index.ts'], outDir: '../dist/nested' }
  ])

  expect((await readPackage(directory)).bin).toStrictEqual(generatedBin)
})

async function pack(config: PackUserConfig | PackUserConfig[]): Promise<void> {
  await build(await loadBuilds(config))
}

async function loadBuilds(config: PackUserConfig | PackUserConfig[]): Promise<PackUserConfig[]> {
  const resolved = await liangmi({ pack: [config].flat().map(createBuild) })

  return [resolved.pack ?? []].flat()
}

function createBuild(options: PackUserConfig): PackUserConfig {
  return {
    cwd: directory,
    dts: false,
    entry: ['src/index.ts', 'src/cli.ts'],
    logLevel: 'silent',
    ...options
  }
}

// The same steps as `vp pack`.
async function build(builds: PackUserConfig[]): Promise<void> {
  const configs = await Promise.all(
    builds.map(config => resolveUserConfig(config, { logLevel: 'silent' }, new Set()))
  )

  await buildWithConfigs(configs.flat(), new Set(), () =>
    Promise.reject(new Error('Unexpected rebuild'))
  )
}

async function createPackage(path: string): Promise<void> {
  const manifest = {
    name: 'fixture',
    type: 'module',
    exports: './old.mjs',
    bin: handWrittenBin
  }

  await mkdir(join(path, 'src'), { recursive: true })
  await writeFile(join(path, 'src/index.ts'), 'export const value = 1\n')
  await writeFile(join(path, 'src/cli.ts'), '#!/usr/bin/env node\nconsole.log(1)\n')
  await writeFile(join(path, 'package.json'), JSON.stringify(manifest))
}

async function readPackage(path: string): Promise<PackageJson> {
  return JSON.parse(await readFile(join(path, 'package.json'), 'utf8')) as PackageJson
}
