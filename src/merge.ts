// Selects preset config parts, and merges the user config on top of them part by part.

import type { UserConfig } from 'oxlint-flat-config/vite-plus'
import { mergeConfig } from 'vite-plus'
import type { PackUserConfig } from 'vite-plus/pack'

import { mergePackExports } from './pack-exports.ts'
import type { ConfigPart, PresetConfig } from './preset/index.ts'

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
  // Clone the preset, so changes to the resolved config never reach later ones.
  const { exports, ...presetBuild } = structuredClone(presetPack)
  // Apply the entry fallback outside mergeConfig, which concatenates entry arrays.
  const mergePack = (build: PackUserConfig): PackUserConfig => ({
    entry: ['src/index.ts'],
    ...mergeConfig(presetBuild, build)
  })
  const builds = mergePackExports(exports, [userPack ?? {}].flat()).map(mergePack)

  return Array.isArray(userPack) ? builds : builds[0]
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
