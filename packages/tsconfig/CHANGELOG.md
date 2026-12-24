# Changelog

## 1.1.0

`next.json`: `strict.json` plus the compiler options every Next.js app repeats (DOM libs,
`jsx: react-jsx`, `noEmit`, `incremental`, `allowJs: false` and the `next` plugin). Apps keep
`paths`, `include` and `exclude`, which resolve relative to the file that sets them.

## 1.0.1

`repository` is back in the manifest, so the registry links the package to its repository.
No code change.

## 1.0.0

First release. `base.json` is the compiler options two apps had in common; `strict.json` adds
`exactOptionalPropertyTypes` and `verbatimModuleSyntax`.
