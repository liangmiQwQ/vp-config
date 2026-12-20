# RFC: pack config

`pack` is derived from the `lib` and `cli` traits of the [project model](./detection.md). Each build defaults to `src/index.ts`. An explicit `pack.entry` replaces that default.

```ts
import { liangmi } from '@liangmi/vp-config'

export default liangmi({
  pack: { entry: ['src/index.ts', 'src/cli.ts'] }
})
```

When a project is both `lib` and `cli`, the `lib` defaults take priority where they conflict. For example, the output is not minified and declarations are generated.

Libraries generate `exports`, but keep the hand-written `bin`, so the default is `exports: { bin: false }`. Tsdown would otherwise overwrite `bin` with the only entry that has a shebang. Set `pack.exports.bin` to generate it.

It is a plain default which users can override. An object is merged with it, including `{ enabled: 'local-only' }`. Everything else that enables `exports` replaces it, so tsdown may write `bin` again: `true`, `'local-only'`, `'ci-only'` and `vp pack --exports`.

Tsdown only accepts one `exports` options object for all builds of a package, and compares them by identity. Builds without their own options share the default object, but merging options into a build creates a new one. Even `{}`, or the same object set in two builds, then fails with "Conflicting exports options". This happens when:

- One build of a `pack` array sets options.
- One format of an object `format` sets options, such as `format: { esm: { exports: { legacy: true } }, cjs: {} }`.
- A workspace root sets options next to `pack.workspace`, and a `lib` member uses a `pack` array. Tsdown merges the root options into each build of the member.

Keep the options in one build and set `exports: true` in the others. They then use the same options, including `bin: false`. For an object `format`, the options can also be set next to `format` instead.

Website projects have neither fact, they use Vite's `build`.
