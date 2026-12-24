# @peterramsay/tsconfig

Base TypeScript compiler options for web apps: `strict` with `noUncheckedIndexedAccess`, a
stricter preset on top, and one for Next.js.

```sh
pnpm add -D @peterramsay/tsconfig
```

A Next.js app:

```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "extends": "@peterramsay/tsconfig/next.json",
  "compilerOptions": {
    "paths": { "@/*": ["./*"] }
  },
  "include": [
    "next-env.d.ts",
    "**/*.ts",
    "**/*.tsx",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts"
  ],
  "exclude": ["node_modules", ".next", "dist"]
}
```

`paths`, `include` and `exclude` stay in the app: TypeScript resolves them relative to the file
that sets them, so from here they would point into `node_modules`.

## Three presets

| Preset        | Adds                                                                                                       | For                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `base.json`   | `strict`, `noUncheckedIndexedAccess`, ES2023, `Bundler` resolution, `isolatedModules`, `resolveJsonModule` | an app not yet on the two stricter options      |
| `strict.json` | `base.json` plus `exactOptionalPropertyTypes` and `verbatimModuleSyntax`                                   | packages and new projects, this repo's included |
| `next.json`   | `strict.json` plus DOM libs, `jsx: react-jsx`, `noEmit`, `incremental`, `allowJs: false`, the Next plugin  | a Next.js app                                   |

`exactOptionalPropertyTypes` makes `{ a?: number }` refuse `{ a: undefined }`, which catches a
class of "is it missing or is it undefined" bugs but makes some library types awkward, where an
optional property is declared without `| undefined`. `verbatimModuleSyntax` requires `import
type` for type-only imports and keeps every other import as written. A project that extends
`strict.json` can turn either off again in its own `compilerOptions`.

**New apps start from `strict.json`**, or `next.json` for a Next.js app. `base.json` is for an
app that has not taken on the two stricter options yet.

`base.json` and `strict.json` hold only options that mean the same in every project.
`next.json` adds the ones every Next app sets identically (`lib`, `jsx`, `noEmit`, the plugin).
Other project-shaped options stay in the project: `composite`, `declaration`, `types` and
`paths` (which resolve relative to the file that sets them).
