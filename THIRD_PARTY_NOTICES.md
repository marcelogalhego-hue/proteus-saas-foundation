# Third-Party Notices

Proteus includes material adapted from the third-party projects listed below.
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
