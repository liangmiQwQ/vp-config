import { join, posix } from 'node:path'

import type { ConfigEnv } from 'vite-plus'
import { afterEach, expect, it, vi } from 'vite-plus/test'

import { liangmi } from '../src/index.ts'

const workspace = join(import.meta.dirname, 'fixtures/workspace')

// Tests are not loaded from a vite.config.ts, so the entry falls back to the working directory.
function useWorkingDirectory(directory: string): void {
  vi.spyOn(process, 'cwd').mockReturnValue(directory)
}

afterEach(() => {
  vi.restoreAllMocks()
})

it('should emit every part for a single-package repo', async () => {
  const config = await liangmi({ fmt: { semi: true } })

  expect(config.fmt).toMatchObject({ semi: true, singleQuote: true })
  expect(config.lint?.overrides).toContainEqual(expect.objectContaining({ env: { node: true } }))
  expect(config.pack).toMatchObject({ entry: ['src/index.ts'], exports: { bin: false } })
  expect(config.test).toMatchObject({ environment: 'node' })
  expect(config.staged).toMatchObject({ '*': 'vp check --fix' })
  expect(config.run?.tasks).toHaveProperty('ccheck')
})

it('should keep CLI defaults when only package.json is exported', async () => {
  useWorkingDirectory(join(workspace, 'packages/cli'))
  const { pack } = await liangmi()

  expect(pack).toMatchObject({ minify: true, dts: false })
  expect(pack).not.toHaveProperty('exports')
})

it('should merge preset with promise config', async () => {
  const config = await liangmi(Promise.resolve({ pack: { minify: true } }))

  expect(config.pack).toMatchObject({ exports: { bin: false }, minify: true })
})

it('should merge preset with function config after Vite+ provides env', async () => {
  const config = await liangmi((env: ConfigEnv) => ({ fmt: { semi: env.mode === 'test' } }))
  const env = { command: 'serve', mode: 'test' } as ConfigEnv

  expect(config).toBeTypeOf('function')
  await expect(config(env)).resolves.toMatchObject({
    fmt: { semi: true },
    staged: { '*': 'vp check --fix' }
  })
})

it('should resolve the config when Vite+ calls the exported entry with env', async () => {
  const config = liangmi({ fmt: { semi: true } })
  const env = { command: 'build', mode: 'production' } as ConfigEnv

  await expect(config(env)).resolves.toMatchObject({ fmt: { semi: true, singleQuote: true } })
})

it('should load only selected parts', async () => {
  const config = await liangmi({ staged: { '*': 'vp test' } }).only(['fmt'])

  expect(config.fmt).toMatchObject({ semi: false })
  expect(config.staged).toStrictEqual({ '*': 'vp test' })
  expect(config).not.toHaveProperty('lint')
  expect(config).not.toHaveProperty('pack')
})

it('should exclude selected parts', async () => {
  const config = await liangmi().exclude(['staged', 'pack'])

  expect(config).not.toHaveProperty('staged')
  expect(config).not.toHaveProperty('pack')
  expect(config).toHaveProperty('lint')
})

it('should apply declared project traits', async () => {
  const config = await liangmi().option([{ path: '.', node: false, browser: true }])

  expect(config.lint?.overrides).toContainEqual(expect.objectContaining({ env: { browser: true } }))
  expect(config.test).toBeUndefined()
})

it.each([false, true])(
  'should resolve React Compiler rules with declarations: %s',
  async override => {
    useWorkingDirectory(workspace)
    const config = await liangmi().option(
      override
        ? [
            { path: 'packages/lib', reactCompiler: false },
            { path: 'packages/cli', reactCompiler: true }
          ]
        : []
    )
    const overrides = config.lint?.overrides ?? []
    for (const [path, severity] of [
      ['packages/lib', override ? 'error' : 'off'],
      ['packages/cli', override ? 'off' : 'error']
    ] as const) {
      const rules = Object.assign(
        {},
        ...overrides.filter(item => item.files.includes(`${path}/**`)).map(item => item.rules)
      )
      expect(rules).toMatchObject({
        'react-perf/jsx-no-jsx-as-prop': 'off',
        'react-perf/jsx-no-new-array-as-prop': severity,
        'react-perf/jsx-no-new-object-as-prop': severity,
        'react-perf/jsx-no-new-function-as-prop': 'off',
        'react/jsx-no-constructed-context-values': severity,
        'react/no-object-type-as-default-prop': severity,
        'react/rules-of-hooks': 'error'
      })
    }
  }
)

it('should apply user lint config objects after the preset', async () => {
  const config = await liangmi({ lint: [{ rules: { curly: 'off' } }] })

  expect(config.lint?.overrides?.at(-1)).toMatchObject({ rules: { curly: 'off' } })
})

it('should change the preset lint config with composer methods', async () => {
  const config = await liangmi()
    .override('liangmi/options', { options: { typeCheck: false } })
    .remove('liangmi/style')
    .remove('liangmi/config-file')
  const overrides = config.lint?.overrides ?? []

  expect(config.lint?.options).toMatchObject({ typeAware: true, typeCheck: false })
  expect(overrides).not.toContainEqual(
    expect.objectContaining({ rules: expect.objectContaining({ curly: 'warn' }) })
  )
  expect(overrides).not.toContainEqual(expect.objectContaining({ files: ['**/*.config.ts'] }))
})

it('should emit workspace parts at the workspace root', async () => {
  useWorkingDirectory(workspace)

  const config = await liangmi()

  expect(config.lint?.overrides).toContainEqual(expect.objectContaining({ files: ['apps/web/**'] }))
  expect(config).toHaveProperty('staged')
  expect(config).toHaveProperty('run')
  expect(config).not.toHaveProperty('pack')
  expect(config).not.toHaveProperty('test')
})

it('should ignore package bin wrappers and lint nested source directories', async () => {
  useWorkingDirectory(workspace)
  const { lint } = await liangmi()
  const ignored = (path: string) =>
    lint?.ignorePatterns?.some(pattern => posix.matchesGlob(path, pattern))

  expect(ignored('/bin/start.js')).toBe(true)
  expect(ignored('/packages/cli/bin/start.js')).toBe(true)
  expect(ignored('/packages/cli/src/bin/start.js')).toBe(false)
})

it('should emit project parts for a workspace member', async () => {
  useWorkingDirectory(join(workspace, 'apps/web'))

  const config = await liangmi()

  expect(config.test).toStrictEqual({ environment: 'happy-dom' })
  expect(config).toHaveProperty('run')
  expect(config).not.toHaveProperty('lint')
  expect(config).not.toHaveProperty('fmt')
  expect(config).not.toHaveProperty('staged')
})

it('should reject lint and fmt in a workspace member', async () => {
  useWorkingDirectory(join(workspace, 'packages/lib'))

  await expect(liangmi({ lint: [] })).rejects.toThrow(/`lint` in .* is ignored by Vite\+/u)
  await expect(liangmi().removeRules('curly')).rejects.toThrow(/`lint` in .* is ignored by Vite\+/u)
})

it('should apply traits declared by the root config in a workspace member', async () => {
  useWorkingDirectory(join(workspace, 'tools'))

  const config = await liangmi()

  expect(config.test).toStrictEqual({ environment: 'node' })
})

it('should reject `.option()` in a workspace member', () => {
  useWorkingDirectory(join(workspace, 'packages/lib'))

  expect(() => liangmi().option([{ path: 'packages/lib', node: true }])).toThrow(
    /only allowed in the workspace root config/u
  )
})
