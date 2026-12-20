import type { UserConfig } from 'vite-plus/pack'
import { expect, it } from 'vite-plus/test'

import { liangmi } from '../src/index.ts'
import { derivePack, packCli } from '../src/preset/pack.ts'
import { createTestProject } from './project-fixture.ts'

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
