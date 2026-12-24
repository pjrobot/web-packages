# @peterramsay/biome-config

A shared Biome config for web apps: the
`recommended` rules, 2 spaces, 100 columns, double quotes, semicolons, trailing commas and
sorted imports. CSS, `migrations/`, `drizzle/` and build output are excluded.

```sh
pnpm add -D @biomejs/biome @peterramsay/biome-config
```

```json
{
  "$schema": "https://biomejs.dev/schemas/2.5.6/schema.json",
  "root": true,
  "extends": ["@peterramsay/biome-config"]
}
```

Run it with `--error-on-warnings`, so a warning fails CI like an error. Biome has no config key
for that, so it can't come from this package and goes in the consumer's own script:

```json
{
  "scripts": { "lint": "biome check --error-on-warnings ." }
}
```

The consumer's `biome.json` stays the root config, so it sets `"root": true` itself. Anything it
adds is merged over the shared config. In particular `files.includes` entries are added to the
shared list rather than replacing it, so a repo with an extra folder to skip writes only that:

```json
{ "root": true, "extends": ["@peterramsay/biome-config"], "files": { "includes": ["!legacy"] } }
```

Do not start that list with `"**"`: the shared config already does, and Biome flags a second
catch-all.
