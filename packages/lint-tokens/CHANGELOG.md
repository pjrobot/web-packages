# Changelog

## 0.2.0

- New rule `tailwind-font-size`: a non-zero length in an arbitrary `text-[…]` value, such as
  `text-[11px]`. A colour in `text-[…]` is still `tailwind-color`.
- New rule `tailwind-radius`: a non-zero length in an arbitrary `rounded-[…]` value on any side
  or corner, such as `rounded-[2px]` or `rounded-t-[1px]`.
- Both are on by default, and both take `utilities` and `allow` the way `tailwind-spacing` does.
- Library: `DetectOptions` now has `scales`, a record keyed by rule, in place of
  `spacingUtilities` and `spacingAllow`. `SpacingRule` is now `ScaleRule`; the old name is kept
  as a deprecated alias.

## 0.1.1

`repository` is back in the manifest, so the registry links the package to its repository.
No code change.

## 0.1.0

First release: hex, colour-function and named colours; Tailwind arbitrary colour and spacing
values; include, exclude and token-file globs; an allowlist with reasons.
