import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildWithConfigs, resolveUserConfig } from 'vite-plus/pack'
import type { PackUserConfig } from 'vite-plus/pack'
import { afterEach, beforeEach, expect, it } from 'vite-plus/test'

import { liangmi } from '../src/index.ts'
import { derivePack, packCli } from '../src/preset/pack.ts'
import type { PackageJson } from '../src/project/facts/manifest.ts'
import { createTestProject } from './project-fixture.ts'

const handWrittenBin = { one: './bin/one.mjs', two: './bin/two.mjs' }
let directory: string

beforeEach(async () => {
  // The temporary directory is a symlink on macOS, but tsdown matches `bin` with real paths.
  const temporary = await realpath(tmpdir())
  directory = await mkdtemp(join(temporary, 'vp-config-pack-'))
  await createPackage()
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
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

it.each<PackUserConfig | PackUserConfig[]>([
  {},
  { exports: {} },
  { exports: { bin: undefined } },
  { exports: { legacy: true } },
  { format: { esm: {}, cjs: {} } },
  [{ entry: ['src/index.ts'] }, { entry: ['src/cli.ts'] }],
  // Only one build can set options, `true` lets the others use them.
  { format: { esm: { exports: { legacy: true } }, cjs: { exports: true } } },
  [
    { entry: ['src/index.ts'], exports: { legacy: true } },
    { entry: ['src/cli.ts'], exports: true }
  ]
])('should generate exports and keep the hand-written bin with %j', async config => {
  await pack(config)

  const { bin, exports } = await readPackage()
  expect(bin).toStrictEqual(handWrittenBin)
  expect(exports).toHaveProperty(['./cli'])
})

it.each<PackUserConfig>([{ exports: { bin: true } }, { exports: { bin: './src/cli.ts' } }])(
  'should generate bin when opting in with %j',
  async config => {
    await pack(config)

    expect((await readPackage()).bin).toStrictEqual({ fixture: './dist/cli.mjs' })
  }
)

async function pack(config: PackUserConfig | PackUserConfig[]): Promise<void> {
  const { pack: builds = [] } = await liangmi({ pack: [config].flat().map(createBuild) })
  const configs = await Promise.all(
    [builds].flat().map(build => resolveUserConfig(build, { logLevel: 'silent' }, new Set()))
  )

  await buildWithConfigs(configs.flat(), new Set(), () =>
    Promise.reject(new Error('Unexpected rebuild'))
  )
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

async function createPackage(): Promise<void> {
  const manifest = {
    name: 'fixture',
    type: 'module',
    exports: './old.mjs',
    bin: handWrittenBin
  }

  await mkdir(join(directory, 'src'), { recursive: true })
  await writeFile(join(directory, 'src/index.ts'), 'export const value = 1\n')
  await writeFile(join(directory, 'src/cli.ts'), '#!/usr/bin/env node\nconsole.log(1)\n')
  await writeFile(join(directory, 'package.json'), JSON.stringify(manifest))
}

async function readPackage(): Promise<PackageJson> {
  return JSON.parse(await readFile(join(directory, 'package.json'), 'utf8')) as PackageJson
}
