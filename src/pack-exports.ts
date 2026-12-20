// Merges the preset `exports` options into pack builds, following how tsdown reads them.

import { resolve } from 'node:path'

import type { PackUserConfig } from 'vite-plus/pack'

import { findPackageRoot } from './project/workspace.ts'

type PackExports = PackUserConfig['exports']
type ExportsOptions = Extract<NonNullable<PackExports>, object>

// Tsdown writes each `package.json` once, and rejects different options objects for it, even if they are equal.
// So the enabled builds of a package share one object.
export function mergePackExports(
  presetExports: PackExports,
  builds: PackUserConfig[]
): PackUserConfig[] {
  if (typeof presetExports !== 'object') {
    return builds
  }

  const enabledBuilds = builds.filter(isExportsEnabled)
  const packageRoots = new Set(enabledBuilds.map(findBuildPackage))
  const sharedExports = new Map(
    [...packageRoots].map(root => [
      root,
      mergeSharedOptions(
        presetExports,
        enabledBuilds.filter(build => findBuildPackage(build) === root)
      )
    ])
  )

  return builds.map(build =>
    isExportsEnabled(build)
      ? {
          ...build,
          exports: sharedExports.get(findBuildPackage(build)) ?? {
            ...presetExports,
            ...pickOptions(build)
          }
        }
      : build
  )
}

// Different user options are a real conflict, which is left for tsdown to report.
function mergeSharedOptions(
  presetExports: ExportsOptions,
  siblings: PackUserConfig[]
): ExportsOptions | undefined {
  const customized = siblings.filter(build => Object.keys(pickOptions(build)).length > 0)
  const [first = {}, ...conflicts] = new Map(
    customized.map(build => [build.exports, build])
  ).values()

  return conflicts.length === 0 ? { ...presetExports, ...pickOptions(first) } : undefined
}

// An undefined option means the default, so it must not override the preset.
function pickOptions({ exports }: PackUserConfig): ExportsOptions {
  return typeof exports === 'object'
    ? Object.fromEntries(Object.entries(exports).filter(([, value]) => value !== undefined))
    : {}
}

function isExportsEnabled({ exports = true }: PackUserConfig): boolean {
  const enabled = typeof exports === 'object' ? (exports.enabled ?? true) : exports

  if (typeof enabled === 'boolean') {
    return enabled
  }

  return enabled === 'ci-only' ? isCI() : !isCI()
}

// Same rule as tsdown.
function isCI(): boolean {
  const ci = process.env.CI?.toLowerCase()

  return ci !== undefined && ci !== '0' && ci !== 'false'
}

function findBuildPackage({ cwd = '.' }: PackUserConfig): string | undefined {
  return findPackageRoot(resolve(cwd))
}
