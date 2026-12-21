# TweakCN Preset Reference — Research Notes

> **Licenses.** Values quoted from `jnsahaj/tweakcn` are under the Apache License 2.0; values quoted from `BankkRoll/tweakcn-theme-picker` are under the MIT License (Copyright (c) 2026 Bankk). See [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).

**Status: research only.** Nothing in this document is authoritative for Proteus. Proteus owns its token architecture (`docs/design/PROTEUS_DESIGN_SYSTEM.md`); these are third-party values captured for visual/technical comparison while designing Proteus presets. No code, token, or component in the Proteus repository was changed to produce this document.

**Two research rounds are recorded here, kept clearly separate:**

- **Round 1** (Section 2 onward, original) — captured from `BankkRoll/tweakcn-theme-picker`, a third-party *adaptation* of TweakCN's collection, for the presets that existed in the 10-preset collection at the time (`midnight-bloom`, `starry-night`, `bold-tech`, `neo-brutalism`, `cosmic-night`, `northern-lights`), plus `violet-bloom` pulled directly from the official repo.
- **Round 2** (Section 10 onward, **THE FIDELITY-DECIDING SOURCE**) — captured directly from the **official** `jnsahaj/tweakcn` repository (`utils/theme-presets.ts`), for the current 10-preset collection (`modern-minimal`, `mono`, `starry-night`, `bold-tech`, `neo-brutalism`, `violet-bloom`, `cosmic-night`, `northern-lights`, `supabase`). Per this round's explicit instruction, **official TweakCN data supersedes the Round 1 BankkRoll adaptation wherever the two differ** — Round 1 is kept below for historical record, not because it's still authoritative for any preset also covered in Round 2.

`midnight-bloom` and `emerald` were removed from the official Proteus collection in this round (Section 5 of `PROTEUS_DESIGN_SYSTEM.md`); their Round 1 research entries are kept as history only.

## SOURCE labeling used throughout this document

- **SOURCE: TweakCN official** — a value copied verbatim (as hex/HSL, later converted to OKLCH for Proteus) from `jnsahaj/tweakcn`'s own source code or `tweakcn.com`.
- **SOURCE: BankkRoll adaptation** — a value from `BankkRoll/tweakcn-theme-picker`, which itself states its themes are "inspired by and adapted from the tweakcn theme collection" — i.e. already one step removed from official.
- **SOURCE: Proteus interpretation** — a value or decision that is Proteus's own, informed by but not copied from either of the above (e.g. adapting a decoupled `ring` back onto `primary`, or choosing how far to push a radius toward an extreme reference value).

## 1. Sources (exact) — Round 1

All six `BankkRoll/tweakcn-theme-picker` files carry the header comment `/* <Name> Theme - Auto-generated from tweakcn */` and that repository's own README states these are *"inspired by and adapted from the tweakcn theme collection"* — i.e. this is a third party's adaptation, not tweakcn's own canonical files for those six names. They are treated here strictly as visual reference, per the task's instruction, not as tweakcn's authoritative output.

Fetched read-only via `curl` to a local scratch directory outside the Proteus repo. The `tweakcn-theme-picker` project was not installed, built, or executed — only its raw `.css` files were read.

---

## 2–5. Captured tokens

All six `tweakcn-theme-picker` themes share one structural shape: OKLCH colors, a shared `--sidebar-*` family (Proteus does not use this — see `PROTEUS_DESIGN_SYSTEM.md` Section 20), `--chart-1..5`, one `--radius` value reused via shadcn's derived scale, and a full physical shadow primitive set (`--shadow-color/opacity/blur/spread/offset-x/offset-y`) plus a pre-computed `--shadow-2xs` … `--shadow-2xl` scale built from those primitives.

### Midnight Bloom

| Token | Light | Dark |
|---|---|---|
| background | `oklch(0.98 0 0)` | `oklch(0.23 0.01 264.29)` |
| foreground | `oklch(0.32 0 0)` | `oklch(0.92 0 0)` |
| card | `oklch(1 0 0)` | `oklch(0.32 0.01 223.67)` |
| card-foreground | `oklch(0.32 0 0)` | `oklch(0.92 0 0)` |
| popover | `oklch(1 0 0)` | `oklch(0.32 0.01 223.67)` |
| popover-foreground | `oklch(0.32 0 0)` | `oklch(0.92 0 0)` |
| primary | `oklch(0.57 0.2 283.08)` | `oklch(0.57 0.2 283.08)` |
| primary-foreground | `oklch(1 0 0)` | `oklch(1 0 0)` |
| secondary | `oklch(0.82 0.07 249.35)` | `oklch(0.34 0.18 301.68)` |
| secondary-foreground | `oklch(0.32 0 0)` | `oklch(0.92 0 0)` |
| muted | `oklch(0.82 0.02 91.62)` | `oklch(0.39 0 0)` |
| muted-foreground | `oklch(0.54 0 0)` | `oklch(0.72 0 0)` |
| accent | `oklch(0.65 0.06 117.43)` | `oklch(0.67 0.14 261.34)` |
| accent-foreground | `oklch(1 0 0)` | `oklch(0.92 0 0)` |
| destructive | `oklch(0.64 0.21 25.33)` | `oklch(0.64 0.21 25.33)` |
| border / input | `oklch(0.87 0 0)` | `oklch(0.39 0 0)` |
| ring | `oklch(0.57 0.2 283.08)` | `oklch(0.57 0.2 283.08)` |
| chart 1–5 | `.57/.2/283.08`, `.53/.17/314.65`, `.34/.18/301.68`, `.67/.14/261.34`, `.59/.1/245.74` | same as light |
| radius | `0.5rem` | `0.5rem` |
| font-sans | `Montserrat, sans-serif` | same |
| font-serif | `Playfair Display, serif` | same |
| font-mono | `Source Code Pro, monospace` | same |
| shadow primitives | color `hsl(0 0% 0%)`, opacity `0.1`, blur `10px`, spread `-2px`, offset `0px 5px` | identical to light |
| shadow scale | `2xs`/`xs` = `0px 5px 10px -2px /0.05`; `sm`/DEFAULT = `+0px 1px 2px -3px /0.1`; up to `2xl` = `/0.25` | identical to light |

*Primary and ring stay identical across modes — the dark surface changes, the violet accent doesn't shift.*

### Starry Night

| Token | Light | Dark |
|---|---|---|
| background | `oklch(0.98 0 258.32)` | `oklch(0.22 0.02 275.84)` |
| foreground | `oklch(0.26 0.04 268.07)` | `oklch(0.94 0.01 266.7)` |
| card | `oklch(0.93 0.01 251.56)` | `oklch(0.27 0.04 281.3)` |
| card-foreground | `oklch(0.26 0.04 268.07)` | `oklch(0.94 0.01 266.7)` |
| popover | `oklch(0.99 0.03 98.05)` | `oklch(0.27 0.04 281.3)` |
| popover-foreground | `oklch(0.26 0.04 268.07)` | `oklch(0.91 0.14 95.11)` |
| primary | `oklch(0.48 0.12 263.38)` | `oklch(0.48 0.12 263.38)` |
| primary-foreground | `oklch(0.99 0.03 98.05)` (warm off-white) | `oklch(0.91 0.14 95.11)` (saturated gold) |
| secondary | `oklch(0.86 0.12 81.01)` (gold) | `oklch(0.91 0.14 95.11)` (gold) |
| secondary-foreground | `oklch(0.26 0.04 268.07)` | `oklch(0.27 0.04 281.3)` |
| muted | `oklch(0.92 0.01 106.56)` | `oklch(0.27 0.04 281.3)` |
| muted-foreground | `oklch(0.48 0.12 263.38)` (= primary hue, not neutral) | `oklch(0.62 0.04 262.04)` |
| accent | `oklch(0.69 0.07 234.04)` | `oklch(0.85 0.05 264.78)` |
| accent-foreground | `oklch(0.99 0.03 98.05)` | `oklch(0.22 0.02 275.84)` |
| destructive | `oklch(0.26 0.04 322.53)` (very dark magenta, unusually low-lightness for an error color) | `oklch(0.53 0.12 357.11)` |
| border | `oklch(0.78 0.02 251.19)` | `oklch(0.31 0.03 281.77)` |
| input | `oklch(0.69 0.07 234.04)` (= light accent, not a neutral like border) | `oklch(0.48 0.12 263.38)` (= primary) |
| ring | `oklch(0.86 0.12 81.01)` (= secondary gold, not primary) | `oklch(0.91 0.14 95.11)` (= secondary gold) |
| chart 1–5 | primary, secondary, accent, border, destructive hues reused | primary, secondary, accent, muted-fg, destructive |
| radius | `0.5rem` | `0.5rem` |
| font-sans | `Libre Baskerville, serif` (a serif set as the *sans* slot) | same |
| font-serif | `ui-serif, Georgia, Cambria, "Times New Roman", Times, serif` | same |
| font-mono | full `ui-monospace` system stack | same |
| shadow primitives | opacity `0.1`, blur `3px`, spread `0`, offset `0 1px` | identical |
| shadow scale | tight, low-blur (`shadow` = `0 1px 3px/0.1, 0 1px 2px -1px/0.1`) up to `2xl` `/0.25` | identical |

*Notable: `ring` and `input` are not tied to `primary`/`border` the way Proteus's architecture requires — see Section 9.*

### Bold Tech

| Token | Light | Dark |
|---|---|---|
| background | `oklch(1 0 0)` | `oklch(0.21 0.04 265.75)` |
| foreground | `oklch(0.36 0.14 278.7)` (tinted, not neutral gray) | `oklch(0.93 0.03 272.79)` |
| card / popover | `oklch(1 0 0)` | `oklch(0.26 0.09 281.29)` |
| primary | `oklch(0.61 0.22 292.72)` (very high chroma violet) | `oklch(0.61 0.22 292.72)` |
| primary-foreground | `oklch(1 0 0)` | `oklch(1 0 0)` |
| secondary | `oklch(0.96 0.02 295.19)` | `oklch(0.26 0.09 281.29)` (= card) |
| muted | `oklch(0.97 0.02 293.76)` | `oklch(0.26 0.09 281.29)` |
| muted-foreground | `oklch(0.54 0.25 293.01)` (chroma `0.25` — extremely saturated for a "muted" text color) | `oklch(0.81 0.1 293.57)` |
| accent | `oklch(0.93 0.03 255.59)` | `oklch(0.46 0.21 277.02)` |
| accent-foreground | `oklch(0.42 0.18 265.64)` | `oklch(0.93 0.03 272.79)` |
| destructive | `oklch(0.64 0.21 25.33)` | same |
| border / input | `oklch(0.93 0.03 272.79)` | `oklch(0.28 0.14 291.09)` |
| ring | `oklch(0.61 0.22 292.72)` (= primary) | same |
| radius | `0.625rem` | `0.625rem` |
| font-sans | `Roboto, sans-serif` | same |
| font-serif | `Playfair Display, serif` | same |
| font-mono | `Fira Code, monospace` | same |
| shadow primitives | **colored**: `hsl(255 86% 66%)` (violet, not black), opacity `0.2`, blur `4px`, offset `2px 2px` | identical |
| shadow scale | hard offset shadows (`2px 2px 4px 0px /0.1` → `2xl` `/0.5`), all tinted violet | identical |

*This is the only theme with a chromatic (non-black) shadow color and the only one where `muted-foreground` is itself highly saturated.*

### Neo Brutalism

| Token | Light | Dark |
|---|---|---|
| background | `oklch(1 0 0)` pure white | `oklch(0 0 0)` pure black |
| foreground | `oklch(0 0 0)` pure black | `oklch(1 0 0)` pure white |
| card / popover | `oklch(1 0 0)` | `oklch(0.32 0 0)` |
| primary | `oklch(0.65 0.24 26.97)` (saturated red-orange) | `oklch(0.7 0.19 23.19)` |
| primary-foreground | `oklch(1 0 0)` | `oklch(0 0 0)` |
| secondary | `oklch(0.97 0.21 109.77)` (near-neon yellow, chroma `0.21`) | `oklch(0.97 0.2 109.62)` |
| muted | `oklch(0.96 0 0)` | `oklch(0.32 0 0)` |
| accent | `oklch(0.56 0.24 260.82)` (saturated blue) | `oklch(0.68 0.18 252.26)` |
| destructive | `oklch(0 0 0)` in light (**pure black**, not red) | `oklch(1 0 0)` in dark (**pure white**) |
| border / input | `oklch(0 0 0)` pure black | `oklch(1 0 0)` pure white |
| ring | `oklch(0.65 0.24 26.97)` (= primary) | `oklch(0.7 0.19 23.19)` |
| radius | **`0px`** | **`0px`** |
| font-sans | `DM Sans, sans-serif` | same |
| font-serif | generic serif stack | same |
| font-mono | `Space Mono, monospace` | same |
| shadow primitives | opacity **`1`** (fully opaque), blur `0px`, hard offset `4px 4px` | identical |
| shadow scale | `4px 4px 0px 0px hsl(0 0% 0%/1)` — a flat, hard-edged "sticker" shadow with **zero blur** at every tier, `2xl` even goes to `/2.5` (over 100% opacity, clipped) | identical |

*This is the literal, maximal opposite of Proteus's Section 8 (0px radius, fully opaque hard-edged shadow, `destructive` reusing pure black/white instead of a semantic red). It's included here purely as the "how far this axis can go" reference point.*

### Cosmic Night

| Token | Light | Dark |
|---|---|---|
| background | `oklch(0.97 0.01 286.15)` | `oklch(0.17 0.02 283.8)` |
| foreground | `oklch(0.3 0.06 282.42)` | `oklch(0.92 0.03 285.88)` |
| card / popover | `oklch(1 0 0)` | `oklch(0.23 0.04 282.93)` |
| primary | `oklch(0.54 0.18 288.03)` | `oklch(0.72 0.16 290.4)` |
| primary-foreground | `oklch(1 0 0)` | `oklch(0.17 0.02 283.8)` (= dark background — inverted) |
| secondary | `oklch(0.92 0.04 292.69)` | `oklch(0.31 0.07 283.46)` |
| muted | `oklch(0.96 0.01 286.15)` | `oklch(0.27 0.06 281.44)` |
| accent | `oklch(0.92 0.04 262.14)` | `oklch(0.34 0.08 280.97)` |
| destructive | `oklch(0.69 0.21 14.99)` | same |
| border / input | `oklch(0.91 0.02 285.96)` | `oklch(0.33 0.06 282.58)` |
| ring | `oklch(0.54 0.18 288.03)` (= primary) | `oklch(0.72 0.16 290.4)` (= primary) |
| radius | `0.5rem` | `0.5rem` |
| font-sans | `Inter, sans-serif` | same |
| font-serif | `Georgia, serif` | same |
| font-mono | `JetBrains Mono, monospace` | same |
| shadow primitives | **colored**: `hsl(240 30% 25%)` (deep indigo, not black), opacity `0.12`, blur `10px`, offset `0px 4px` | identical |
| shadow scale | soft, blurred, indigo-tinted (`0px 4px 10px/0.12` family) | identical |

*The only theme here where `ring` and `primary-foreground` both cleanly follow the "ring = primary" and reasonable-contrast conventions throughout.*

### Northern Lights

| Token | Light | Dark |
|---|---|---|
| background | `oklch(0.98 0 286.38)` | `oklch(0.23 0.01 264.29)` |
| foreground | `oklch(0.32 0 0)` | `oklch(0.92 0 0)` |
| card / popover | `oklch(1 0 0)` | `oklch(0.32 0.01 223.67)` |
| primary | `oklch(0.65 0.15 150.31)` (green) | `oklch(0.65 0.15 150.31)` (identical in both modes) |
| primary-foreground | `oklch(1 0 0)` | `oklch(1 0 0)` |
| secondary | `oklch(0.67 0.14 261.34)` (blue) | `oklch(0.59 0.1 245.74)` (blue) |
| muted | `oklch(0.88 0.03 98.1)` | `oklch(0.39 0 0)` |
| accent | `oklch(0.83 0.11 211.96)` (cyan) | `oklch(0.67 0.14 261.34)` (blue) |
| destructive | `oklch(0.64 0.21 25.33)` | same |
| border / input | `oklch(0.87 0 0)` | `oklch(0.39 0 0)` |
| ring | `oklch(0.65 0.15 150.31)` (= primary) | same |
| radius | `0.5rem` | `0.5rem` |
| font-sans | `Plus Jakarta Sans, sans-serif` | same |
| font-serif | `Source Serif 4, serif` | same |
| font-mono | `JetBrains Mono, monospace` | same |
| shadow primitives | opacity `0.1`, blur `3px`, offset `0 1px` (identical family to Starry Night) | identical |
| shadow scale | same tight/soft family as Starry Night | identical |

*A three-hue aurora palette (green/blue/cyan) rather than a single accent — see Section 9.*

---

## 6. Typography declared (all six)

| Theme | font-sans | font-serif | font-mono |
|---|---|---|---|
| Midnight Bloom | Montserrat | Playfair Display | Source Code Pro |
| Starry Night | **Libre Baskerville** (a serif used as the sans slot) | ui-serif/Georgia stack | ui-monospace stack |
| Bold Tech | Roboto | Playfair Display | Fira Code |
| Neo Brutalism | DM Sans | generic serif stack | Space Mono |
| Cosmic Night | **Inter** | Georgia | JetBrains Mono |
| Northern Lights | Plus Jakarta Sans | Source Serif 4 | JetBrains Mono |
| Violet Bloom | Plus Jakarta Sans | Lora | IBM Plex Mono |

Only Cosmic Night uses the same primary typeface Proteus already committed to (Inter, `PROTEUS_DESIGN_SYSTEM.md` Section 6). Every other theme here pairs a decorative/branded display or serif font with its UI — a legitimate choice for a themed product, but exactly the kind of typographic personality Proteus's Section 6 explicitly avoided introducing structurally.

---

## 7. Visually important differences (cross-theme)

- **Shadow color is not always black.** Bold Tech (`hsl(255 86% 66%)`, violet) and Cosmic Night (`hsl(240 30% 25%)`, indigo) both tint their shadows with the theme's own hue instead of neutral black — a "colored ambient glow" effect Proteus's Section 8 does not use (Proteus's shadow ceiling is neutral and near-invisible by design).
- **Shadow opacity ranges from 0.1 (soft) to 1.0 (Neo Brutalism's fully-opaque hard sticker shadow)** — an order of magnitude wider range than Proteus's own "essentially none to soft/low-opacity" ceiling (`PROTEUS_DESIGN_SYSTEM.md` Section 8) permits.
- **Radius ranges from `0px` (Neo Brutalism) to `0.625rem` (Bold Tech)** across these six — all but Neo Brutalism actually fall inside or near Proteus's own `tight`–`default` band; Neo Brutalism's `0px` matches Proteus's `mono`/`graphite` direction almost exactly, coincidentally.
- **`ring` is not consistently tied to `primary`.** Starry Night ties `ring` to its *secondary* gold color instead of `primary`; most others do tie it to `primary`. Proteus's own rule (`--ring: var(--primary)`, always) is stricter and consistent across every Proteus preset — none of these six references enforce that as a hard rule.
- **`muted-foreground` is sometimes chromatic, not neutral.** Bold Tech's `muted-foreground` has chroma `0.25` (barely less saturated than its own `primary`), and Starry Night's equals its `primary` hue exactly. Proteus's `muted-foreground` is always a step on the neutral ramp (`PROTEUS_DESIGN_SYSTEM.md` Section 3) — never a saturated color.
- **`destructive` is sometimes not "red."** Starry Night's light-mode destructive is a very dark magenta (`oklch(0.26 0.04 322.53)`); Neo Brutalism's is pure black/white per mode. Proteus keeps one shared, conventional red destructive across every preset (Section 5's "shared status colors" simplification).
- **Font pairing is a first-class personality signal in every one of these six themes** — display/serif fonts, not just accent color, do a lot of the "vibe" work. Proteus's architecture deliberately keeps typography *outside* the preset axis entirely (Section 6/4) — no Proteus preset may change fonts.

---

## 8. What could be adapted directly into Proteus's semantic architecture

- The **shape of the token set** (background/foreground/card/popover/secondary/muted/accent/destructive/border/input/ring, plus a single base `--radius` that derives a scale) maps cleanly onto Proteus's own Section 3/4 slots — no structural surprises, confirms Proteus's slot list is a reasonable superset/subset match of the ecosystem convention.
- The convention of **`ring` deriving from `primary`** (used by 5 of these 6, and always by Violet Bloom) is already Proteus's own hard rule — good outside confirmation, not a new idea to adopt.
- **Neo Brutalism's `0px` radius + opaque hard shadow** is a legitimate, well-known aesthetic corner worth knowing about as an *extreme reference point* even though Proteus won't copy its values — it usefully confirms Proteus's `mono`/`graphite` presets (tight radius, minimal shadow) are already reaching toward this territory in a restrained way, without going all the way to full brutalism.
- **Cosmic Night's indigo-tinted, soft, low-opacity shadow** is the closest of the six to something Proteus *could* consider as a texture for a future "cooler/moodier" preset, if Proteus ever wanted a non-neutral shadow tint — but that would be a deliberate new decision (Proteus's current Section 8 ceiling is neutral-only), not an automatic adoption.
- **Violet Bloom's overall structure** (a single clean violet primary, neutral background/card, one clear accent-adjacent blue used for `accent-foreground` in dark mode) is the most "Proteus-compatible" of everything captured here — closest in spirit to `slate`/`minimal`'s restraint, and useful as an additional data point for any future violet-leaning preset.

## 9. What must NOT be brought in directly

- **Any literal hex/OKLCH value from these six or from Violet Bloom.** All were captured strictly as visual reference; Proteus's own presets (`slate`, `graphite`, `minimal`, `mono`, `emerald`) already have their own concrete, purpose-derived values (`PROTEUS_DESIGN_SYSTEM.md` Section 20) and none of that is being changed by this research task.
- **The `--sidebar-*` token family.** Proteus deliberately replaced this with `surface`/`surface-foreground` (Section 20) — reintroducing a parallel sidebar-specific namespace would recreate the exact duplication Proteus's architecture rejected.
- **Chromatic/colored shadows** (Bold Tech, Cosmic Night) and **fully-opaque hard shadows** (Neo Brutalism) — both fall outside Proteus's Section 8 shadow ceiling ("essentially none" to "soft, low-opacity, neutral"), which is not preset-adjustable at the ceiling level.
- **Zero radius as a literal, universal value** (Neo Brutalism) — Proteus already has a considered position on this exact question (`PROTEUS_DESIGN_SYSTEM.md` Section 8's research notes: adopted the *philosophy*, deliberately adapted away from a hard zero). Re-adopting literal `0px` would contradict a decision Proteus already made deliberately, not extend it.
- **Saturated/chromatic `muted-foreground`, `input`, or `ring` values decoupled from `primary`/`border`** (Bold Tech's saturated muted-foreground; Starry Night's `input`/`ring` reusing accent/secondary instead of border/primary) — these break Proteus's own invariant that neutrals stay neutral and `ring` always equals `primary` (Section 3).
- **Any decorative/display font pairing** (Playfair Display, Lora, Libre Baskerville, Source Serif 4, DM Sans, Plus Jakarta Sans, Roboto) as a *structural* typeface — Proteus's Section 6 already rejected Plus Jakarta Sans specifically (v0.1 research) and keeps Inter as the single structural family across every preset; none of these six themes' fonts should replace or supplement that at the architecture level. (A future *product-branded surface* exception, per Section 15, is a separate, already-governed allowance — not a preset-level typography change.)
- **`destructive` deviating from a conventional red** (Starry Night's magenta, Neo Brutalism's pure black/white) — Proteus intentionally shares one conventional destructive red across all presets for recognizability (Section 5 simplification); a per-preset reinterpretation of what "destructive" looks like was explicitly not adopted for Proteus and this research doesn't change that.

> **Round 2 supersession notice.** The Round 1 conclusions immediately above (Sections 8–9) reflected a *palette-only* interpretation of Theme Presets that a later human visual review found too conservative. Round 2 (Section 10 onward) explicitly **reverses two of them**: typography now *is* adopted per preset where a reference has a real distinct typeface (six of ten presets no longer use Inter), and Bold Tech's colored shadow *is* now adopted in a bounded, non-"neon" form. Everything else above (no sidebar-namespace duplication, radius kept off a hard zero, `ring` always equals `primary`, shared destructive red) still holds. See `PROTEUS_DESIGN_SYSTEM.md` Section 22 for the full reasoning.

## 10. Official TweakCN research (Round 2 — the fidelity-deciding source)

**Source repository:** `https://github.com/jnsahaj/tweakcn`, file `utils/theme-presets.ts`, fetched via `raw.githubusercontent.com` (read-only `curl`, no clone/build/execution of the project). All values below are **SOURCE: TweakCN official** unless otherwise noted, converted from the repo's hex values to OKLCH with a small precision-conversion script (standard sRGB → linear → OKLab → OKLCH) for direct comparability with Proteus's own token format.

### Where each preset's definition lives (exact)

| Preset | Key in `theme-presets.ts` | Notes |
|---|---|---|
| Modern Minimal | `"modern-minimal"` | New to the collection this round |
| Mono | `mono` (unquoted key) | Missed by an early quoted-key-only search; confirmed present |
| Starry Night | `"starry-night"` | Re-fetched; several values differ from the Round 1 BankkRoll adaptation |
| Bold Tech | `"bold-tech"` | Re-fetched |
| Neo Brutalism | `"neo-brutalism"` | Re-fetched; matches Round 1 BankkRoll values closely |
| Violet Bloom | `"violet-bloom"` | Re-confirmed unchanged from the original Round 1 fetch |
| Cosmic Night | `"cosmic-night"` | Re-fetched; matches Round 1 BankkRoll values closely |
| Northern Lights | `"northern-lights"` | Re-fetched; **materially different** from Round 1 (see below) |
| Supabase | `supabase` (unquoted key) | New to the collection this round |

Also present in the file but **not part of the Proteus collection** (checked for context only, not adopted): `clean-slate`, `graphite`, `vercel`, and ~15 other community-style presets (`t3-chat`, `cyberpunk`, `claude`, etc.).

### Modern Minimal (official)

| Token | Light | Dark |
|---|---|---|
| background | `#ffffff` | `#171717` |
| foreground | `#333333` | `#e5e5e5` |
| card / popover | `#ffffff` | `#262626` |
| primary | `#3b82f6` | `#3b82f6` (same both modes) |
| primary-foreground | `#ffffff` | `#ffffff` |
| secondary | `#f3f4f6` | `#262626` |
| secondary-foreground | `#4b5563` | `#e5e5e5` |
| muted | `#f9fafb` | `#1f1f1f` |
| muted-foreground | `#6b7280` | `#a3a3a3` |
| accent | `#e0f2fe` (light blue tint) | `#1e3a8a` |
| accent-foreground | `#1e3a8a` | `#bfdbfe` |
| destructive | `#ef4444` | `#ef4444` |
| border / input | `#e5e7eb` | `#404040` |
| ring | `#3b82f6` (= primary) | `#3b82f6` |
| radius | `0.375rem` | `0.375rem` |
| font-sans | `Inter, sans-serif` | same |
| font-serif | `Source Serif 4, serif` | same |
| font-mono | `JetBrains Mono, monospace` | same |
| shadow | not customized (uses shadcn's own baseline) | — |

**Proteus adoption:** primary blue, crisp 0.375rem radius, and the light-blue `accent` hover tint adopted directly (converted to OKLCH). Font unchanged (Inter matches official exactly — no font load needed). `destructive` uses Proteus's shared red instead of official's own `#ef4444` (same family, standing Section 5 simplification, not a real divergence).

#### Modern Minimal — real component render (SOURCE: TweakCN official, live-site verification)

The table above is `theme-presets.ts`'s exported color/radius **data**; it says nothing about how shadcn's actual component classes turn that data into pixels — "shadcn's own baseline" undersold what that baseline actually renders. A later human review of the Proteus build ("não assuma novamente que o formato observado é 'provavelmente só padding'") required checking the real thing: a headless browser loaded `tweakcn.com/editor/theme`, selected the live "Modern Minimal" preset, and read `getComputedStyle()` off the actual Button, Input, Select-trigger, and Card in the rendered dashboard preview.

| Element | Measured (light mode) | Notes |
|---|---|---|
| Button (`<button>`, e.g. "Set Goal"/"Upgrade Plan") | `border-radius: 4px`; `box-shadow: none`; `padding: 8px 16px`/`0 12px`; `font: 500 14px Inter`; `line-height: 20px` | 4px = `radius(6px) − 2px` — shadcn's classic subtractive control-radius tier, not the full `--radius` |
| Input (`<input>`) | `border-radius: 4px`; `border: 1px solid #e5e7eb`; `box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.05)` | The shadow is real and present — "not customized" in the color-token table did not mean "none"; it means shadcn's *default* Input treatment, which includes a soft `shadow-xs` |
| `.bg-card` (dashboard card wrapper) | `border-radius: 10px`; `border: 1px solid #e5e7eb`; visually flat (`box-shadow` resolves to fully transparent) | 10px = `radius(6px) + 4px` — the scale's additive tier. Card sits at the opposite end of the same radius scale as controls, not the same value |
| Root `:root` custom properties (read directly, not inferred) | `--radius: 0.375rem`; `--shadow-xs`/`--shadow-2xs: 0 1px 3px black/5%`; `--shadow-sm`…`--shadow-xl`: 10% black, increasing offset; `--tracking-normal: 0em`; `--font-sans: Inter, sans-serif`; `--font-serif: Source Serif 4, serif`; `--font-mono: JetBrains Mono, monospace` | Confirms the color-token table's font/radius data exactly; adds the shadow scale, which the table omitted |

**Classification (preset vs. component vs. landing-only):**
- **(B) TweakCN's own reusable component library, generalizable beyond this one preset:** the button/input-vs-card radius split (`radius − 2px` for controls, `radius + 4px` for cards) and the Input's default `shadow-xs`. This is how shadcn's own component classes are written, not something `modern-minimal` configures per se — but it is the first time Proteus's investigation surfaced that Proteus's own Button/Input use the *card's* radius tier (`rounded-lg` = full `--radius`) instead of a smaller control-specific one, for every preset.
- **(A) Preset-specific:** the actual numbers those tiers resolve to at this preset's `0.375rem` base (4px controls / 10px cards) — a preset with a larger or smaller base radius would resolve to different pixel values from the same scale.
- **(C) Landing/demo-page-only, explicitly excluded:** pill/capsule-shaped controls and marketing CTA buttons seen elsewhere on `tweakcn.com` are not part of the reusable dashboard component set inspected here and were not ported into Proteus.

**Proteus implementation of this finding:** rather than changing the shared Button/Input/Select components (which would affect all ten presets), Proteus introduces two scoped semantic tokens — `--control-radius`, `--control-shadow` — defined and consumed only under `html[data-theme="modern-minimal"]` in `globals.css`, using the same `data-slot`-attribute scoping already established for `neo-brutalism`'s control treatment (Section 8 / Section 22.1 of `PROTEUS_DESIGN_SYSTEM.md`). No other preset's visual output changed.

### Mono (official)

| Token | Light | Dark |
|---|---|---|
| background | `#ffffff` | `#0a0a0a` |
| foreground | `#0a0a0a` | `#fafafa` |
| card | `#ffffff` | `#191919` |
| popover | `#ffffff` | `#262626` |
| primary | `#737373` (neutral gray — **not black**) | `#737373` (same value reused) |
| primary-foreground | `#fafafa` | `#fafafa` |
| secondary / muted / accent | `#f5f5f5` | `#262626` |
| muted-foreground | `#717171` | `#a1a1a1` |
| destructive | `#e7000b` | `#ff6467` |
| border / input | `#e5e5e5` | `#383838` / `#525252` |
| ring | `#a1a1a1` (**decoupled** from primary — lighter gray) | `#737373` (= primary in dark) |
| radius | `0rem` (literal, exact) | `0rem` |
| **font-sans** | **`Geist Mono, monospace`** | same |
| **font-serif** | **`Geist Mono, monospace`** | same |
| **font-mono** | **`Geist Mono, monospace`** | same |
| shadow-opacity | `0` (no shadow at all) | — |

**This is the single most important correction from Round 1.** The previous build interpreted "Mono" as "pure black-and-white, high contrast" — official Mono is actually defined by **the entire UI set in a monospace typeface**, a **neutral gray** (not black) primary, and a **literal `0rem` radius**. Proteus adopted all three directly: Geist Mono loaded via `next/font/google` (now `next/font/local`) for the whole preset, primary shifted from black to neutral gray, radius set to exactly `0rem`. `ring` decoupled to a lighter gray in official — Proteus keeps `ring = var(--primary)` per its own invariant (Section 3); see Section 12/16 for the resulting Mono-specific contrast trade-off.

### Starry Night (official — corrected from Round 1)

| Token | Light | Dark |
|---|---|---|
| background | `#f5f7fa` | `#181a24` |
| foreground | `#1a2238` | `#e6eaf3` |
| card | `#e3eaf2` | `#23243a` |
| popover | `#fffbe6` (warm cream, **different from card**) | `#23243a` |
| popover-foreground | `#1a2238` | `#ffe066` (gold) |
| primary | `#3a5ba0` | `#3a5ba0` (same value reused) |
| **primary-foreground** | **`#fffbe6`** (warm cream — **not white**) | **`#ffe066`** (warm gold — **not white**) |
| secondary | `#f7c873` (gold) | `#ffe066` (gold) |
| secondary-foreground | `#1a2238` | `#23243a` |
| muted-foreground | `#3a5ba0` (= primary hue, not neutral) | `#7a88a1` |
| accent | `#6ea3c1` | `#bccdf0` |
| destructive | `#2d1e2f` (dark plum, unconventional) | `#a04a6c` |
| border | `#b0b8c1` | `#2d2e3e` |
| input | `#6ea3c1` (= accent, not a neutral) | `#3a5ba0` (= primary) |
| ring | `#f7c873` (**decoupled** — gold, = secondary) | `#ffe066` (= secondary) |
| radius | `0.5rem` | `0.5rem` |
| **font-sans** | **`Libre Baskerville, serif`** | same (dark block doesn't redeclare it — same face persists) |
| font-serif / font-mono | not customized | — |
| shadow | not customized | — |

**Materially different from the Round 1 BankkRoll adaptation** in two ways: (1) `primary-foreground` is a warm cream/gold, never white, in either mode — the previous build used white/near-white and this was corrected; (2) `font-sans` is literally **Libre Baskerville, a serif**, not a sans-serif at all — the single most perceptible typographic change in the whole collection, and now adopted. `ring`/`muted-foreground`/`input` decoupling from `primary`/neutral was again not adopted (Proteus invariant); the warmth is carried entirely through `secondary` (gold), which keeps its own hue by design (Section 3).

### Bold Tech (official — corrected from Round 1)

| Token | Light | Dark |
|---|---|---|
| background | `#ffffff` | `#0f172a` (navy-slate, not violet-black) |
| foreground | `#312e81` | `#e0e7ff` |
| card / popover | `#ffffff` | `#1e1b4b` |
| primary | `#8b5cf6` | `#8b5cf6` (same value reused) |
| primary-foreground | `#ffffff` | `#ffffff` |
| secondary | `#f3f0ff` | `#1e1b4b` (= card) |
| muted-foreground | `#7c3aed` (chroma close to primary itself) | `#c4b5fd` |
| accent | `#dbeafe` (light blue) | `#4338ca` (indigo) |
| accent-foreground | `#1e40af` | `#e0e7ff` |
| border / input | `#e0e7ff` | `#2e1065` |
| ring | `#8b5cf6` (= primary — no decoupling here) | `#8b5cf6` |
| radius | `0.625rem` (**looser** than the Round 1 guess of `0.5rem`) | `0.625rem` |
| **font-sans** | **`Roboto, sans-serif`** | same |
| font-serif | `Playfair Display, serif` | same |
| font-mono | `Fira Code, monospace` | same |
| shadow-color | `hsl(255 86% 66%)` (**violet, not neutral**) | same |
| shadow-opacity / blur / offset | `0.2` / `4px` / `2px 2px` | same |

**Proteus adoption:** the very-high-chroma violet primary reused identically in both modes (adopted, matching official's own choice not to brighten it for dark), radius corrected upward to `0.625rem`, and **`Roboto` adopted as the structural typeface** — a real, perceptible change. The official colored (violet) shadow, previously rejected wholesale in Round 1 as "neon," is **now adopted in a bounded form**: a soft, low-opacity violet-tinted shadow on overlays only (`globals.css`), not a glow effect and not applied to every surface — see `PROTEUS_DESIGN_SYSTEM.md` Section 22 for the reasoning behind reversing that rejection.

### Neo Brutalism (official — reconfirmed, matches Round 1 closely)

| Token | Light | Dark |
|---|---|---|
| background | `#ffffff` | `#000000` |
| foreground | `#000000` | `#ffffff` |
| primary | `#ff3333` (red-orange) | `#ff6666` |
| primary-foreground | `#ffffff` | `#000000` |
| secondary | `#ffff00` (neon yellow) | `#ffff33` |
| accent | `#0066ff` (saturated bright blue) | `#3399ff` |
| destructive | `#000000` (**reuses pure black**, not red) | `#ffffff` |
| border / input | `#000000` | `#ffffff` |
| ring | `#ff3333` (= primary) | `#ff6666` |
| radius | `0px` (literal) | `0px` |
| font-sans | `DM Sans, sans-serif` | same |
| font-mono | `Space Mono, monospace` | same |
| shadow-opacity | `1` (fully opaque) | same |
| shadow-blur | `0px` | same |
| shadow-offset | `4px 4px` | same |

**Confirms Round 1's BankkRoll numbers were accurate for this preset.** Proteus's divergences stand as previously reasoned and are refined further this round (Section 12 below): primary kept **blue** (not official's red) specifically because Proteus's shared `destructive` is red and a red primary would sit at nearly the same hue, unlike official which sidesteps that problem entirely by reusing black/white for `destructive` instead of red. `DM Sans` is newly adopted as the structural typeface. The fully-opaque zero-blur shadow and the saturated bright-blue `accent` (hover) were **not** adopted — see Section 12 for the refined, human-review-driven treatment.

### Violet Bloom (official — reconfirmed unchanged)

Identical to the Round 1 capture: `primary` `#7033ff` light / `#8c5cff` dark, `primary-foreground` white in both, `ring` `#000000` in light (**decoupled**, black) / `#8c5cff` in dark (= primary), `radius` `1.4rem`, `font-sans` `Plus Jakarta Sans, sans-serif`, `font-serif` `Lora, serif`, `font-mono` `IBM Plex Mono, monospace`, `letter-spacing` `-0.025em`. See Section 17 below for the full original capture.

**Proteus adoption this round:** `Plus Jakarta Sans` adopted as the structural typeface (previously not wired in at all) and the `-0.025em` tracking adopted via a scoped `letter-spacing` rule — both genuinely new. Radius pushed from the previous build's `0.875rem` to `1.25rem`, still short of official's `1.4rem` (Section 12/22 explains why it's deliberately reined in slightly rather than matched exactly).

### Cosmic Night (official — reconfirmed, matches Round 1 closely)

| Token | Light | Dark |
|---|---|---|
| background | `#f5f5ff` | `#0f0f1a` |
| primary | `#6e56cf` | `#a48fff` |
| primary-foreground | `#ffffff` | `#0f0f1a` (= background) |
| card | `#ffffff` | `#1a1a2e` |
| accent | `#d8e6ff` | `#303060` |
| destructive | `#ff5470` | `#ff5470` |
| radius | `0.5rem` | `0.5rem` |
| font-sans | `Inter, sans-serif` | same |
| font-serif | `Georgia, serif` | same |
| font-mono | `JetBrains Mono, monospace` | same |
| shadow-color | `hsl(240 30% 25%)` (indigo-tinted) | same |

**Confirms Round 1's numbers were already close.** Font unchanged (Inter matches official — no font load needed, consistent with this preset's identity being entirely color/depth, not typography). Radius corrected from the previous build's `0.625rem` down to the official `0.5rem`. The colored/indigo shadow was **not** adopted here (unlike Bold Tech) — Proteus's dark-mode "atmosphere" for this preset is achieved through a pronounced background→surface→card lightness stepping instead (Section 12), which doesn't require a decorative shadow effect and stays consistent with the "no glow" requirement specific to this preset's brief.

### Northern Lights (official — materially different from Round 1, drives the human-reported fix)

| Token | Light | Dark |
|---|---|---|
| background | `#f9f9fa` | `#1a1d23` |
| foreground | `#333333` | `#e5e5e5` |
| card | `#ffffff` | `#2f3436` |
| primary | `#34a85a` (grass green) | `#34a85a` (**same value reused**, not brightened for dark) |
| **primary-foreground** | **`#ffffff`** | **`#ffffff`** |
| secondary | `#6495ed` (sky blue) | `#4682b4` (steel blue) |
| muted | `#ddd9c4` (**warm tan**, not cool gray) | `#444444` |
| accent | `#66d9ef` (bright cyan) | `#6495ed` |
| destructive | `#ef4444` | `#ef4444` |
| border / input | `#d4d4d4` (neutral gray) | `#444444` |
| ring | `#34a85a` (= primary) | `#34a85a` |
| radius | `0.5rem` (**tighter** than the Round 1 guess of `0.625rem`) | `0.5rem` |
| font-sans | `Plus Jakarta Sans, sans-serif` | same |
| font-serif | `Source Serif 4, serif` | same |
| font-mono | `JetBrains Mono, monospace` | same |

**This is the preset the human visual review flagged directly, and official data confirms the report was right about the core issue and half-right about radius.** `primary-foreground` is white in **both** modes, confirmed by official — the previous build's dark foreground was a real bug, now reversed. Radius, however, is `0.5rem` per the authoritative repo — *tighter*, not looser, than the previous build's `0.625rem`; the human impression of "more rounded" on the live tweakcn.com site most likely came from that button's padding/sizing rather than its radius token. Per this task's own precedence rule (official repo over subjective live-site impression), the repo value was followed and the discrepancy is recorded here rather than guessed away. `Plus Jakarta Sans` adopted as the structural typeface (shared with Violet Bloom). `muted`'s warm tan (unusual, not cool) was adopted for authenticity.

**Comprovado contrast issue, found and fixed (see Section 16/22 of `PROTEUS_DESIGN_SYSTEM.md` for the full writeup):** official's exact `#34a85a` reaches only ≈3.05:1 contrast with white text — below WCAG AA's 4.5:1 for normal-size UI text. Rather than silently keeping the exact hex or silently reverting to dark text, Proteus's `primary` was deliberately darkened/more saturated than official (same hue family) specifically so white text passes AA, verified empirically with a canvas-based contrast tool. `success` keeps its own bespoke tuning (introduced in the previous build) — more necessary than ever, since official's primary hue (≈150) sits even closer to the shared `success` hue (145) than the previous build's invented hue (178) did.

### Supabase (official — new to the collection)

| Token | Light | Dark |
|---|---|---|
| background | `#fcfcfc` | `#121212` |
| foreground | `#171717` | `#e2e8f0` |
| card | `#fcfcfc` | `#171717` |
| popover | `#fcfcfc` | `#242424` |
| popover-foreground | `#525252` | `#a9a9a9` |
| primary | `#72e3ad` (bright mint green) | `#006239` (**very dark** green — not the same hue-lightness relationship as light) |
| **primary-foreground** | **`#1e2723`** (dark green-black — **not white**) | **`#dde8e3`** (light green-white) |
| secondary | `#fdfdfd` | `#242424` |
| muted | `#ededed` | `#1f1f1f` |
| muted-foreground | `#202020` (fairly dark for a "muted" text color) | `#a2a2a2` |
| accent | `#ededed` (= muted) | `#313131` |
| destructive | `#ca3214` (orange-red, not pure red) | `#541c15` (dark brick) |
| border | `#dfdfdf` | `#292929` |
| input | `#f6f6f6` (**lighter** than border — unusual) | `#242424` |
| ring | `#72e3ad` in light (= primary) | `#4ade80` (**decoupled** — a brighter green than the very dark primary) |
| radius | `0.5rem` | `0.5rem` (radius only declared in the light block; treated as shared) |
| **font-sans** | **`Outfit, sans-serif`** | same |
| font-serif | generic `ui-serif` stack | same |
| font-mono | `monospace` (generic, no specific family) | same |
| **letter-spacing** | **`0.025em`** (loose tracking) | not redeclared |
| shadow-color | `#000000` | — |
| shadow-opacity / blur / offset | `0.17` / `3px` / `0px 1px` | — |

**A genuinely important, correctly-preserved fidelity point:** official's own light-mode `primary-foreground` is **dark**, not white — because the mint-green primary is too light for white text to pass contrast, which official's own authors clearly already knew when they chose it. This is exactly the kind of case this task's brief anticipated ("se a definição oficial possuir primary-foreground branco, isso é dado importante... preservado salvo problema de contraste") in reverse: here the reference *itself* avoids white for a real contrast reason, and Proteus follows that reasoning rather than "fixing" it into something official never intended.

**Comprovado contrast divergence (dark mode), found and documented:** official's dark-mode `ring` (`#4ade80`, bright green) is deliberately decoupled from its own `primary` (`#006239`, very dark green) — almost certainly because a very dark green ring against a near-black (`#121212`) background would sit at roughly 2.5:1 contrast (calculated), well under the 3:1 minimum for UI-component/focus-indicator visibility (WCAG 1.4.11). Proteus's `ring = var(--primary)` invariant doesn't allow that decoupling, so **`primary` itself was kept brighter than official's exact dark-mode value** specifically to preserve real focus-ring visibility — verified empirically (both text-on-primary and ring-vs-background contrast pass comfortably at the chosen value). `destructive` uses Proteus's shared red rather than official's own orange-red/dark-brick pair, per the standing Section 5 simplification.

## 11. Cross-preset typography summary (Round 2)

| Preset | font-sans (official) | Adopted in Proteus? |
|---|---|---|
| Slate | *(no TweakCN equivalent — Proteus's own default)* | Inter (unchanged) |
| Modern Minimal | Inter, sans-serif | Yes — already Inter, no change needed |
| Mono | **Geist Mono, monospace** | **Yes — whole UI set in Geist Mono** |
| Starry Night | **Libre Baskerville, serif** | **Yes — whole UI set in a serif face** |
| Bold Tech | **Roboto, sans-serif** | **Yes** |
| Neo Brutalism | **DM Sans, sans-serif** | **Yes** |
| Violet Bloom | **Plus Jakarta Sans, sans-serif** | **Yes** |
| Cosmic Night | Inter, sans-serif | Yes — already Inter, no change needed |
| Northern Lights | **Plus Jakarta Sans, sans-serif** | **Yes** (shared with Violet Bloom) |
| Supabase | **Outfit, sans-serif** | **Yes** |

Six of ten presets now render in a genuinely distinct, self-hosted (via `next/font/google` at the time of this round; now `next/font/local` with committed WOFF2 files, see `apps/web/app/layout.tsx`) typeface from Proteus's Inter default — directly addressing the human review's complaint that presets "felt like palette swaps" because typography never changed. `font-serif`/`font-mono` values were captured for every preset above but are **not** wired into any Overview element this round, since nothing in the current Overview content uses serif or monospace treatment and the brief explicitly forbade redesigning it; wiring them is deferred until such content exists.

## 12. What Round 2 changed about Round 1's "what NOT to bring in" conclusions

- **Typography**: reversed. Six presets now use their real reference typeface.
- **Bold Tech's colored shadow**: reversed. Adopted in a bounded, non-opaque, overlay-only form.
- **Zero radius (Neo Brutalism)**: still not adopted literally, but the ceiling widened — the collection's radius range is now `0rem` (Mono, adopted exactly) to `1.25rem` (Violet Bloom), versus the previous build's `0.125rem`–`0.875rem`.
- **Everything else from Round 1's Section 9** (no sidebar-namespace duplication, `ring` always `= primary`, shared destructive red, no fully-opaque shadow) **still holds** — fidelity increased, but Proteus's own architectural invariants (Section 3 of `PROTEUS_DESIGN_SYSTEM.md`) were never in question.

## 17. Violet Bloom — situation (Round 1 note, superseded by Round 2 Section 10)

**Found in the official upstream repository**, not the derivative one. Located at `jnsahaj/tweakcn`, file `utils/theme-presets.ts`, object key `"violet-bloom"`, `label: "Violet Bloom"`, `createdAt: "2025-06-26"`. Full `light` and `dark` style objects were captured directly from that source (Section 3/4 tables above) — not invented, not inferred, not backfilled from the other six themes' pattern. Values in that file are authored as hex strings (e.g. `primary: "#7033ff"`), unlike the six OKLCH files from the derivative repo — reported here exactly as declared upstream, with the format difference noted rather than silently converted.

Key figures: light `primary` = `#7033ff` (violet), `ring` = `#000000` (black — **not** tied to primary, notable given Proteus's own rule always ties ring to primary), `radius` = `1.4rem` (far outside Proteus's entire `tight`–`soft` range — the roundest of every theme captured in this document by a wide margin), `letter-spacing` = `-0.025em` (tightened tracking, a token Proteus's architecture doesn't currently define), fonts = Plus Jakarta Sans / Lora / IBM Plex Mono. Dark mode keeps the same violet family (`primary: #8c5cff`) with `ring` switching to match primary in dark (inconsistent with light mode's black ring, itself worth noting as an internal inconsistency in the source).

No further source lookup was needed or performed beyond the official repository, since the definition was found there directly.

## 18–19. Repository state / `git status --short` (superseded)

These two sections accurately described the *research-only* task this document was originally written for (no code changes). The task that produced Round 2 (Section 10 onward) explicitly authorized implementation, and `globals.css`, `layout.tsx`, `preset-constants.ts`, and `appearance-selector.tsx` **were** changed as a result — see that task's own final report (in the conversation, not duplicated here) for the authoritative `git status --short`/`git diff --check` output at the time. This research document itself remains research-only; it does not gain authority by sitting next to code that now implements some of what it describes.
?? tooling/
?? turbo.json
```

(`docs/` now also contains this new file, `docs/design/research/TWEAKCN_PRESET_REFERENCE.md`; every other entry predates this task.)
