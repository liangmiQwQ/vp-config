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

It is a plain default which users can override. An object is merged with it, while `exports: true` and `vp pack --exports` replace it, so tsdown may write `bin` again.

Tsdown only accepts one `exports` options object for all builds of a package. When `pack` is an array and one build sets options, set `exports: true` in the others to avoid a conflict. They then use the same options, including `bin: false`.

Website projects have neither fact, they use Vite's `build`.
