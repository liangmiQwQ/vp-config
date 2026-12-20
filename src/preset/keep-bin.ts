// A tsdown plugin which keeps the hand-written `bin`, unless `exports.bin` is set.

import type { PackUserConfig, TsdownPlugin } from 'vite-plus/pack'

type PackExports = NonNullable<PackUserConfig['exports']>
type ExportsOptions = Extract<PackExports, object>

// The hook runs for each final build, after workspaces, formats and CLI flags are applied.
export const keepBin: TsdownPlugin = {
  name: 'vp-config:keep-bin',
  tsdownConfig(build) {
    if (build.exports) {
      build.exports = disableBin(build.exports)
    }
  }
}

function disableBin(exports: PackExports): ExportsOptions {
  const options = typeof exports === 'object' ? exports : hideOption({}, 'enabled', exports)

  return options.bin === undefined ? hideOption(options, 'bin', false) : options
}

// Tsdown compares the options of a package by reference, and ignores the ones without enumerable keys.
// So change the object in place and hide the key, then builds with default options never conflict with others.
function hideOption<Key extends keyof ExportsOptions>(
  options: ExportsOptions,
  key: Key,
  value: ExportsOptions[Key]
): ExportsOptions {
  return Object.defineProperty(options, key, { value, enumerable: false, configurable: true })
}
