# RFC: pack config

`pack` is derived from the `lib` and `cli` traits of the [project model](./detection.md). Each build defaults to `src/index.ts`. An explicit `pack.entry` replaces that default.

```ts
import { liangmi } from '@liangmi/vp-config'

export default liangmi({
  pack: { entry: ['src/index.ts', 'src/cli.ts'] }
})
```

When a project is both `lib` and `cli`, the `lib` defaults take priority where they conflict. For example, the output is not minified and declarations are generated.

Libraries generate `exports` with `bin: false`, because tsdown would otherwise overwrite a hand-written `bin` with the only entry that has a shebang. Set `pack.exports.bin` to generate it. Other values, such as `exports: true`, keep it off.

Tsdown accepts one `exports` object for each package. When `pack` has multiple builds, the enabled builds of the same package share the merged options. Disabled builds and builds of other packages are not affected.

Website projects have neither fact, they use Vite's `build`.
