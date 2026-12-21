# Third-Party Notices

Proteus includes material adapted from, or redistributes material of, the
third-party projects listed below.
Each project keeps its own license. Proteus itself is licensed under the
Apache License 2.0 (see `LICENSE` and `NOTICE`).

## tweakcn

- Source: https://github.com/jnsahaj/tweakcn (`utils/theme-presets.ts` and the
  theme editor at https://tweakcn.com)
- License: Apache License 2.0. Full text:
  [`docs/licenses/Apache-2.0-tweakcn.txt`](docs/licenses/Apache-2.0-tweakcn.txt)
- Copyright: the tweakcn authors and contributors. The upstream repository
  does not name a copyright holder and ships no NOTICE file.

Used in:

- `apps/web/app/globals.css`: color, radius, shadow, and typeface values for
  the `modern-minimal`, `mono`, `starry-night`, `bold-tech`, `neo-brutalism`,
  `violet-bloom`, `cosmic-night`, `northern-lights`, and `supabase` Theme
  Presets are based on the corresponding tweakcn presets.
- `docs/design/research/TWEAKCN_PRESET_REFERENCE.md`: research notes that
  quote tweakcn preset values.

**Changes made by Proteus:** values were converted to OKLCH, mapped onto the
Proteus token architecture (`docs/design/PROTEUS_DESIGN_SYSTEM.md`), and in
several presets adjusted after visual review (for example, ring color, radius,
shadows, and foreground contrast). The comments above each preset in
`globals.css` describe the specific changes.

## tweakcn-theme-picker

- Source: https://github.com/BankkRoll/tweakcn-theme-picker
- License: MIT License, Copyright (c) 2026 Bankk. Full text:
  [`docs/licenses/MIT-tweakcn-theme-picker.txt`](docs/licenses/MIT-tweakcn-theme-picker.txt)

Used in:

- `docs/design/research/TWEAKCN_PRESET_REFERENCE.md`, "Round 1": research notes
  that quote values from this project's adaptation of the tweakcn presets. The
  shipped presets in `globals.css` follow the official tweakcn values
  ("Round 2"), not this adaptation.

## shadcn/ui

- Source: https://github.com/shadcn-ui/ui
- License: MIT License, Copyright (c) 2023 shadcn. Full text:
  [`docs/licenses/MIT-shadcn-ui.txt`](docs/licenses/MIT-shadcn-ui.txt)

The UI primitives in `packages/ui/src/components/ui/` were generated with the
shadcn CLI and then modified.

## Fonts

The typefaces in `apps/web/app/fonts/` are redistributed unmodified, as the
WOFF2 files published in the Fontsource npm packages listed below (Latin
subset, normal style). They are loaded by `apps/web/app/layout.tsx` with
`next/font/local`. Each font is licensed under the SIL Open Font License,
Version 1.1; the full text, with each font's copyright notice, is in the
linked file under `docs/licenses/`.

| Font | Files | Source package | Copyright | License text |
|---|---|---|---|---|
| Inter | `inter-latin-wght-normal.woff2` (variable, weight 100–900) | `@fontsource-variable/inter` 5.3.2 | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) | [`docs/licenses/OFL-1.1-inter.txt`](docs/licenses/OFL-1.1-inter.txt) |
| DM Sans | `dm-sans-latin-wght-normal.woff2` (variable, weight 100–1000) | `@fontsource-variable/dm-sans` 5.3.1 | Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts) | [`docs/licenses/OFL-1.1-dm-sans.txt`](docs/licenses/OFL-1.1-dm-sans.txt) |
| Geist Mono | `geist-mono-latin-wght-normal.woff2` (variable, weight 100–900) | `@fontsource-variable/geist-mono` 5.3.1 | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font) | [`docs/licenses/OFL-1.1-geist-mono.txt`](docs/licenses/OFL-1.1-geist-mono.txt) |
| Outfit | `outfit-latin-wght-normal.woff2` (variable, weight 100–900) | `@fontsource-variable/outfit` 5.3.1 | Copyright 2021 The Outfit Project Authors (https://github.com/Outfitio/Outfit-Fonts) | [`docs/licenses/OFL-1.1-outfit.txt`](docs/licenses/OFL-1.1-outfit.txt) |
| Plus Jakarta Sans | `plus-jakarta-sans-latin-wght-normal.woff2` (variable, weight 200–800) | `@fontsource-variable/plus-jakarta-sans` 5.3.1 | Copyright 2020 The Plus Jakarta Sans Project Authors (https://github.com/tokotype/PlusJakartaSans) | [`docs/licenses/OFL-1.1-plus-jakarta-sans.txt`](docs/licenses/OFL-1.1-plus-jakarta-sans.txt) |
| Libre Baskerville | `libre-baskerville-latin-400-normal.woff2`, `libre-baskerville-latin-700-normal.woff2` | `@fontsource/libre-baskerville` 5.3.1 | Copyright 2012 The Libre Baskerville Project Authors (https://github.com/impallari/Libre-Baskerville) | [`docs/licenses/OFL-1.1-libre-baskerville.txt`](docs/licenses/OFL-1.1-libre-baskerville.txt) |
| Roboto | `roboto-latin-400-normal.woff2`, `roboto-latin-500-normal.woff2`, `roboto-latin-700-normal.woff2` | `@fontsource/roboto` 5.3.1 | Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic) | [`docs/licenses/OFL-1.1-roboto.txt`](docs/licenses/OFL-1.1-roboto.txt) |

Fontsource (https://fontsource.org) packages these fonts from the Google Fonts
repository (https://github.com/google/fonts).
