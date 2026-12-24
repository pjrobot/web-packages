# @peterramsay/depcruise-config

Shared [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) presets, so the
web apps check their layering with one set of rules instead of a copy each.

```sh
pnpm add -D dependency-cruiser @peterramsay/depcruise-config
```

```js
// .dependency-cruiser.mjs
export default { extends: "@peterramsay/depcruise-config/next-app" };
```

```json
"boundaries": "depcruise --config .dependency-cruiser.mjs app components lib server scripts e2e"
```

An app adds rules of its own in `forbidden`, beside the `extends`.

| Preset     | Rules                                                                                                                                                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`     | An import that can't be resolved fails. A cycle fails, unless it is made only of `import type`.                                                                                                                                          |
| `next-app` | `base`, plus: `lib/domain/` imports only itself and zod. `components/` and `lib/client/` import `server/` only as `import type`, since they are bundled for the browser. `server/` never imports `app/`, `components/` or `lib/client/`. |
| `site`     | `base`, plus: `lib/` never imports `components/` or `app/`. `components/` never imports `app/`.                                                                                                                                          |

`base` stops the check when dependency-cruiser can't use the installed TypeScript (typescript
7.0, for one). dependency-cruiser itself only warns, then skips every `.ts` and `.tsx` file and
passes.

`base` also sets the options:

- `import type` is recorded as its own dependency type (`tsPreCompilationDeps: "specify"`), so
  rules can let type imports through.
- The `@/*` alias resolves from `tsconfig.json`.
- The cruise doesn't follow into `node_modules`, but doesn't exclude it either. Excluding it, as
  is common, hides every npm import from the rules, so a rule like `domain-is-pure`, which
  forbids importing a package, could never fire.

The tests build throwaway apps that extend each preset by package name, with packages laid out
as pnpm lays them out, and check which planted imports each rule fails.
