# Changelog

## 0.1.0

- First release. `contrastRatio`, `relativeLuminance` and `isHex`: the WCAG 2.2 maths, for
  `#rgb` and `#rrggbb`. `checkContrast` checks a theme's tokens against an app's own
  `text`/`nonText` pairs, failing a missing or non-hex value unless `unresolved: "skip"`.
  `customPropertiesByBlock` reads every block's custom properties, nested at-rules included;
  `layer` lays blocks over each other and follows `var()` chains. `standardThemes` and
  `structureProblems` cover the standard token stylesheet: light, both darks and print, the
  dark blocks agreeing, and nothing defined only in a media block.
