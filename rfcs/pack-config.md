# RFC: pack config

`pack` is derived from the `lib` and `cli` traits of the [project model](./detection.md). Each build defaults to `src/index.ts`. An explicit `pack.entry` replaces that default.

```ts
import { liangmi } from '@liangmi/vp-config'

export default liangmi({
  pack: { entry: ['src/index.ts', 'src/cli.ts'] }
})
```

When a project is both `lib` and `cli`, the `lib` defaults take priority where they conflict. For example, the output is not minified and declarations are generated.

Libraries generate `exports`, but keep the hand-written `bin`. Tsdown would otherwise overwrite it with the only entry that has a shebang. Set `pack.exports.bin` to generate it. Other values, such as `exports: true`, keep it off.

This is a tsdown plugin instead of a default `bin: false` option, because tsdown only knows the final builds after it expands workspaces, formats and CLI flags. It also leaves tsdown's own rule for multiple builds unchanged: builds of one package share the `exports` options of the build which sets them, and different options are reported as a conflict.

Website projects have neither fact, they use Vite's `build`.
