// Selects preset config parts, and merges the user config on top of them part by part.

import type { UserConfig } from 'oxlint-flat-config/vite-plus'
import { mergeConfig } from 'vite-plus'
import type { PackUserConfig } from 'vite-plus/pack'

import type { ConfigPart, PresetConfig } from './preset/index.ts'

type ExportsOptions = Extract<NonNullable<PackUserConfig['exports']>, object>
type StagedObjectConfig = Extract<NonNullable<UserConfig['staged']>, Record<string, unknown>>

// Pick by explicit keys instead of mutating the preset object.
export function pickPresetConfig(
  presetConfig: PresetConfig,
  parts: readonly ConfigPart[]
): PresetConfig {
  return Object.fromEntries(
    Object.entries(presetConfig).filter(([part]) => parts.includes(part as ConfigPart))
  )
}

export function omitPresetConfig(
  presetConfig: PresetConfig,
  parts: readonly ConfigPart[]
): PresetConfig {
  return Object.fromEntries(
    Object.entries(presetConfig).filter(([part]) => !parts.includes(part as ConfigPart))
  )
}

export function mergePresetConfig(presetConfig: PresetConfig, userConfig: UserConfig): UserConfig {
  const config = { ...userConfig }

  if (presetConfig.fmt) {
    config.fmt = mergeConfig(presetConfig.fmt, userConfig.fmt ?? {}) as UserConfig['fmt']
  }

  // Flat config applies in order, so user config objects override the preset ones.
  if (presetConfig.lint) {
    config.lint = [presetConfig.lint, userConfig.lint]
  }

  if (presetConfig.pack) {
    config.pack = mergePackConfig(presetConfig.pack, userConfig.pack)
  }

  if (presetConfig.run) {
    config.run = mergeConfig(presetConfig.run, userConfig.run ?? {}) as UserConfig['run']
  }

  if (presetConfig.staged) {
    config.staged = mergeStagedConfig(presetConfig.staged, userConfig.staged)
  }

  if (presetConfig.test) {
    config.test = mergeConfig(presetConfig.test, userConfig.test ?? {}) as UserConfig['test']
  }

  return config
}

function mergePackConfig(
  presetPack: NonNullable<PresetConfig['pack']>,
  userPack: UserConfig['pack']
): UserConfig['pack'] {
  // Apply the entry fallback outside mergeConfig, which concatenates entry arrays.
  const mergePack = (packConfig: PackUserConfig): PackUserConfig => ({
    entry: ['src/index.ts'],
    ...mergeConfig(presetPack, packConfig)
  })

  if (!Array.isArray(userPack)) {
    return mergePack(userPack ?? {})
  }

  const exports = mergeSharedExports(presetPack.exports, userPack)

  return userPack.map(build =>
    exports && isExportsOptions(build.exports ?? exports)
      ? { ...mergePack(build), exports }
      : mergePack(build)
  )
}

// Tsdown compares `exports` by reference, and rejects builds of one package with different objects.
function mergeSharedExports(
  presetExports: PackUserConfig['exports'],
  builds: PackUserConfig[]
): ExportsOptions | undefined {
  const [userExports, ...conflicts] = new Set(
    builds.map(build => build.exports).filter(isExportsOptions)
  )

  // Different user options are a real conflict, which is left for tsdown to report.
  return isExportsOptions(presetExports) && conflicts.length === 0
    ? { ...presetExports, ...userExports }
    : undefined
}

function isExportsOptions(exports: PackUserConfig['exports']): exports is ExportsOptions {
  return typeof exports === 'object'
}

function mergeStagedConfig(
  presetStaged: NonNullable<PresetConfig['staged']>,
  userStaged: UserConfig['staged']
): UserConfig['staged'] {
  if (!isStagedObjectConfig(presetStaged)) {
    return userStaged ?? presetStaged
  }

  if (userStaged && !isStagedObjectConfig(userStaged)) {
    return userStaged
  }

  return mergeConfig(presetStaged, userStaged ?? {}) as UserConfig['staged']
}

function isStagedObjectConfig(config: UserConfig['staged']): config is StagedObjectConfig {
  return typeof config === 'object'
}
