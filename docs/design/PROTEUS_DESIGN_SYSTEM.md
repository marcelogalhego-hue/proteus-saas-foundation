# Proteus Design System v0.5 — Theme Presets Stabilized

**Proteus SaaS Foundation — "One foundation. Any product."**

## Status

This is a specification, and (from v0.2.1 onward) also a record of what has actually been implemented in `apps/web`. No component, token file, Tailwind config, or `globals.css` change is authorized by prose alone where this document says "conceptual only" — but Sections 5, 6, 8, and 22 now describe a real, built, verified implementation, not a future plan.

v0.2 added the Theme Preset Architecture and the Appearance Selector concept. v0.2.1 recorded the first executable implementation. v0.3 expanded the collection from 5 to 10 presets (retiring `graphite`/`minimal`) and made visual diversity between presets an explicit requirement. v0.4 corrected course a second time, based on direct human visual review of the v0.3 build: a Theme Preset is no longer treated as "palette only." Presets may now also carry their own typography, radius, border weight, shadow treatment, and foreground pairing — within curated limits, and never touching component structure, semantics, accessibility, spacing, or functional sizing (Section 4). `midnight-bloom` and `emerald` were retired; `modern-minimal` and `supabase` joined, both based on TweakCN's *official* repository. Section 22 (and its 22.1–22.5 sub-rounds) records the fidelity/hover/shape iteration that followed, ending with all ten presets human-approved.

**v0.5 closes that phase architecturally.** The ten Theme Presets are **stabilized for this version** — Section 5's descriptions, and every token in `globals.css`, are the approved baseline; further visual refinement (a different hover curve, a rounder corner, a new typeface) should now be driven by real product usage, not by continued aesthetic search (Section 4/15). What v0.5 adds is the **Product Theme** layer: the formal, documented (not yet implemented at runtime) mechanism by which a product built on Proteus customizes its visual identity on top of a Theme Preset, without Proteus ever encoding that product's identity into the foundation (`AGENTS.md`'s "Proteus must never know Acme CRM" rule, extended to design tokens). Section 4's token cascade and Section 15 ("Product Theming") are rewritten around this; no new document was created — this is the pre-existing home for this concept, expanded to match what a real product will eventually need. v0.5 is documentation and a small, behavior-preserving token refactor (Section 25) — it does not implement a runtime theme editor, tenant settings, persistence, or any new preset.

Authority order: `docs/adr/` (ACCEPTED ADRs) → `AGENTS.md` → this document → `frontend-design` plugin / `ui-ux-pro-max` skill. The two skills are consultative research tools; nothing they recommend is binding until it passes through this document or an ADR.

This document governs **Proteus itself**, not any consuming product. Nothing here may reference a specific consuming product's name, domain vocabulary, or branding — consistent with `AGENTS.md`'s fundamental rule. Where an illustration of product theming is useful, this document uses generic placeholders ("Product A," "Product B"), never a real consuming product's name.

---

## 1. Design Principles

1. **Neutral by default.** Every visual decision must survive being reskinned by an unknown future product. If a choice only makes sense for one kind of SaaS, it doesn't belong in Proteus.
2. **Restraint over decoration.** Decoration is earned by function. If removing a visual effect doesn't reduce clarity, remove it.
3. **Legibility first.** Text, hierarchy, and contrast are never sacrificed for style.
4. **One accent, used sparingly.** A single substitutable accent color carries emphasis; everything else is structure (neutrals, type, spacing).
5. **Calm density.** Generous, disciplined whitespace by default; density is an explicit, opt-in mode for data-heavy screens — never the baseline.
6. **Light and dark are equally first-class.** Neither is an afterthought or a simple inversion of the other.
7. **Consistency over novelty.** Prefer the boring, well-tested solution. Proteus is infrastructure other products will live in for years.
8. **Accessible by construction, not by patch.** Accessibility requirements are part of the definition of "done," not a later pass.

## 2. Visual Character

Proteus should feel like well-made professional software: quiet, confident, and precise — closer to a well-designed developer tool or enterprise console than to a marketing-led consumer SaaS. The interface should recede so the product's own content and the consuming brand's identity can stand forward. Nothing should announce "this is a template" or "this was scaffolded." The target feeling is **"modern without being trend-chasing"**: contemporary typography and spacing, restrained color, no visual gimmicks that will look dated in two years. This character is shared by all ten official Theme Presets (Section 5) — presets change surface, neutral, and accent treatment, and now also (within curated limits) radius, border weight, and shadow treatment; they never change what Proteus feels like at this level, and each one must still be *recognizably itself* against the other nine (Section 5's diversity requirement).

## 3. Color Architecture

Proteus does not ship a product palette. It ships a **semantic slot system** — every slot listed below is a role, not a color. This section fixes the roles; it does not fix the values. Exact values for each slot come from whichever Theme Preset and Color Mode are active (Section 4/5). A consuming product supplies its own value only for the slot explicitly marked substitutable in Section 15; every other slot is defined by the active preset and inherited as-is.

### Semantic slots

| Slot | Role |
|---|---|
| `background` | The page/app canvas. Lowest elevation. |
| `foreground` | Default text color on `background`. |
| `surface` | A raised-but-flat layer above `background` used for structural regions (sidebar, top bar, panels) — distinct from `card`, which wraps a single piece of content. |
| `card` | Container for one discrete unit of content (a table, a form section, a stat block). |
| `muted` / `muted-foreground` | Low-emphasis backgrounds and secondary text (placeholders, captions, disabled-adjacent states). |
| `border` | Hairline separators and container edges. |
| `primary` / `accent` | The single brand emphasis color: primary actions, active nav state, focus/selection accents. Substitutable per product (Section 15). |
| `destructive` | Irreversible/dangerous actions and error states. |
| `warning` | Caution states that are not yet errors. |
| `success` | Confirmation and positive-outcome states. |
| `information` | Neutral, non-urgent system messaging. |
| `ring` | Focus outline color — always derived from `accent`, never a separate arbitrary color. |

### Light/dark philosophy

- Dark mode is **not** an inverted or auto-filtered light mode. Each mode defines its own neutral ramp so contrast and perceived depth stay correct in both directions.
- Elevation in light mode is communicated primarily by subtle background-luminance steps and hairline borders, not shadow. Elevation in dark mode is communicated primarily by luminance steps (lighter surface = higher elevation), with shadow used even more sparingly than in light mode (shadows read poorly on dark backgrounds and easily look muddy).
- Semantic status colors (`destructive`, `warning`, `success`, `information`) keep the same hue identity across modes but are re-tuned for contrast in each mode independently — never the same literal hex reused on both backgrounds.
- Neutrals are a desaturated-to-lightly-tinted gray ramp — `mono`/`neo-brutalism` stay at true zero chroma, `slate`/`modern-minimal`/`bold-tech`/`supabase` stay very low chroma, and the more atmospheric presets (`starry-night`, `cosmic-night`, `violet-bloom`, `northern-lights`) carry a deliberately higher — but still bounded — neutral chroma so their surfaces read as tinted/atmospheric rather than plain gray (Section 5). In every case the neutral ramp stays visibly less saturated than that preset's own `primary`, so the accent remains the dominant source of chroma and stays swappable without fighting the neutrals.
- This philosophy is identical across all ten Theme Presets — what differs per preset is *where on the ramp, and how tinted the ramp itself is*, never *how* light/dark is reasoned about.

### On `accent`

`accent` is the one slot every consuming product is expected to override (Section 15). Rather than a single global placeholder, each of the ten official Theme Presets (Section 5) defines its own out-of-the-box accent, calibrated to that preset's neutral ramp and character. `slate`'s default accent — a muted, moderate blue — is what a fresh Proteus deployment sees before any preset or accent choice is made, since `slate` is the default preset (Section 5). None of the ten default accents is a brand color; each is designed so the interface never looks unstyled or unfinished if a product simply never overrides it. Treat any hex/OKLCH values in the eventual token implementation as illustrative scaffolding, not identity.

**Research note:** `ui-ux-pro-max`'s color database only returns fully-branded, product-specific palettes (e.g. "Indigo primary + emerald CTA," "Trust blue + orange CTA," "Aesthetic purple + trending pink"). All results returned for neutral/SaaS queries were rejected as literal palettes — adopting any of them would bake a specific product's identity into the foundation, which is exactly what Section 15 forbids. What was adopted instead is the underlying **slot taxonomy** those results share (primary/secondary/accent/background/foreground/card/muted/border/destructive/ring), which lines up well with shadcn/ui's own CSS variable naming and confirms this section's slot list is not arbitrary.

## 4. Theme Preset Architecture

Proteus ships **official Theme Presets**, not a theme builder. Section 5 defines the ten official presets. A derived product MAY additionally register its own preset(s) through the sanctioned Final Preset Contract seam (Section 15.1) — Foundation's ten are never reduced or replaced by this, and nothing outside that one sanctioned seam (an individual screen, page, or feature inventing an ad-hoc combination) may stand in as another preset.

**A Theme Preset is not just a palette.** Within curated limits, a preset may control:

- color palette (Section 3's semantic slots);
- font family, and font weights where a preset genuinely needs them (Section 6);
- radius, border treatment, and shadow treatment (Section 8);
- primary/secondary foreground pairing (light or dark text on a colored fill, whichever the preset's own character calls for — see `starry-night`'s warm cream/gold text and `supabase`'s dark-on-mint-green in Section 5);
- surface hierarchy (how many visually distinct elevation steps a preset uses, and how big the jump between them is);
- control shape (how rounded/square a button or input reads);
- visual density, **only** where that doesn't change the underlying structural spacing scale (Section 7);
- other purely visual attributes needed to preserve a specific preset's identity.

**What a Theme Preset can never touch**, regardless of persona: component structure and public API (`Button` is `Button`, `Input` is `Input`, `Card` is `Card` — same props, same behavior, in every preset), semantics, the accessibility baseline (Section 14), navigation, behavior, the fundamental spacing scale (Section 7), functional minimum sizes (e.g. the 44×44px target, Section 14), required states, and tenant/auth/access boundaries (owned entirely outside this document, by `packages/tenancy`/`packages/access`).

This is a real correction, not a first attempt: a v0.3 build that kept every preset on Inter, near-identical radius, and near-identical shadow treatment shipped several presets — `midnight-bloom` and `cosmic-night` most severely — that were visually almost indistinguishable from each other despite different hex values, and read overall as "the same dashboard with a different primary color." Section 5 exists to prevent that from recurring: every preset must be identifiable at a glance, without reading its label, and typography/shape are now first-class tools for achieving that, not just color.

### Preset ≠ Color Mode

These are two independent axes:

- **Theme Preset** — *which* curated value-set is active: `slate`, `modern-minimal`, `mono`, `starry-night`, `bold-tech`, `neo-brutalism`, `violet-bloom`, `cosmic-night`, `northern-lights`, or `supabase` (Section 5).
- **Color Mode** — *how* that preset renders right now: `light`, `dark`, or `system`.

Every official preset ships a complete, coherent specification for **both** light and dark (Section 5) — a preset that only works in one mode is incomplete and not shippable, including presets whose visual inspiration was itself dark-mode-centric (`cosmic-night`): its light mode is a genuinely designed, coherent surface, never an automatic inversion. `Slate + Light` and `Slate + Dark` are the same preset in two modes, not two presets; `Mono + Light` and `Slate + Light` are two different presets in the same mode. The two axes are always presented and reasoned about independently (see also Section 18).

### Token cascade

As of v0.5, the cascade has **five** stages — v0.4 had four; **Product Theme Overrides** is new. The corrected shape (v0.5.1 — see the note at the end of this subsection) is:

```
Foundation / Semantic Tokens
        ↓
Theme Preset            (supplies both a light and a dark value set)
        ↓
Product Theme Overrides (global by default; may target light and/or
                         dark specifically — Section 15.1)
        ↓
   resolved by the active Color Mode
        ↓
Shared Components
```

**Color Mode is an axis of resolution, not a sequential override step.** It is easy to misread the diagram above as "first Theme Preset applies, then Product Theme overrides it, then Color Mode overrides *that*, as if each arrow were one more layer painting over the last." That is not the model. Both Theme Preset and Product Theme are *mode-aware from the start* — a Theme Preset always ships a complete light value set **and** a complete dark value set (Section 5); a Product Theme override is a value (or a light/dark pair of values, in the future extension described in Section 15.1) attached to a token, not to "the current render." Color Mode doesn't sit *after* Product Theme touching values a fourth time — it's the switch that, at render time, decides which half (light or dark) of the already-fully-formed Preset+Overrides mapping is the one Shared Components actually read. Changing Color Mode never re-runs the preset or override logic; it just flips which pre-computed value set is active.

- **Foundation / Semantic tokens** — raw, un-opinionated primitives (a neutral gray ramp, a spacing unit, a radius unit, a shadow-elevation unit) plus the slot names fixed in Section 3 and the shape/motion tokens formalized in Sections 8/22–25 (`background`, `foreground`, `surface`, `card`, `muted`, `border`, `primary`/`accent`, `destructive`, `warning`, `success`, `information`, `ring`, `radius`, `control-radius`, `card-radius`, `button-radius`, `control-shadow`, `tracking`, `font-sans`). This stage fixes *what a slot means*; it does not yet carry a value.
- **Theme Preset** — supplies one complete semantic → foundation mapping **for both Color Modes at once** (Section 5): a light value and a dark value for every token, including that preset's position within the shared radius/border/shadow ranges. Exactly ten official mappings exist, and (v0.5) they are **stabilized** — a Theme Preset is Proteus's product, curated and versioned by Proteus itself; it is never product-specific.
- **Product Theme Overrides** — *new in v0.5, documented here as architecture; no runtime implementation yet (Section 15.1)*. A consuming product may override an explicit, named subset of the tokens exposed in Section 15.1 — colors, typography selection/tracking, and control/button/card shape — layered on top of whichever Theme Preset it selected. By default an override is **global**: one value, used regardless of which Color Mode ends up active. A Product Theme could, in a future extension, instead supply a light-specific and/or dark-specific value for the same token — conceptually identical to how a Theme Preset already does it — but that per-mode override mechanism is **not implemented today**; this document states the possibility without assuming it is already built. **Every token a Product Theme does not explicitly set keeps inheriting the active preset's value** (in whichever mode is active) — a Product Theme is a diff against a preset, never a fork or a copy of one.
- **Resolved by the active Color Mode** — not a layer that overrides Product Theme, but the selection of which of the (already fully computed, per-mode) values from the two stages above is currently in effect. `system` defers to the OS preference and re-evaluates live, without a reload. Nothing about Theme Preset's or Product Theme's *values* depends on Color Mode having been "applied" first — Color Mode is what decides which half of an already-resolved mapping renders, not one more thing that mutates the mapping.
- **Shared Components** — consume semantic token names only, never a foundation primitive, a preset name, a product identifier, or a literal value directly. `Button`, `Input`, `Card`, and every other primitive are unaware which preset, Product Theme, or Color Mode is active; they only ever read `var(--token)`, whose value has already been fully resolved by the stages above.

**Worked example** (architecture only — no runtime support for the mode-specific case exists yet):

```
Theme Preset (e.g. modern-minimal) supplies:
  primary (light) = blue-600
  primary (dark)  = blue-400

Product Theme, TODAY, may override globally:
  primary = brand-purple            → used in both light and dark

Product Theme, in a FUTURE extension, could instead override per mode:
  primary (light) = brand-purple-600
  primary (dark)  = brand-purple-300

Color Mode then simply selects which already-resolved value is active:
  system/light → the light value stands (preset's, or the product's, whichever was set)
  system/dark  → the dark value stands
```

Color Mode never computes a new color here — in every case above, both the light and dark values already existed (from the preset, or from the product's override) before Color Mode did anything; it only chose which one is currently visible.

**Overwrite rule:** a stage may only override the exact slot(s) the stage above it explicitly exposes as overridable. A Theme Preset may not reach past semantic tokens to redefine component structure. A Product Theme may not reach past the named list in Section 15.1 to touch a slot that isn't on it — the semantic slot structure itself (Section 3), the spacing scale (Section 7), the motion ceiling (Section 10), component behavior (Section 12), the accessibility baseline (Section 14), or the application shell mechanism (Section 11) are never product-overridable, by any product, ever. This is what keeps the cascade predictable: no stage can produce a surprise two levels up or down. Spacing and motion (Sections 7, 10) are shared foundation-level scales that sit outside the preset/product/mode model entirely and are identical across all ten presets and every product built on them, with no exception.

**What changed from v0.4:** v0.4's cascade had a single "optional product accent override" layer, scoped to `primary`/`accent`/`ring` only, with typography/radius/border/shadow explicitly reserved to the preset. v0.5 replaces that narrow mechanism with the fuller **Product Theme** layer (Section 15.1), which *does* allow a product to override its font selection, tracking, and control/button/card shape — because real product branding needs more than a single accent color, and every one of those dimensions is already a real semantic token as of Section 22–25's work, not a hardcoded value. What still never moves: the semantic slot *structure*, spacing, motion, component behavior/API, the accessibility baseline, and the shell mechanism (Section 15.1 restates the exact boundary). `ring` remains permanently derived from `primary` (Section 3) — a Product Theme can change what `primary` *is*, never decouple `ring` from it.

**Documentation correction (v0.5.1, no code/runtime change):** the original v0.5 diagram drew `Color Mode` as a fifth box strictly after `Product Theme Overrides`, which reads as "Color Mode is one more override layer stacked on top of Product Theme" — that's not the model, and it isn't how Theme Presets have ever worked (they've always supplied light *and* dark simultaneously, never one after the other). The diagram and prose above now show Color Mode as a *resolution axis* that applies across both Theme Preset and Product Theme, not a sequential sixth-to-last override. This is purely a documentation fix: no CSS, token, component, or preset changed, and no per-mode Product Theme override mechanism was implemented — that remains explicitly future scope (Section 15.1).

### Governance

Proteus ships **ten curated presets — not a theme builder.** A product customizes within Section 15/15.1's bounds: name, logo, favicon, a Product Theme's named token overrides, and — as of the Final Preset Contract (Section 15.1) — registering its own additional preset(s) through the one sanctioned composition seam (`apps/web/lib/theme-presets.ts`). Nothing in this architecture is designed to let an individual screen, page, or feature invent an ad-hoc preset, a new semantic slot, or a combination outside the defined axes (Theme Preset × Product Theme × Color Mode) OUTSIDE that one sanctioned seam — a product-registered preset is still real Foundation-recognized metadata (id/label/swatch), composed generically, never a per-screen or per-feature one-off. See also Section 16 (Anti-Patterns) and Section 19 (AI agent governance).

## 5. Official Theme Presets

Names below are Proteus-internal identifiers — they are not a runtime or API dependency on any third party. Each preset was **visually inspired by** a well-known public reference and then translated into Proteus's own semantic slots and principles; no third-party CSS, design tokens, or generator output was copied verbatim, and Proteus introduces no runtime dependency on any external theme generator (TweakCN or otherwise). All ten presets, colors, radius, borders, and shadows are implemented in `apps/web/app/globals.css`; typography faces are loaded once in `apps/web/app/layout.tsx` via `next/font/local` (committed WOFF2 files) and assigned per preset (Section 6).

| Internal name | Visual inspiration | Default | Structural typeface |
|---|---|---|---|
| `slate` | Clean Slate (Proteus's own baseline, no direct TweakCN source) | **Yes — Proteus default preset** | Inter |
| `modern-minimal` | TweakCN official "Modern Minimal" | | Inter |
| `mono` | TweakCN official "Mono" | | **Geist Mono** (whole UI) |
| `starry-night` | TweakCN official "Starry Night" | | **Libre Baskerville** (serif) |
| `bold-tech` | TweakCN official "Bold Tech" | | **Roboto** |
| `neo-brutalism` | TweakCN official "Neo Brutalism" | | **DM Sans** |
| `violet-bloom` | TweakCN official "Violet Bloom" | | **Plus Jakarta Sans** |
| `cosmic-night` | TweakCN official "Cosmic Night" | | Inter |
| `northern-lights` | TweakCN official "Northern Lights" | | **Plus Jakarta Sans** |
| `supabase` | TweakCN official "Supabase" | | **Outfit** |

`midnight-bloom` and `emerald` (from the v0.3 collection) are **retired** — both were judged, on direct human visual review, too close to `cosmic-night`/other neutral presets respectively once real typography and shape differentiation were introduced elsewhere in the collection; there was no room left for two presets occupying nearly the same territory. `graphite` and `minimal` (from the original v0.2 collection) remain retired as well. `slate` and `mono` are kept (mono materially reworked — see below); `modern-minimal` and `supabase` are new, both sourced from the *official* `jnsahaj/tweakcn` repository rather than the third-party adaptation used for the first round of new presets. Full research for every preset lives in `docs/design/research/TWEAKCN_PRESET_REFERENCE.md`; Section 22 records exactly what was adopted, adapted, or rejected, preset by preset.

Each specification below is intentionally objective enough that two different agents implementing it independently should converge on the same result — where it isn't, that is an ambiguity to resolve in this document before writing tokens, not in code.

### `slate` — default

- **Visual intent:** the safe, most universally neutral preset — what every new Proteus deployment sees before a product applies its own accent. Calm and unopinionated by design. Unchanged since v0.2 — already meets the diversity bar this document enforces.
- **Neutral character:** cool-leaning gray ramp with a faint blue undertone; low contrast variance between adjacent steps.
- **Accent character:** a single muted, moderate-saturation blue — visible enough to read clearly as the primary action color, restrained enough not to read as "branded."
- **Typography:** Inter, the shared default.
- **Radius / border / shadow:** default radius (the calm middle of the collection's range); shared 1px border weight; shared restrained shadow.
- **Light-mode character:** soft off-white background, not stark pure white.
- **Dark-mode character:** deep neutral gray-blue, not pure black.
- **Works especially well for:** any new Proteus deployment before a product has defined its own accent; general business/internal tools without a strong existing brand.

### `modern-minimal`

*(Replaces the retired `minimal` in name only — a distinct preset based on TweakCN's official "Modern Minimal," not a revival of the old one.)*

- **Visual intent:** clean, crisp, unmistakably a "safe blue SaaS default" — slightly crisper and more clinical than `slate`, which leans a touch warmer/softer by comparison.
- **Neutral character:** near-pure white/near-black base with a faint cool tint — flatter than `slate`'s.
- **Accent character:** a clear, moderate-saturation blue (`#3b82f6`-family) — brighter and slightly more saturated than `slate`'s more muted blue, with a distinct light-blue `accent` (hover) tint rather than a purely neutral one.
- **Typography:** Inter — matches the official reference exactly (font-family, weights, 0 tracking); no font change was needed.
- **Radius:** base `--radius` is the tightest of the "calm" presets (0.375rem), but Button, Input/Select-trigger, and Card each resolve to a *different* radius here — no other preset splits radius by role this way. Input/Select-trigger render at `radius − 2px` (4px) and Card at `radius + 4px` (10px), both verified by inspecting real computed styles on `tweakcn.com/editor/theme` (`--control-radius`/Section 8). Button, uniquely, is pill/capsule-shaped (`--button-radius: 999px`, Section 22.2) — a deliberate product decision to carry over the broader visual impression of the Modern Minimal experience on tweakcn.com, distinct from the input/select/card measurement above.
- **Border / shadow:** shared 1px border weight. Controls (input, select-trigger) additionally carry official's subtle `--shadow-xs`-equivalent elevation (`--control-shadow`, ~5% black, verified live) — a treatment no other preset's controls have. Buttons stay shadow-free; hover/active/focus-visible are unchanged from the shared Button component (opacity-based hover, press nudge, ring focus). Cards keep the shared restrained shadow.
- **Light-mode character:** pure white background, distinct from `slate`'s soft off-white.
- **Dark-mode character:** a flat, near-black neutral (no blue undertone), with the same blue primary reused unchanged from light mode.
- **Works especially well for:** products that want the most conventional, least-opinionated "blue SaaS" starting point — deliberately safer/plainer than `slate`'s own slightly warmer default.

### `mono`

*(Materially reworked this round — see Section 22.)*

- **Visual intent:** terminal/technical precision — no longer "black and white" (that territory now belongs to `neo-brutalism`); `mono`'s identity is **typographic and geometric**, not about contrast extremity.
- **Neutral character:** a true black-and-white anchored ramp, but the accent is a **neutral gray**, not black — "one accent, used sparingly" (Principle 4) taken to its most literal, understated conclusion.
- **Typography:** **the entire UI — headings, body, labels, buttons — set in Geist Mono**, a monospace face. This is the preset's real signature.
- **Radius:** **0rem, exactly** — the only preset at a literal, exact zero.
- **Border / shadow:** shared 1px border weight; overlay shadow dropped entirely (`box-shadow: none` on popovers/selects) — elevation communicated by contrast and borders only.
- **Light-mode character:** true white background, neutral gray primary, near-black text.
- **Dark-mode character:** near-black background, same neutral gray primary, near-white text — deliberately without any neon/glow treatment.
- **Works especially well for:** developer-facing surfaces, CLIs-adjacent tools, and any product whose own brand already has a "terminal" identity.

### `starry-night`

- **Visual intent:** deep blue with elegant, literary contrast and a warm gold secondary presence.
- **Neutral character:** cool blue-gray, with a visibly bigger background↔card step than `slate`, giving more perceptible depth.
- **Accent character:** a deep, elegant blue (hue ≈263) — darker/richer than `slate`'s more muted blue. A warm gold `secondary` carries the reference's "warm presence" without touching `ring` or `primary`.
- **Typography:** **Libre Baskerville, a serif** — set as the preset's entire structural typeface, exactly as the official reference does. This is the single most perceptible typographic break in the collection: headings and body copy both render in a serif face.
- **Foreground pairing:** primary text is a **warm cream** in light mode, **warm gold** in dark mode — never plain white, matching the official reference directly (Section 22).
- **Radius:** default (0.5rem, per official) — the personality here is typography and color, not shape.
- **Border / shadow:** shared weight/treatment.
- **Light-mode character:** a warm cream primary-foreground against the deep blue primary is the one deliberate warm touch in an otherwise cool, literary palette.
- **Dark-mode character:** the warm gold secondary becomes a genuine glowing accent against the deep blue-violet background — without ever becoming the focus ring or primary action color (Proteus keeps `ring = primary`; official ties ring to the gold secondary instead — see Section 22 for the reconciliation, including a documented, only-partially-closed focus-ring-contrast gap in this specific mode).
- **Works especially well for:** professional tools that want a confident, literary, elegant blue identity with one deliberate warm accent for secondary emphasis (e.g. "saved," "featured," "starred" states).

### `bold-tech`

- **Visual intent:** technological, contemporary, expressive — the most saturated, most confident preset that still isn't neon.
- **Neutral character:** crisp, cool, very low-chroma near-white/near-black base — quiet on purpose, so the accent reads as loud by contrast rather than the whole palette being loud.
- **Accent character:** very high-chroma violet (hue ≈293) — reused identically in both light and dark mode, exactly as the official reference does (not brightened for dark, unlike most other presets).
- **Typography:** **Roboto** — a real, adopted structural-typeface change from Inter.
- **Radius:** 0.625rem (corrected this round from an earlier guess of 0.5rem to match the official reference).
- **Shadow:** the one preset (besides `neo-brutalism`) with a genuinely non-default shadow — a **soft, low-opacity violet-tinted ambient shadow on overlays** (popovers/selects), reinstating the official reference's colored-shadow character in a bounded, non-"neon" form (Section 22). Cards and static surfaces are unaffected.
- **Border:** shared weight.
- **Light-mode character:** true white with the violet as the only source of chroma.
- **Dark-mode character:** the same violet against a cool near-black — energetic without any glow/neon effects beyond the bounded overlay shadow above.
- **Distinguish from `violet-bloom` below:** `bold-tech` is energetic/electric/sharp (crisper radius, Roboto, higher chroma); `violet-bloom` is soft/refined/round (the roundest radius in the collection, Plus Jakarta Sans, lower chroma). Same hue family, opposite temperament.
- **Works especially well for:** developer tools, technical products, and AI/infra products that want to feel cutting-edge without tipping into cyberpunk decoration.

### `neo-brutalism`

*(Refined this round after direct human visual review flagged the previous pass as unpleasantly heavy — see Section 22.)*

- **Visual intent:** deliberately the most different preset in the collection — geometric, graphic, high-contrast — but **refined**, not a caricature of the style.
- **Neutral character:** true pure black/white at the extremes (`oklch(0 0 0)` / `oklch(1 0 0)`) — the starkest neutral base Proteus ships.
- **Accent character:** a bold, saturated blue primary (deliberately kept different from the official reference's red-orange, so it never sits at nearly the same hue as Proteus's shared red `destructive` — official avoids that collision only because *it* reuses black/white for `destructive` instead of red) plus a bold yellow `secondary`.
- **Typography:** **DM Sans** — a real, adopted structural-typeface change.
- **Radius:** the tightest in the collection (0.1875rem) — small but deliberately not zero.
- **Border:** heavier (2px vs. the shared 1px) — but **scoped to interactive controls only** (button, input, select trigger), not to cards, dividers, tables, or shell chrome. This scoping is the core of this round's refinement: the previous pass applied the heavy border to every bordered element on the page, which read as "a pile of heavy boxes."
- **Shadow:** a graphic, hard-edged, offset shadow — also scoped to controls only, smaller offset than the previous pass (2px, down from 3px), with a subtler 1px press-down effect on `:active`. Cards and popovers no longer carry any shadow at all.
- **Light-mode character:** pure white/black with the blue and yellow doing all the graphic work, expressed through a small number of clearly graphic *controls* rather than the whole page.
- **Dark-mode character:** pure black/white inverted, same accents, same refined scoping.
- **Works especially well for:** marketing-adjacent internal tools, hackathon/prototype-flavored products, or any product that wants to loudly signal "not just another SaaS dashboard" — now without fatiguing the eye on every screen.

### `violet-bloom`

- **Visual intent:** soft, modern, elegant, welcoming violet — the calmest and roundest preset in the collection.
- **Neutral character:** a warm-leaning near-white background (subtle warm undertone, unlike the collection's other violets' cool neutrals) paired with violet-tinted surfaces.
- **Accent character:** a softer, warmer, more magenta-leaning violet (hue ≈300) at lower chroma than `bold-tech`'s electric violet — gentle rather than assertive.
- **Typography:** **Plus Jakarta Sans** — adopted, matching the official reference (shared with `northern-lights`, which uses the same face for an unrelated reason — see that entry).
- **Tracking:** a tightened **-0.025em letter-spacing**, adopted directly from the official reference via a scoped rule — a small, cheap, faithful typographic touch.
- **Radius:** **1.25rem** — the roundest in the collection. Deliberately reined in from the official reference's 1.4rem (Principle 2, "sofisticada sem ostentação" — going all the way to 1.4rem risked reading as novelty rather than warmth) but far closer to the reference's real roundness than an earlier, over-conservative 0.875rem guess.
- **Border / shadow:** shared weight/treatment — this preset's personality is entirely typography, color, and shape, not structure.
- **Light-mode character:** its clearest expression — warm, soft, round.
- **Dark-mode character:** the same soft violet glows gently against a warm-neutral dark background.
- **Works especially well for:** consumer-adjacent or wellness/creative-leaning products that want warmth and approachability without sacrificing the rest of Proteus's professional restraint.

### `cosmic-night`

- **Visual intent:** deep, atmospheric, technological — the collection's most deliberately "layered" dark experience.
- **Neutral character:** indigo-leaning violet (hue ≈285–291).
- **Accent character:** a luminous indigo-violet primary, brighter/more luminous in dark mode — the "glow" is achieved through the color's own lightness/chroma, never a literal CSS glow/shadow effect.
- **Typography:** Inter — matches the official reference exactly (this preset's identity is entirely color/depth, not typography).
- **Radius:** 0.5rem (corrected this round to match the official reference precisely).
- **Surface behavior:** the biggest background→surface→card lightness step of any preset in dark mode (three clearly distinct visible layers) — the concrete mechanism behind "atmosphere," not a shadow trick.
- **Border / shadow:** shared weight; shared restrained shadow — the official reference's colored/indigo-tinted shadow was **not** adopted here (unlike `bold-tech`), since the layering effect above already carries the atmosphere without needing a decorative shadow, and this preset's brief specifically calls for no glow/glassmorphism.
- **Light-mode character:** a genuinely designed cool lavender surface — coherent and usable on its own, not a hasty inversion of the dark mode.
- **Distinguish from `starry-night` above and from the retired `midnight-bloom`:** `cosmic-night` is Inter-set, indigo-leaning, and depth-driven; `starry-night` is serif-set, blue-with-gold, and contrast-driven. The two no longer share a typeface, which alone makes them unmistakable — the main reason `midnight-bloom` (which sat, untyped, in the same violet-dark territory as `cosmic-night`) was judged redundant and retired.
- **Works especially well for:** data/infra/observability products whose primary, most-used surface is dark mode, where a genuine sense of depth matters more than a bright, branded light mode.

### `northern-lights`

*(Corrected this round after both human visual review and official TweakCN data — see Section 22.)*

- **Visual intent:** fresh, technological, light — an airy, multi-hued counterpoint to `supabase`'s single concentrated green (the collection's other green-accent preset, replacing the comparison this section previously drew against the now-retired `emerald`).
- **Neutral character:** very light, minimal-chroma base; `muted` carries an unusual warm tan tint (adopted from the official reference) rather than the more common cool gray.
- **Accent character:** a cyan-leaning grass green (hue ≈150–152) — cooler and less concentrated than `supabase`'s mint. A distinct sky-blue `secondary` and a cyan `accent` hover tint carry the reference's green/blue/cyan "aurora" relationship across multiple semantic slots (Principle 4 still holds: exactly one `primary`).
- **Typography:** **Plus Jakarta Sans** — adopted, matching the official reference (shared with `violet-bloom`, for an unrelated reason: two different presets independently referencing the same real-world typeface).
- **Radius:** 0.5rem — corrected this round to the *authoritative* official value, which is actually **tighter** than the previous build's 0.625rem guess, despite a human reviewer's impression from the live tweakcn.com site that it read "rounder." That impression most likely came from button padding/sizing rather than the radius token itself; the authoritative repository value was followed per this document's own precedence rule (Section 22).
- **Foreground pairing — corrected:** **`primary-foreground` is white in both light and dark mode**, exactly as the official reference specifies. The previous build used dark text in light mode; that was a real bug, now reversed.
- **Contrast divergence:** official's exact primary hue/lightness only reaches ≈3.05:1 contrast with white text (fails WCAG AA 4.5:1). `primary` was deliberately darkened/more saturated than official, in the same hue family, specifically so white text passes AA — verified empirically (Section 16/22).
- **`success` vs. `primary`:** keeps its own bespoke tuning (a legacy of the previous build, now more necessary than ever) — official's primary hue (≈150) sits even closer to the shared `success` hue (145) than the previous build's invented hue (178) did, so hue separation alone was never going to be enough here.
- **Works especially well for:** climate/sustainability, analytics, or infrastructure-monitoring products that want a fresh, light, technical feel with a genuinely multi-hued palette rather than one concentrated signature color.

### `supabase`

*(New this round — based on the official TweakCN "Supabase" preset, not on the Supabase brand's own live site.)*

- **Visual intent:** the collection's other "signature green," but concentrated and confident rather than airy — the direct counterpart to `northern-lights`'s multi-hue freshness.
- **Neutral character:** clean near-white/near-black base, minimal tint.
- **Accent character:** a bright, confident mint green in light mode; in dark mode, Proteus uses a **brighter** green than the official reference's very dark value — see the contrast divergence below.
- **Foreground pairing — an important preserved fidelity point:** light-mode `primary-foreground` is **dark**, not white, exactly as official specifies — because the mint-green primary is genuinely too light for white text to pass contrast, which the official reference's own authors clearly already accounted for. Proteus follows that reasoning rather than "fixing" it into something the reference never intended.
- **Typography:** **Outfit** — adopted, a distinctive geometric sans not used by any other preset.
- **Tracking:** a loosened **+0.025em letter-spacing**, adopted directly from the official reference via a scoped rule.
- **Radius:** 0.5rem, matching the official reference.
- **Contrast divergence (dark mode):** official decouples `ring` (a bright green) from its own very dark `primary`, almost certainly because that dark green would be nearly invisible as a focus ring against a near-black background (calculated ≈2.5:1, below the 3:1 minimum). Proteus's `ring = var(--primary)` invariant doesn't allow that decoupling, so `primary` itself was kept brighter than official's exact dark-mode value here — trading some darkness/fidelity for real keyboard-accessibility (Section 16/22).
- **Works especially well for:** developer-tool/technical products that want a distinctive, concentrated green identity out of the box.

## 6. Typography

- **Foundation family:** Inter (variable font) — Proteus's own default, used by `slate`, `modern-minimal`, and `cosmic-night`.
- **Fallback stack (Inter):** `Inter, "SF Pro Text", "Segoe UI", system-ui, -apple-system, sans-serif`.
- **Type scale:** a single modular scale (~1.125–1.2 ratio) with a small, fixed set of steps — roughly `xs / sm / base / lg / xl / 2xl / 3xl` — reused everywhere, by every preset. No screen, and no preset, invents its own font size.
- **Weights:** 400 (body), 500 (emphasis/labels), 600 (headings, active nav, buttons), 700 reserved for rare, large display use, as a shared baseline. A preset with its own typeface (below) may lean on that face's own natural weight range instead where it reads better (e.g. Libre Baskerville's regular/bold pair), but never invents an *additional* numeric step beyond what Section 6 already allows.
- **Line-height:** 1.5 for body copy, 1.3–1.35 for headings, tightening slightly as size increases — shared by every preset regardless of typeface.
- **Hierarchy:** driven primarily by weight and size together, not color. Muted-foreground is used for secondary text; color alone is never the only signal of hierarchy or state (accessibility baseline, Section 14).

### Typography is now a preset-controllable trait (v0.4)

Earlier versions of this document kept typography identical across every preset as a hard rule. Direct human visual review of that build found it a major reason presets "felt like palette swaps" — color changed, nothing else did. **As of v0.4, a Theme Preset may declare its own structural typeface**, provided it is:

- backed by real research (a genuine, named typeface used by that preset's actual visual reference — `docs/design/research/TWEAKCN_PRESET_REFERENCE.md`), never an invented approximation;
- loaded self-hosted via `next/font/local` from WOFF2 files committed in `apps/web/app/fonts/` (or an equivalent self-hostable mechanism) — no request to an external font service at build time or at runtime, consistent with `AGENTS.md`'s self-hostability principle, and with its license recorded in `THIRD_PARTY_NOTICES.md` and `docs/licenses/`;
- applied as a full replacement of the structural sans face for that preset (not a second family mixed into the same screen) — Proteus does not become a "two structural fonts on one page" system;
- limited to what's needed: six of ten presets currently have a distinct face; the other four (`slate`, `modern-minimal`, `cosmic-night`, and the default itself) share Inter because their own research showed no distinct typographic identity to preserve.

| Preset | Structural typeface |
|---|---|
| `slate`, `modern-minimal`, `cosmic-night` | Inter (shared default) |
| `mono` | Geist Mono (monospace, whole UI) |
| `starry-night` | Libre Baskerville (serif, whole UI) |
| `bold-tech` | Roboto |
| `neo-brutalism` | DM Sans |
| `violet-bloom`, `northern-lights` | Plus Jakarta Sans |
| `supabase` | Outfit |

All seven faces are loaded upfront in `apps/web/app/layout.tsx`, each as its own self-hosted `next/font/local` variable backed by a committed WOFF2 file in `apps/web/app/fonts/` (Latin subset, which covers Portuguese accents; SIL Open Font License 1.1); switching presets only swaps a CSS custom-property indirection (`--font-sans`) to point at a different, already-loaded face — no additional network request, no flash of unstyled text, and no layout instability on switch (verified, Section 22). The cost is that every preset's face is preloaded regardless of which one is active; accepted for this evaluation build, flagged as a candidate for per-preset lazy-loading later.

`font-serif`/`font-mono` values were also captured per preset during research but are **not** currently wired into any rendered element — nothing in the Overview screen uses serif or monospace treatment, and Section 17's "don't redesign Overview" instruction stood. Wiring them is deferred until real content needs them.

**Rationale / rejected alternatives (Inter, v0.2 research, still governs the shared default):** `ui-ux-pro-max`'s "Minimal Swiss" pairing (Inter/Inter, tagged "minimal, clean, swiss, functional, neutral, professional") matches Proteus's baseline brief and was **adopted** for the shared default. "Enterprise SaaS Mobile"/"Friendly SaaS" (Plus Jakarta Sans) and "Modern Professional" (Poppins/Open Sans) were **rejected** as the *default* specifically because both faces are currently the most overused in AI-generated/template SaaS UI — that reasoning still holds for Proteus's own baseline identity. It does **not** block a *specific, curated preset* from using Plus Jakarta Sans (`violet-bloom`, `northern-lights`) when that is the real, researched typeface of the visual reference that preset is deliberately evoking — using it in one bounded, well-reasoned preset is a different decision than adopting it as Proteus's own voice.

## 7. Spacing and Density

- **Scale:** 4px base unit, standard Tailwind-compatible steps (4/8/12/16/24/32/48/64...). No arbitrary one-off spacing values in component work.
- **Rhythm:** vertical rhythm inside a content region follows the scale consistently (e.g. 24px between sections, 16px between related fields, 8px between a label and its control).
- **Default density:** "comfortable" — generous padding, comfortable row heights, whitespace used to group related content instead of borders/cards.
- **Compact mode:** an explicit, opt-in density variant for data-heavy screens (Section 13) — tighter row height and padding on tables/lists specifically. Compact is a deliberate mode a screen or user chooses, never the silent default, and never applied to forms or primary content, only to dense tabular/listing surfaces.

Spacing is a shared foundation scale (Section 4) — identical across all ten Theme Presets. No preset changes the scale, rhythm, or default density.

## 8. Shape

Shape is an area of the token system where presets are allowed real, visible variation — precisely because color alone proved insufficient to keep ten presets from feeling redundant (Section 4). Three parameters may vary, each within its own curated ceiling; none of the three ceilings themselves are preset-adjustable, and none of the three parameters may be used to change layout, spacing, functional sizing, structure, behavior, or accessibility.

- **Border radius:** one bounded, curated range shared by every preset, from **`0rem`** (exact — `mono`) to **`1.25rem`** (the softest — `violet-bloom`). This range widened in v0.4 (previously `0.125rem`–`0.875rem`) because direct research into several official references showed genuinely more extreme values than the earlier ceiling allowed (`mono`'s real identity calls for an exact zero; `violet-bloom`'s reference sits at `1.4rem`, which Proteus reins in to `1.25rem` rather than matching outright — Section 22). Each preset (Section 5) sits at one specific value within the range as its base radius; every Tailwind radius utility derives from that single number (Section 4), so a preset shifts its whole radius family together, never independently per component. No preset may sit outside `0rem`–`1.25rem`, and no screen introduces a radius value its active preset doesn't already derive. Current spread: `mono` (0rem) < `neo-brutalism` (0.1875rem) < `modern-minimal` (0.375rem) < `bold-tech` (0.625rem, shared with `slate`) < `starry-night`/`cosmic-night`/`northern-lights`/`supabase` (0.5rem) < `violet-bloom` (1.25rem).
- **Borders:** hairline (1px) is the shared default weight. **One preset, `neo-brutalism`, deliberately uses a heavier 2px weight** — but, as of this round's refinement, **scoped to interactive controls only** (button, input, select trigger), not to cards, dividers, tables, or shell chrome (a v0.3 version applied it to every bordered element on the page, which read as "a pile of heavy boxes" on human review — Section 22). Implemented as a single scoped CSS rule keyed to shadcn's `data-slot` attributes, not a component fork. No other preset varies border weight; contrast/opacity against the neutral ramp is still each preset's normal way of expressing more or less "presence" in its borders. Borders define structural boundaries, not decoration; prefer a border over a shadow to separate flat regions.
- **Shadows:** reserved for genuine elevation above the page (dropdowns, popovers, dialogs, toasts) in every preset — never for static cards or panels sitting on the same plane as the page, with one narrow documented exception below. The shared default is the restrained shadcn baseline. **Three presets vary this deliberately:** `mono` drops overlay shadow entirely (relies on contrast/border instead); `bold-tech` adds a soft, low-opacity violet-tinted ambient shadow on overlays only (reinstating its reference's colored-shadow character in a bounded, non-"neon" form — Section 22); `neo-brutalism` uses a graphic, hard-edged offset shadow, scoped to controls only (not cards/popovers, as of this round's refinement) — border-token-colored and bounded in opacity rather than the source reference's fully-opaque, zero-blur extreme. No preset may introduce a heavy, high-contrast "floating card" shadow purely for decoration; that ceiling is not preset-adjustable, and amplified shadow is reserved for personas that specifically call for it, not a default lever.
- **Separators:** thin `border`-colored rules for dividing related content within a container; whitespace preferred over a separator when the grouping is already visually clear.
- **Control/card radius and shadow (`--control-radius`, `--card-radius`, `--control-shadow`):** reusable semantic tokens, introduced in Section 22.1 for `modern-minimal` alone, then generalized in Section 22.5/23 once live inspection confirmed the underlying radius split (`radius − 2px` for Input/Select-trigger, `radius + 4px` for `.bg-card`) is a universal shadcn/TweakCN component convention, not a `modern-minimal`-only trait. The consuming CSS is a single fallback chain (e.g. `var(--control-radius, var(--radius-lg))`) applied without a `data-theme` scope — a preset that never sets these tokens renders exactly as before; all ten presets now set `--control-radius`/`--card-radius`, most also set a preset-tinted or plain `--control-shadow` (`mono` and `neo-brutalism` deliberately set none — Section 22.5/24).
- **Button radius (`--button-radius`), Section 22.2/24:** a third reusable semantic token, scoped to Button alone, so a preset can give Button its own shape independent of Input/Select-trigger (`--control-radius`) and of cards. `modern-minimal` set it first, to a pill/capsule value (`999px`) — a deliberate product decision, not a pixel-measured component fact like `--control-radius` was (no real TweakCN reference ever diverges Button's radius from Input/Select-trigger's). Section 24 extended this into a curated three-way scale for the other nine presets — pill (`violet-bloom`, `northern-lights`, `supabase`), soft-rounded (a literal px value, `slate`/`starry-night`/`bold-tech`/`cosmic-night`), or geometric/no-override (`mono`, `neo-brutalism`, falling through to `--control-radius`) — never a single value forced on everyone.
- **These are also the Product Theme's shape surface (Section 15.1):** `--control-radius`, `--card-radius`, `--button-radius`, and `--control-shadow` are on the named list of tokens a future Product Theme may override on top of its base preset, alongside color and typography — the same fallback-chain mechanism that lets a preset opt into a distinct value without touching the other nine already generalizes cleanly to a product-scoped override.
- **Button proportion and hover (`--button-height`, `--button-padding-x`, `--button-primary-hover`), Section 22.3:** three more Button-scoped tokens, added when a pill button at Proteus's existing button dimensions read as a "clickable badge." The first two are applied only to Button's text sizes (never its icon sizes, which must stay square); the third replaces an opacity-composited hover with a fixed, deliberately-darker solid where the composite read as too subtle. `modern-minimal`'s outline-variant hover additionally reuses the already-existing `--accent`/`--accent-foreground` pair (no new token needed) in place of the default `hover:bg-muted`, because this preset's `--muted` sits unusually close to its `--background`. All of it scoped to `modern-minimal` only.

**Research note:** the "Minimalism & Swiss Style" result from `ui-ux-pro-max` (v0.2 research) suggested `--border-radius: 0` and `--shadow: none`. That philosophy (radius minimal and consistent, shadow near-zero) was **adopted**; a hard universal zero radius was originally **adapted** into a small-but-nonzero minimum for every preset — v0.4 revisits that adaptation specifically for `mono`, whose real researched identity calls for an exact `0rem`, while every other preset still keeps a nonzero minimum. `neo-brutalism` remains, deliberately, the one preset closest to a heavy-shadow, tight-radius "maximal" treatment — refined in intensity this round, not in kind.

## 9. Iconography

- **Style:** single-weight line/outline icons only, consistent stroke width, no filled or duotone icons mixed in, no illustrative/decorative icons anywhere in the product chrome.
- **Usage rule:** every icon either replaces a label in a space-constrained control (with an accessible name, Section 14) or reinforces an adjacent label — never used purely as visual filler or "to make a section feel more designed."
- **Recommended library:** Lucide. This is a general best-practice recommendation, **not** sourced from `ui-ux-pro-max` — a direct query against its icon database returned no matches for "minimal neutral professional icon set" or a broader retry, and per the skill's own instructions that absence is reported rather than papered over. Lucide fits because it ships as the default icon set alongside shadcn/ui (Section 12's raw-material note), is MIT-licensed and self-hostable (consistent with `AGENTS.md`'s "own the runtime" principle), and is a pure line-icon set matching the style rule above.

Iconography is shared across all ten Theme Presets — icon style and library do not vary by preset; only the currently-active `foreground`/`muted-foreground` color they inherit does.

## 10. Motion

- **Default posture:** motion communicates state change or spatial relationship; it never exists to make the interface "feel alive."
- **Acceptable:** short (150–250ms), subtle (small opacity/translate/scale deltas, generally under ~2–4px or ~2% scale), transform/opacity-only transitions on hover, focus, open/close, and loading states. `prefers-reduced-motion` disables all non-essential motion and renders the end state immediately.
- **Not acceptable:** scroll-triggered reveals, parallax, magnetic/cursor-follow effects, elastic/bouncy easing, looping/ambient animation, and any animation whose only purpose is to demonstrate that animation was implemented.

Motion timing, easing, and this acceptable/not-acceptable boundary are identical across all ten Theme Presets (Section 5) — presets change color, surface, radius, border, and (for two of them) shadow treatment, never how anything moves.

**Research note:** `ui-ux-pro-max`'s motion data separates hover micro-interactions into three tiers. **Adopted** the "Subtle" tier (150–200ms, `power1.out`, <2px displacement, transform/opacity only, reduced-motion aware) as the default ceiling for everyday controls, and accepted the "Standard" tier (200–300ms, small lift + scale) as usable specifically for card/clickable-surface hover feedback. **Rejected** the "Complex" tier (mousemove-driven magnetic pull, elastic easing) outright — it is exactly the kind of purpose-free, attention-seeking motion the brief prohibits, and the skill's own guidance already warns against applying it to more than one or two focal elements per screen, which is itself a sign it doesn't belong in a neutral foundation at all.

## 11. Application Shell Principles

*(Implemented in `apps/web` — see Section 20 for what was actually built and verified.)*

- **Top bar:** slim, low-height, holds only global concerns — product identity slot (Section 15), global search/actions if present, and account/session control. It does not duplicate page-level navigation.
- **Sidebar:** primary navigation between modules. It must stay visually secondary to content: narrow, low-contrast against `surface`, no heavy branding block, no oversized icons. **The sidebar must never dominate the composition** — content width and clarity take priority over navigation real estate. Collapsible to an icon-only rail for reclaiming width, never removed outright on desktop.
- **Main content:** the primary visual weight of every screen. Generous margins, one clear content column (or explicit multi-column layout when the content genuinely needs it), never squeezed to accommodate sidebar/top-bar decoration.
- **Page header:** page title, optional short description, primary page-level action(s), and breadcrumbs only when hierarchy is genuinely 3+ levels deep (per `ui-ux-pro-max`'s navigation guideline — adopted as-is). No page header duplicates information already in the sidebar.
- **Navigation:** flat where possible; grouped sections only when the number of modules genuinely requires it. Active state is communicated by weight/background + accent, never by color alone.
- **Responsive behavior:** sidebar collapses to an overlay/drawer below a defined breakpoint; top bar remains persistent (sticky) with content padded to compensate for its height, never overlapped (adopted directly from `ui-ux-pro-max`'s sticky-nav guideline); tables and dense layouts reflow per Section 13 rather than shrinking text.

The shell's structure, behavior, and proportions are identical across all ten Theme Presets and every product accent override — only its colors and surface/shape treatment change (Section 4).

## 12. Component Philosophy

Proteus does not define a large bespoke component catalog. **shadcn/ui is the raw material**; Proteus's job is a consistent set of usage conventions on top of it, not a competing design language.

- **Buttons:** a small fixed set of variants (primary, secondary, ghost/subtle, destructive) and sizes. One primary action per view/section; everything else is secondary or ghost.
- **Inputs / Selects:** consistent height and label placement across the app; labels are always visible (never placeholder-as-label, per accessibility baseline); helper/error text has a fixed, predictable position beneath the control.
- **Dialogs:** reserved for focused, blocking decisions or short forms — not as a dumping ground for content that deserves its own page.
- **Dropdowns:** used for choosing among known, bounded options or contextual actions — not as a substitute for in-page navigation.
- **Tables:** the primary vehicle for structured data (Section 13); consistent row height, alignment, and truncation rules across the app.
- **Cards:** used to group one discrete, self-contained unit of content — not as the default wrapper for every block on a page. A page that is "all cards" has failed this principle.
- **Badges:** status/category indicators only, never a substitute for a button.
- **Alerts:** page/section-level, persistent-until-dismissed or resolved messaging — distinct from toasts.
- **Empty states:** always explain what belongs here and, where applicable, offer the one action that fills it — never just an icon and a gray sentence.
- **Loading states:** skeletons for content that has a known shape (adopted from `ui-ux-pro-max`'s shadcn guidance: skeleton over spinner whenever the eventual layout is known); spinners reserved for short, shape-unknown operations (e.g. a button submitting).
- **Skeletons:** match the real content's approximate geometry to avoid layout shift on resolve.
- **Toasts:** transient, non-blocking confirmations, always mounted once at the root layout (adopted from `ui-ux-pro-max`'s shadcn guidance) — never per-page.
- **Forms:** grouped by logical section with clear section headings on longer forms; validation errors appear next to their field, not only summarized at the top (Section 14).

No Theme Preset requires a different implementation of any component listed above — a preset changes the tokens a component consumes (Section 4), never the component's structure, variants, or behavior.

## 13. Data-Heavy Screens

- Filters live in a single, predictable, persistent location (a filter bar or panel) — never scattered per-column with inconsistent controls.
- Default density is comfortable; compact density (Section 7) is available as an explicit toggle for tables specifically, not forced.
- Wide tables scroll horizontally within their own container; they never break the page layout or force the whole viewport to scroll sideways (adopted from `ui-ux-pro-max`'s responsive-table guideline).
- Bulk actions use multi-select plus a single contextual action bar rather than repeating an action per row (adopted from `ui-ux-pro-max`'s data-entry guideline).
- Pagination or virtualization is used deliberately for large datasets; "load everything and let the browser figure it out" is not an acceptable default.
- Every dense screen keeps one clear primary read: sorting, grouping, and emphasis (weight/color) establish what matters most at a glance rather than presenting every column with equal visual weight.

## 14. Accessibility

Baseline, non-negotiable for any Proteus-level UI, and independent of which Theme Preset or Color Mode is active:

- **Contrast:** minimum 4.5:1 for body text, 3:1 for large text and meaningful UI graphics/focus indicators — verified per preset, per mode (Section 5), not just once for a default combination. As of v0.4 this is verified with a canvas-based contrast tool (renders each token's computed color to a `<canvas>` and reads back resolved sRGB bytes) rather than reading `getComputedStyle` colors directly — Chrome can return unparsed `oklch()` strings from the latter, which silently produced meaningless results in an earlier attempt at this check (Section 22). All ten presets × both modes were re-verified against `background`/`card`/`popover`/`primary`/`secondary`/`muted`/`accent`/`destructive`/`success` foreground pairs this round; every pair passes 4.5:1, with divergences from a preset's literal reference values documented where a fix was needed (Section 22).
- **Focus:** every interactive element has a visible focus indicator (the `ring` slot, always `= primary`); focus is never removed for aesthetic reasons. `ring` contrast against `background` was also verified (WCAG 1.4.11's 3:1 non-text threshold) — nine of ten presets/mode combinations pass; `starry-night`'s dark mode has one documented, only-partially-closed residual gap (Section 22) rather than a silently accepted failure.
- **Keyboard navigation:** every action reachable by pointer is reachable by keyboard, in an order that matches the visual layout; no keyboard traps.
- **Reduced motion:** `prefers-reduced-motion` is honored globally — non-essential motion is skipped and the end state rendered immediately.
- **Semantic HTML:** real interactive elements (`button`, `a`, form controls) and correct heading hierarchy (no skipped levels, no headings used purely for styling).
- **Target size:** minimum 44×44px hit area for interactive controls, with adequate (8px+) spacing between adjacent targets.
- **Error messages:** specific, field-adjacent, and phrased as what to do — never a generic "invalid input," and never conveyed by color alone.

## 15. Product Theming

This is the contract between Proteus (the foundation) and any consuming product — it exists precisely because `AGENTS.md`'s fundamental rule ("Proteus must never know Acme CRM") has a visual dimension too. This contract has these named layers: **Theme Preset** (Proteus's own, versioned, ten official options), **Product-Registered Preset** (the Final Preset Contract, Section 15.2 — a product's own ADDITIONAL, standalone preset(s), composed alongside Foundation's ten, never replacing them), **Product Theme** (a product's own token-override DIFF on top of one preset, Section 15.1 — a different mechanism from a Product-Registered Preset; still architecture/documentation only, not yet implemented at runtime), and **Color Mode** (light/dark/system, orthogonal to all of the above).

**A consuming product MAY override:**

- Product name and wordmark.
- Logo (top bar / auth screens / favicon slot).
- Favicon.
- **Which preset is active by default** — any preset in the AVAILABLE catalogue (Foundation's ten, plus whatever the product itself registered under Section 15.2), fixed centrally via `PROTEUS_THEME_PRESET` (default `slate`), read at request time by `apps/web`'s root layout (no rebuild). Choosing a default never reduces or replaces the available catalogue — see Section 15.2. The interactive preset picker is a Proteus demo/development affordance, gated by `PROTEUS_THEME_PRESET_SELECTOR` (default `false`, and additionally hidden whenever the available catalogue has only one entry, regardless of this flag) — end users still get the independent Light / Dark / System control. This is product-owner configuration, not an installer question; see `.env.example` and `docs/INSTALL.md`.
- **Additional presets of its own** — the Final Preset Contract (Section 15.2): a product may register one or more standalone presets alongside Foundation's ten, through one sanctioned composition seam. This is separate from, and does not require, a Product Theme.
- **The "Powered by Proteus" footer signature** — on by default, centrally toggled with `PROTEUS_POWERED_BY` and re-pointed with `PROTEUS_POWERED_BY_URL` (both via `@proteus/config`'s `parseProductThemeConfig` — no hard-coded value in any component). A white-label product sets `PROTEUS_POWERED_BY=false`.
- Navigation *content* — module labels, icons per module, ordering, grouping — not the navigation *mechanism* (Section 11 stays fixed).
- Optionally, and only within a vetted, legibility-equivalent allowlist, a **display/brand typeface** for clearly product-branded surfaces (marketing/landing pages, auth screens) — never for application chrome, tables, forms, or system text.
- The named set of design tokens in Section 15.1, via a **Product Theme** — colors (`primary`, `secondary`, `accent`, `background`, `foreground`, `muted`, `border`), font selection and tracking, and control/button/card shape. This is new in v0.5 and replaces v0.4's much narrower "accent-only" override.

**A consuming product MUST NOT override, regardless of Product Theme:**

- The semantic slot structure itself (Section 3) — new slots aren't invented per product; a real gap gets proposed back into this document.
- Foundation's ten official presets (Section 5) — a product may ADD to the available catalogue through the one sanctioned Final Preset Contract seam (Section 15.2), and may choose any catalogue entry as its default, but it may never reduce, remove, or replace Foundation's ten. A Product Theme (Section 15.1) is still never mistaken for a preset — it is a token diff on top of one, not a new catalogue entry.
- The spacing scale (Section 7) or the shared radius/shadow *ceilings* themselves (Section 8) — a Product Theme may move a value *within* the ceiling Section 8 already defines, never past it.
- The motion ceiling (Section 10).
- Component behavior/philosophy (Section 12), component structure/public API (`Button` is `Button` in every product, same props), or the accessibility baseline (Section 14) — a Product Theme is data (tokens), never code, and can't change what a component does.
- The application shell mechanism (Section 11) — a product can relabel and reorder navigation, not restructure where the shell lives.
- `ring`'s derivation — `ring` is always `= primary` (Section 3); a Product Theme that changes `primary` changes `ring` along with it, but cannot decouple the two.
- Adding a second, competing accent color into the shared chrome — one product, one accent.

### 15.1 Product Theme

A **Product Theme** is the mechanism by which a product built on Proteus expresses its own brand identity without Proteus ever encoding that identity anywhere in the foundation. It is not a new Theme Preset, not a fork of one, and not visible to Proteus as anything other than "some tokens are overridden here" — Proteus's own code, presets, and this document never reference a product by name (`AGENTS.md`'s rule, applied to design tokens).

**Definition.** A Product Theme:

- **Selects exactly one Theme Preset as its base** (one of the ten in Section 5) — this choice is required, and it is what supplies every token the Product Theme doesn't explicitly set.
- **Overrides only the tokens it explicitly names.** There is no partial-preset duplication: a Product Theme that overrides `primary` and nothing else still gets every other value — `secondary`, radius, shadow, typography, the works — from its base preset, live, including any future correction Proteus makes to that preset (Section 4's inheritance guarantee).
- **Overrides a token globally by default** — one value, applied regardless of which Color Mode is active. A Product Theme could *in principle* supply a separate light and dark value for the same token, the same way a Theme Preset does (Section 4) — Color Mode would still just resolve which one applies. **This document formalizes that possibility but does not specify or implement it yet**: no mode-specific override mechanism exists today, and building one is future scope, not something this version's architecture assumes will be trivial to bolt on later.
- **Is identified by an opaque handle** (a product/tenant identifier of the *consuming application's* choosing) that Proteus's own code and documentation never interpret — Proteus provides the mechanism, the product provides the identity and the values.

**Customizable tokens.** This is the audited list (v0.5) of tokens a Product Theme may override — every one of them is already a real CSS custom property in `apps/web/app/globals.css` as of this version, consumed by shared components via `var()`, never hardcoded in a component file:

| Category | Tokens |
|---|---|
| Brand color | `--primary`, `--primary-foreground`, `--secondary`, `--secondary-foreground`, `--accent`, `--accent-foreground` |
| Base neutrals | `--background`, `--foreground`, `--muted`, `--muted-foreground`, `--border`, `--input` |
| Typography | `--font-sans` (selection among Proteus's already-loaded typefaces, Section 6 — see constraint below), `--tracking` |
| Control/button shape | `--control-radius` (Input/Select-trigger), `--button-radius` (Button; falls back to `--control-radius` if unset, Section 22.2/24), `--card-radius` |
| Control shadow | `--control-shadow` (Input/Select-trigger elevation; falls back to `none`) |

Not on this list because they are structural, not brand-expressive, and stay fixed regardless of Product Theme: `--radius`'s own scale formulas, `--destructive`/`--warning`/`--success`/`--information` (shared status colors, Section 5's cross-preset legibility guarantee), `--surface`/`--card`/`--popover` (chrome/surface hierarchy — a product recolors its brand, not its information architecture), `--ring` (always derived, never independent), spacing, motion.

**Font constraint.** `--font-sans` can only point at a typeface Proteus has already loaded via `next/font/local` in `app/layout.tsx` (Section 6) — `next/font` requires a static, build-time declaration, so a Product Theme cannot introduce an arbitrary new webfont without a Proteus-level change to that file first. A genuinely new typeface for a product is a request back to Proteus (adds one more committed WOFF2 file, its license, and one more `localFont` declaration, available to every product afterward), not something a Product Theme can inject at runtime today. This is a real, current limitation, stated plainly rather than implied to be already solved.

**Precedence and inheritance (mechanics).** A Product Theme's overrides must win over its base preset's values for exactly the tokens it names — in whichever Color Mode is active, since (Section 4) Color Mode resolves which already-computed value set applies rather than overriding anything itself. Expressed as CSS-selector specificity (the same mechanism Sections 22–25 already use for every preset-level token), this is naturally satisfied by scoping a Product Theme's rule with **both** the preset attribute and a product-identifying attribute on the same element — a compound selector like `html[data-theme="modern-minimal"][data-product-theme]` carries strictly higher specificity than the preset's own `html[data-theme="modern-minimal"]` rule, for any property both declare, regardless of source order; a property the Product Theme rule doesn't mention is simply absent from it and falls through to the preset's declaration undisturbed. The same pattern extended to `.dark` (`html[data-theme="x"][data-product-theme].dark`) gives Color-Mode-aware overrides the correct precedence too. **This mechanism is verified sound by construction — it requires no new architecture beyond what Sections 22–25 already built** for preset-level token overrides (the identical fallback-chain and specificity pattern that lets `modern-minimal` override `--button-radius` while nine other presets don't). No such rule is written today; this paragraph documents how one would be, when a real runtime implementation is scoped.

**Validation obligations, carried over from v0.4's narrower accent override and now explicit for every overridable color:** any Product Theme color override must be checked for accessible contrast (4.5:1 body text, 3:1 large text/`ring`) against **both** light and dark neutrals of whichever preset it's layered onto, and must not collapse the neutral ramp (an override so close to `background`, or so saturated it forces every other slot to compensate, is not a "brand accent," it's a broken theme). This validation is a requirement on whatever future tooling applies a Product Theme, not something this document can enforce by itself.

**Illustrative example (architecture only — no real product is named in Proteus, this is a hypothetical to show the shape of the mechanism):**

```
Theme Preset:  modern-minimal
Product Theme overrides:
  --primary            (brand color, light + dark values)
  --secondary
  --font-sans           (one of Proteus's already-loaded faces)
  --button-radius
Everything else (typography weights, control-radius, card-radius,
control-shadow, background/foreground/muted, spacing, motion, shell) →
inherited from modern-minimal, unchanged.
```

The result is that product's own identity — not a new Proteus preset, and not visible to Proteus as anything more specific than "a Product Theme is active." A second, unrelated product could select the same `modern-minimal` base with entirely different overrides (or `starry-night` with none at all), and both remain equally valid, accessible, on-spec Proteus interfaces — Theme Preset, Product Theme, and Color Mode are three independent decisions, never a single bundled "theme."

### 15.2 Product-Registered Presets (Final Preset Contract)

A separate mechanism from Product Theme (Section 15.1) — implemented, not deferred. Where a Product Theme is a token DIFF layered on top of exactly one existing Foundation preset, a **Product-Registered Preset** is a standalone, ADDITIONAL entry in the available preset catalogue, fully defined by the product itself, sitting alongside Foundation's ten as an equal, independently selectable option.

**The available preset catalogue is always:**

```
Foundation's ten presets  +  whatever the product registers
```

Registering one, two, or any number of Product presets never reduces, removes, or replaces Foundation's ten — the catalogue only ever grows. A product may separately declare one PREFERRED/default preset (`PROTEUS_THEME_PRESET`) from anywhere in that merged catalogue (Foundation's own or one it registered) — choosing a default changes only which entry is active out of the box, never which entries are available or selectable.

**Registration seam.** `apps/web/lib/theme-presets.ts` is the canonical Foundation + Product composition point (the exact pattern ADR-024 already established for the permission registry): it imports Foundation's own `FOUNDATION_THEME_PRESETS` and, when the product has any, its own `productThemePresets` (declared in `proteus.registry.mjs` at the repo root — the same file the product's permissions already live in), and concatenates them, Foundation first. There is exactly one place this composition happens; do not invent a second.

Registering a product preset therefore touches two files — declare the array in `proteus.registry.mjs`, then uncomment the import and the spread in `apps/web/lib/theme-presets.ts` — and that is the sanctioned contract, not an oversight to streamline away. Foundation's own source ships with no real `proteus.registry.mjs` (only `proteus.registry.mjs.example`, copied into place by `proteus create`), so `lib/theme-presets.ts` cannot unconditionally import from it: an always-live import would fail Foundation's own standalone build, and a bundler-resolved dynamic import doesn't avoid that (Next.js resolves a literal dynamic-import path at build time exactly like a static one — there is no build-time-safe way to "import if present"). The two-file, explicit-uncomment shape is the same tradeoff ADR-024 already accepted for `lib/permissions.ts`, applied consistently rather than special-cased for presets.

**Minimal metadata contract.** Foundation only needs enough to render the selector — nothing more:

```
ThemePresetDescriptor = { id, label, swatch: { neutral, accent } }
```

- `id` — a unique preset id; also the `data-theme` attribute value applied to `<html>` when active.
- `label` — the human-readable name shown in the selector.
- `swatch` — two hex colors for the selector's preview dots, the same illustrative-preview convention Foundation's own ten presets already use.

**Foundation does not define or ship a Product-Registered Preset's actual token CSS.** Registering an `id` only makes it a real, selectable catalogue entry — the product is responsible for authoring that id's `html[data-theme="<id>"]` token block itself (the same shape Foundation's own presets use in `apps/web/app/globals.css`), typically appended to that same file after `proteus create`, or in its own imported stylesheet. This is the boundary that keeps Product colors/tokens out of Foundation: Foundation owns the mechanism (the merge, the selector, the resolution/fallback order); the product owns its own identity, entirely outside `packages/*`.

**Resolution order** (persisted user choice wins, then the product's stated preference, then Foundation's own default) — identical whether the winning id is a Foundation preset or a Product-registered one:

1. A valid persisted user preset (in the merged catalogue).
2. The product's declared preferred/default preset (`PROTEUS_THEME_PRESET`), if it is registered and available.
3. Foundation's own default (`slate`).

An id that is no longer in the merged catalogue — a retired Foundation preset, or a Product preset that was since un-registered — falls back through the same order safely; nothing throws.

**Selector visibility.** The interactive picker is gated on the MERGED catalogue's size, not Foundation's alone and not whether the product declared a preferred default: it is shown only when the product enables the affordance (`PROTEUS_THEME_PRESET_SELECTOR`) AND the merged catalogue has more than one entry. A product that registers zero presets and never sets a preference still sees Foundation's ten; a product that registers exactly one and the selector would otherwise show only that one entry sees it hidden as noise, exactly as a single-Foundation-preset product would.

**No product-name hardcoding.** Foundation's own code, presets, and this document never reference a specific product — the descriptors are the only product-specific content, and they are supplied entirely by the product through the one registration seam, never by editing anything under `packages/*`.

## 16. Anti-Patterns

Explicitly prohibited in Proteus:

- Looking like a purchased admin-dashboard template.
- Wrapping every block of content in a card ("card soup").
- Using borders as the default separator instead of whitespace.
- Heavy, high-contrast drop shadows on static/flat elements.
- Gradients used decoratively rather than to solve a real contrast/legibility problem.
- Glassmorphism/blur used as decoration rather than for a genuine overlay-legibility need.
- More than one accent hue competing for attention in the shared chrome.
- Decorative icons that don't label or reinforce an action.
- Visually congested dashboards with no clear primary read.
- Overly stylized display typography in application chrome.
- Animation with no functional purpose (parallax, magnetic cursor effects, ambient/looping motion).
- Exaggerated (pill-everywhere) border radius.
- The generic, interchangeable "AI-generated SaaS" look — indigo/purple gradient hero, emoji-as-icon, oversized rounded cards, Plus Jakarta Sans/Poppins headline, glass navbar.
- Inventing a sixth, ad-hoc Theme Preset, or a one-off preset/mode/accent combination for a single screen or feature, outside Section 4's two defined axes.

## 17. Initial Design Tokens (Conceptual)

Not implemented yet. This is the conceptual grouping a future CSS/Tailwind implementation should follow, structured as the cascade defined in Section 4. Names below are illustrative, not final, and should be reconciled with Tailwind v4's CSS-variable-based theme approach and shadcn/ui's existing variable names when implementation happens.

```
foundation (raw primitives — no meaning yet)
  neutral-{50..900} ramp, per preset
  spacing-unit, radius-unit, shadow-unit
  accent-seed, per preset

semantic (roles — Section 3; values not yet assigned)
  background, foreground
  surface, surface-foreground
  card, card-foreground
  muted, muted-foreground
  border
  primary (= accent), primary-foreground
  ring
  destructive, destructive-foreground
  warning, warning-foreground
  success, success-foreground
  information, information-foreground

theme preset (Section 5 — exactly 10 official values)
  slate (default) | modern-minimal | mono | starry-night | bold-tech |
  neo-brutalism | violet-bloom | cosmic-night | northern-lights | supabase
  → maps every semantic slot to a foundation primitive, per preset,
    including that preset's typography and its position within the
    radius/border/shadow ranges below

color mode (light | dark | system)
  → selects which half of the active preset's mapping renders;
    "system" re-evaluates against the OS preference live

product accent override (optional — Section 15)
  → replaces only primary/accent (+ derived ring) on top of the
    active preset + mode; every other semantic mapping — including
    the preset's typography, radius, border, and shadow — stands
    unchanged

components
  → consume semantic token names only; never a foundation
    primitive, a preset name, or a literal value directly

shared foundation scales (outside the preset/mode cascade, no exception)
  spacing (Section 7), motion (Section 10)
  → identical across all ten presets

preset-controllable axes (curated ceiling fixed once, position varies — Section 4/6/8)
  typography: Inter (shared default) or one of six researched alternate
    faces (Geist Mono, Libre Baskerville, Roboto, DM Sans,
    Plus Jakarta Sans, Outfit)
  radius: 0rem – 1.25rem
  border weight: 1px shared default, one documented 2px exception (controls only)
  shadow treatment: shared restrained default, three documented exceptions
```

## 18. Appearance Selector

*(The selector UI is implemented in `apps/web` for evaluation purposes, per Section 20/21/22 — not yet a finished, customer-facing settings feature. Persistence today goes no further than `localStorage`; the future Settings surface and persistence model described below remain conceptual.)*

**Preset selection is a product-owner concern, not an end-user one (v0.5.2, small runtime change).** The **Theme Preset** control in this selector is now gated by `PROTEUS_THEME_PRESET_SELECTOR` (default `false`) and is a Proteus demo/development affordance — a derived/customer product ships the single preset named by `PROTEUS_THEME_PRESET` (default `slate`, validated against Section 5's list, unknown → `slate`) and does **not** show the picker. When the picker is hidden, any `localStorage` preset value is ignored (the pre-hydration script and the provider both apply the configured preset), so a product can never get stuck on a preset a previous demo run stored. The **Color Mode** control (Light / Dark / System) is unchanged and always shown — it remains a per-browser end-user preference, orthogonal to the product's fixed preset (Section 4). The two concerns — *product owner: which preset* vs *end user: which color mode* — stay strictly separate. All ten presets are preserved.

A future Settings surface exposes exactly the two independent axes from Section 4, and nothing else:

```
Settings
  → Appearance
      Theme        [ Slate | Modern Minimal | Mono | Starry Night |
                     Bold Tech | Neo Brutalism | Violet Bloom |
                     Cosmic Night | Northern Lights | Supabase ]
      Color mode   [ Light | Dark | System ]
```

- Theme and Color mode are always presented as two separate controls — never merged into one combined picker (e.g. never a single flat list containing "Slate Dark," "Slate Light," "Mono Dark"...). This keeps the two-axis model visible to the person configuring it, not just to the architecture.
- The Theme control supports a visual preview of each preset (a small representative sample, not just a text label) before the choice is committed, so the decision is informed rather than a blind label pick. At ten items, the control still stays a single scrollable list with previews — Section 21 records why a grouped or multi-step picker wasn't judged necessary yet, and what would justify revisiting that.
- `System` for Color mode tracks the OS preference and updates live, without requiring a reload.
- Future persistence (e.g. per-user, saved server-side or client-side) is anticipated by this architecture but explicitly **out of scope for this step** — no persistence mechanism, storage key, or default-resolution logic is implemented now.
- A stored preset value that is no longer official (e.g. a legacy `graphite`/`minimal` preference from before v0.3, or a legacy `midnight-bloom`/`emerald` preference from before v0.4) must fall back safely to `slate`, never leave the interface in a visually broken or unstyled state (Section 21/22).
- This selector configures Proteus-level appearance only. It is not a theme builder: it never exposes controls for individual semantic slots, radius, shadow, or typography directly (Section 4's governance — ten curated presets, not a theme builder).

## 19. Design Governance for AI Agents

These rules apply to Claude, Codex, and any other coding agent working on Proteus UI — in addition to, not instead of, `AGENTS.md`.

- Prefer an existing shadcn/ui primitive plus this document's conventions over building a new component from scratch.
- Never introduce a new color value outside the semantic slots in Section 3, or outside the ten official Theme Presets in Section 5. If a screen seems to need one, that's a signal to revisit this document, not to add an arbitrary hex value inline.
- Never introduce a new border-radius, border-weight, or shadow value outside Section 8's shared ranges — and never add a border/shadow exception for a preset that doesn't already have one documented in Section 5/21 without updating this document first.
- Never invent an ad-hoc Theme Preset, or a bespoke preset/mode/accent combination, for a single screen or feature — a genuinely new preset is only ever added through the one sanctioned Final Preset Contract seam (Section 15.2), by the product itself, never inline in a screen or component (Section 16).
- Never let a Product Theme (Section 15.1) touch a token outside the audited list in Section 15.1 — never the neutral ramp beyond what's listed, spacing, motion, or component structure.
- Never implement or modify a preset that only defines one Color Mode — every preset ships both light and dark (Section 5).
- Never create a local, screen-specific styling pattern that diverges from an existing shared one (a one-off card style, a one-off spacing rhythm, a one-off button).
- Never use inline styles as an escape hatch to bypass tokens/utility classes.
- Never change a global token, or a preset's specification, to fix the appearance of a single screen — fix the screen, or propose the change here explicitly and update every consumer.
- Never add a UI/animation/icon library without an explicit decision recorded here or in an ADR — this document's raw material is shadcn/ui plus Lucide (Section 9); anything else is a new dependency decision, not a default.
- Always check both light and dark mode — for whichever preset(s) the change touches — before considering UI work done.
- Always check responsive behavior (at minimum: mobile, tablet, desktop) before considering UI work done.
- Always check the accessibility baseline (Section 14) before considering UI work done.
- When a Section 5 preset specification is ambiguous enough that two agents could reasonably implement it differently, treat that as a defect in this document to fix first — not something to resolve independently in code.
- When adding or changing a preset, check it against its visually nearest neighbors (Section 5 cross-references them explicitly, e.g. `bold-tech` vs. `violet-bloom`, `starry-night` vs. `cosmic-night`, `northern-lights` vs. `supabase`) — a preset that isn't identifiable without reading its label has failed the diversity requirement (Section 4) regardless of how "correct" its individual tokens look in isolation. Color alone is not sufficient evidence of distinctiveness — check typography and shape too (Section 6/8).
- Treat `frontend-design` and `ui-ux-pro-max` as research assistants, never as authorities: their output is a starting point to compare against this document (and, where relevant, `AGENTS.md`/ADRs), not something to apply unreviewed. When they conflict with this document, this document wins unless it is itself updated first.

## 20. Implementation Notes (First Executable Build)

This section records what building the first real tokens/App Shell (`apps/web`) concretely resolved or clarified. It documents outcomes, not new decisions; where the earlier sections and this one appear to conflict, this section wins because it reflects what was actually built and verified.

**Tokens live in `apps/web/app/globals.css`**, as OKLCH custom properties under `[data-theme="<preset>"]` / `[data-theme="<preset>"].dark` selectors, with `:root`/`.dark` (no `data-theme`) mirroring `slate` as the pre-hydration fallback. `--radius` is a single per-preset number; every Tailwind radius utility derives from it, so a preset moves its whole radius family by changing one value.

**Naming clarification (a real ambiguity, now resolved):** shadcn/ui ships its own `--accent`/`--accent-foreground` pair, which in shadcn's own vocabulary is a *neutral* hover/highlight background (e.g. a menu item's hover state) — not a brand color. Section 3's "primary/accent" slot is the Proteus brand-emphasis color and maps only to shadcn's `--primary`/`--primary-foreground`. shadcn's `--accent` is kept equal to `--secondary` (neutral) in every preset/mode. Reading "accent" in this document as "whatever shadcn calls `--accent`" would be a mistake — it always means the Section 3 brand slot.

**`--surface` replaces shadcn's `--sidebar-*` family.** Section 3 already defines a generic `surface` slot for "sidebar, top bar, panels." Rather than also carrying shadcn's separate `--sidebar-background/foreground/primary/accent/border/ring` namespace (meant for its official `Sidebar`/`SidebarProvider` block, which this build does not use — see below), the implementation adds one `--surface`/`--surface-foreground` pair and uses it for both the sidebar and the top bar. Keeping two parallel "chrome" token systems was judged more confusing than useful.

**Sidebar is a plain custom composition, not shadcn's official `Sidebar` block.** `components/shell/sidebar.tsx` (desktop, fixed, `md:` and up) and `components/shell/mobile-nav.tsx` (a `Sheet` below `md:`) both render the same `components/shell/sidebar-nav.tsx` list — one nav implementation, two chrome wrappers. This avoids the official block's own token namespace, cookie-persisted state, and keyboard-shortcut machinery, none of which this evaluation build needs yet. The nav list is deliberately factored out from its chrome wrapper so a future icon-only collapsed rail can reuse it.

**Preset and Color Mode use two independent mechanisms, not one library twice.** Color Mode uses `next-themes` (`attribute="class"`) for its well-tested system-preference and no-flash handling. Theme Preset uses a small purpose-built context (`components/theme/preset-provider.tsx`) plus a blocking inline script in `app/layout.tsx`, because nesting a second `next-themes` provider would shadow the first one's `useTheme()` context — the two axes genuinely needed two different, small mechanisms rather than one reused abstraction.

**`emerald`'s accent vs. `success` distinction (concrete values).** Both are "green," deliberately separated by hue angle, chroma, lightness, *and* context: `primary`/`accent` sits at hue ≈163 (teal-leaning), `success` at hue ≈145–148 (grass-leaning) with higher chroma — a roughly 15–18° hue separation plus a lightness/chroma offset, verified visually side-by-side in the Overview screen's primary button next to a "Completed" status badge in dark mode, where the difference is clearly legible rather than reading as "the same green twice."

**Known gap: control target size.** Section 12/14 call for a 44×44px minimum hit area. shadcn's default control heights (`h-8`/`h-9`, 32–36px) fall short of that. This build bumps the specific controls most likely to be touch targets — the mobile nav trigger, the appearance selector trigger, and the account menu trigger — to 44px explicitly, and uses `size="lg"` (36px) rather than the smaller defaults for standalone page-level buttons. Dense, inline controls still use shadcn's stock (sub-44px) sizing. Closing this gap everywhere is an open follow-up, not resolved by this build.

**Verified visually** (headless Chromium): `slate`+light (default), `graphite`+light, `minimal`+light, `mono`+dark, and `emerald`+light/dark, at desktop (1280px), tablet (820px), and mobile (390px) widths, including the mobile `Sheet` nav opening. No console or runtime errors were observed in any of these combinations. `graphite`+dark, `minimal`+dark, `mono`+light, and `slate`+dark were implemented with the same systematic approach as their verified siblings but were not individually screenshotted in this pass.

## 21. 10-Preset Collection — Diversity Pass

This section records the concrete decisions behind expanding from 5 to 10 official presets (v0.3), why `graphite`/`minimal` were retired, and what the visual review of the resulting collection actually found — including one real bug it caught and fixed.

### Why `graphite` and `minimal` were retired

Both were part of the original 5-preset collection but, in practice, read as too close to `slate` and to each other — exactly the "same dashboard, different primary color" failure this revision exists to prevent (Section 4). Rather than trying to force more personality into two presets whose whole premise was extreme restraint, they were removed from the official collection. Their token blocks were deleted from `globals.css`, their names removed from `THEME_PRESETS` (`components/theme/preset-constants.ts`), and their labels/swatches removed from the Appearance Selector. `slate`, `mono`, and `emerald` were kept unchanged — they were already meeting the bar this revision enforces, so the brief's "don't change them unnecessarily" instruction was followed literally.

### Removal mechanics and legacy fallback

Removing `graphite`/`minimal` from the `THEME_PRESETS` array was the *entire* fix needed for safe fallback — no new fallback logic was written. `isThemePreset()` and `presetAntiFlashScript()` both already checked membership in that array (built for exactly this situation during the original 5-preset implementation); once `graphite`/`minimal` are no longer members, any stored value of `"graphite"`, `"minimal"`, or anything else unrecognized automatically resolves to `slate`. This was verified directly, not assumed: a Playwright script set `localStorage["proteus-theme-preset"]` to `"graphite"`, reloaded, and read `document.documentElement.getAttribute("data-theme")` back — result: `"slate"`. The same check with a nonsense value (`"totally-not-a-preset"`) also resolved to `"slate"`. No user can land on a visually broken/unstyled state.

### New curated variation axes: border weight and shadow treatment

Radius alone (the only variable axis in the 5-preset build) wasn't enough to make ten presets feel distinct — this is part of why the 5-preset collection under-differentiated. Two more axes were opened, each deliberately used by only the preset(s) whose persona calls for it, not spread evenly across all ten (Section 8):

- **Border weight** — `neo-brutalism` alone uses 2px borders (vs. the shared 1px), applied via one scoped CSS rule (`[data-theme="neo-brutalism"] .border, .border-b, .border-r, .border-t, .border-dashed { border-width: 2px; }`) targeting the existing Tailwind border utility classes already present in shell/page markup and shadcn's generated components. No component was forked or given a new prop; the rule is pure CSS cascade.
- **Shadow treatment** — `mono` drops overlay shadow to `none` (unchanged from the 5-preset build); `neo-brutalism` replaces the shared soft shadow with a hard-edged, offset, border-token-colored shadow on buttons, cards, and popovers, plus a small press-down transform on button `:active` for tactile feedback — again pure CSS, scoped by `[data-theme="neo-brutalism"]` and shadcn's existing `data-slot="button"` attribute. Button, Card, and Input remain exactly the same components as every other preset; nothing about their structure, props, or variants changed.

Both ceilings (the maximum border weight, the maximum shadow intensity) are fixed in this document, not per-preset-adjustable — `neo-brutalism` was deliberately given headroom within those ceilings because it is the one preset explicitly meant to be maximal; no other preset may reach for the same treatment without a documented reason.

### Per-reference adaptation, in one place

Section 5's per-preset entries already document what was adopted/rejected from each TweakCN reference (`docs/design/research/TWEAKCN_PRESET_REFERENCE.md`) inline. The consistent pattern across all seven: literal OKLCH/hex values were never copied; hue families and qualitative character (e.g. "warm secondary presence," "atmospheric depth," "loud graphic borders") were preserved; anything that violated a Proteus invariant was corrected at adoption time, not worked around later — `starry-night`'s `ring`/`muted-foreground` decoupled from `primary`/neutral, `neo-brutalism`'s reuse of black/white for `destructive`, `violet-bloom`'s 1.4rem radius, and `bold-tech`/`cosmic-night`'s colored shadows were each identified and deliberately not carried over, with the reasoning recorded in Section 5.

### Visual review findings

Ten presets were reviewed at desktop (1100px), tablet, and mobile widths, in both light and dark mode (20 combinations total), via headless Chromium against the running dev server, plus the Appearance Selector's 10-item list and the legacy-preset fallback above. No console or runtime errors occurred in any combination.

**One real issue was found and fixed:** `northern-lights`'s `success` token was originally left at the shared default value on the theory that its ~33° hue separation from `northern-lights`'s own `primary` (unlike `emerald`, whose primary sits only ~18° from the shared `success`) would be enough on its own. Side-by-side comparison of the Overview screen's "New" button against the activity table's "Completed" badge showed that assumption was wrong specifically in light mode: both `primary` and the shared `success` landed at similar light, pastel lightness values, and hue alone wasn't sufficient to keep them apart at a glance. `northern-lights` now has its own explicit `success` (darker and more saturated than its `primary` in both modes, mirroring how `emerald` already handled this), verified visually to read as clearly distinct after the fix. This is exactly the kind of check Section 4's diversity requirement — and this task's explicit "accent vs. success" review instruction — exists to catch, and it caught a real one.

**Everything else checked out:**

- `bold-tech` vs. `violet-bloom`: unmistakably different in practice — `bold-tech`'s electric, high-chroma violet on a crisp, tight-radius base reads as sharp/energetic; `violet-bloom`'s softer, warmer, more rounded violet reads as calm/welcoming, confirmed at both the button and sidebar-active-state level.
- `midnight-bloom` vs. `cosmic-night`: distinguishable but the closest pair in the collection — both are dark-leaning violets. The differentiation relies on more than hue (radius: 0.75rem vs. 0.625rem; dark-mode layering depth: `cosmic-night`'s background→surface→card steps are visibly larger) rather than color alone, which is a real but acceptable trade-off given they're deliberately from the same visual family; Section 5 cross-references them explicitly so this doesn't need to be rediscovered later.
- `emerald` vs. `northern-lights`: after the `success` fix above, `emerald` reads as one concentrated teal-green signature and `northern-lights` reads as a lighter, airier, genuinely multi-hued (green/blue/cyan, via `secondary`/`information`) palette — confirmed at both the accent and the neutral-ramp level.
- `neo-brutalism` legibility: text contrast is high by construction (pure black/white base); the heavier borders and graphic offset shadow were confirmed legible and not visually noisy at both desktop and mobile widths, including on the smaller stat-card and table layouts.
- Light modes of the more dark-oriented references (`cosmic-night`, `midnight-bloom`): both render as coherent, usable, distinct light surfaces rather than inverted afterthoughts — `cosmic-night`'s cool lavender light mode and `midnight-bloom`'s soft violet-tinted light mode don't read as "the same product" by accident, they read as the light half of a deliberately designed pair.
- The Appearance Selector's 10-item list (Section 18) was confirmed comfortable as a single scrollable `Select` with swatch previews — all ten fit without scrolling at the tested viewport height, and Radix's built-in scroll affordance handles smaller viewports. A grouped or multi-step picker was considered and judged unnecessary at this count; that judgment should be revisited only if the collection grows meaningfully beyond ten.

**Known limitation:** an automated WCAG contrast probe (reading `getComputedStyle` background/text colors and computing contrast ratios programmatically) was attempted but proved inconclusive — the browser returns `oklch()` color strings from `getComputedStyle` in some contexts rather than pre-resolved `rgb()`, which the probe's parser didn't handle, producing meaningless uniform results rather than real numbers. Contrast verification for this pass therefore rests on direct visual inspection (no illegible text was observed in any of the 20 combinations) plus the fact that every new preset's lightness deltas were deliberately modeled on the already-shipped, already-reviewed `slate`/`mono`/`emerald` values rather than invented from scratch. A working automated contrast gate remains a good follow-up, not something this pass solved.

## 22. Round 2 Fidelity Pass — Human Review, Official Sources, Real Contrast Tooling

This section records the second correction to the Theme Preset collection, triggered directly by human visual review of the v0.3 build in a browser (not automated QA). It replaces v0.3's "diversity through color" approach with "diversity through color, typography, and shape together," fixes the contrast-tooling gap Section 21 left open, and re-sources every preset against TweakCN's *official* repository rather than the third-party adaptation used for the first round of new presets.

### What the human review found, and what fixed each finding

1. **`midnight-bloom` and `cosmic-night` were practically indistinguishable.** Both were dark-leaning violets, both used Inter, both used similar radius and shadow treatment — color hue was the only lever, and it wasn't enough. **Fix:** `midnight-bloom` is retired; `cosmic-night` keeps its Inter/indigo/deep-layering identity, and the newly-typeset `starry-night` (serif, blue+gold) now occupies the "other" dark-violet-adjacent slot with a completely different typeface, making the two unmistakable without relying on hue alone.
2. **Many presets read as palette swaps** because every preset kept Inter and near-identical structural treatment. **Fix:** typography is now a preset-controllable trait (Section 4/6); six of ten presets carry a real, researched, self-hosted alternate typeface (`mono`→Geist Mono, `starry-night`→Libre Baskerville, `bold-tech`→Roboto, `neo-brutalism`→DM Sans, `violet-bloom`/`northern-lights`→Plus Jakarta Sans, `supabase`→Outfit).
3. **TweakCN itself varies more than color when you switch presets** (confirmed by direct research into the official repo — radius, foreground pairing, shadow character, and tracking all vary per official preset). **Fix:** Section 4 was rewritten to make this explicit as architecture, not an implementation detail; Section 8's radius ceiling widened from `0.125–0.875rem` to `0–1.25rem` to accommodate `mono`'s real `0rem` and get much closer to `violet-bloom`'s real roundness.
4. **`northern-lights` didn't match its reference**: dark text on the primary button instead of the reference's white, and a radius the human reviewer read as less round than the live site suggested. **Fix, in two parts:** `primary-foreground` is now white in both modes, matching the official reference exactly (after darkening `primary` itself just enough to make white text pass AA — see below). Radius was set to the *official repository's* value (`0.5rem`), which is actually tighter than the previous build's `0.625rem` guess — the human's "rounder" impression almost certainly came from the live site's button padding/sizing, not its radius token; per this task's own explicit precedence rule (official repo over a subjective live-site impression), the repo value was followed and the discrepancy is recorded rather than silently resolved in the reviewer's favor.
5. **`neo-brutalism` was unpleasant to look at**: heavy 2px borders and offset shadows applied to *every* bordered element on the page (sidebar dividers, every stat card, the table wrapper, the dashed empty-state box) read as "a pile of heavy boxes." **Fix:** both the border-weight and shadow exceptions are now scoped to interactive controls only (`button`, `input`, `select-trigger`, via shadcn's own `data-slot` attributes) — cards, dividers, and tables stay at the shared 1px/no-shadow default. The shadow offset itself was also reduced (3px→2px, with a subtler 1px active-state nudge). The persona is preserved; the fatigue is gone.

### Official-source corrections (beyond what the human review flagged directly)

Re-fetching every preset from `jnsahaj/tweakcn`'s own `utils/theme-presets.ts` (`docs/design/research/TWEAKCN_PRESET_REFERENCE.md`, Section 10) surfaced several corrections beyond the human-flagged ones:

- `bold-tech`'s radius corrected from a guessed `0.5rem` to the official `0.625rem`; its official colored (violet) shadow — previously rejected wholesale as "neon" — is **reinstated in bounded form** (a soft, low-opacity ambient shadow on overlays only), because the brief for this round explicitly warned against "neutralizing a real characteristic just because it differs from Slate," and a soft ambient shadow behind a dropdown is not the same thing as a glow effect.
- `cosmic-night`'s radius corrected from `0.625rem` to the official `0.5rem`.
- `starry-night`'s `primary-foreground` corrected from a plain light color to the official's warm cream (light)/gold (dark) — a real, adopted personality trait, not an oversight.
- `mono` was reinterpreted from scratch: official's real identity is "whole UI in Geist Mono, neutral gray primary, `0rem` radius," not "black and white, high contrast" (which is what the v0.3 build had built, and which also made `mono` read too close to `neo-brutalism`).
- `modern-minimal` and `supabase` were added as genuinely new presets, both sourced from the official repository (never inspected via the Supabase brand's own site, per the task's explicit instruction).

### Contrast tooling: fixed, not just re-attempted

Section 21's automated contrast check silently produced meaningless `1.00` results for every pair, because `getComputedStyle` sometimes returns unparsed `oklch()` strings that a naive regex-based luminance parser can't read. This round replaces it with a **canvas-based** approach: each token's computed color is applied as a `<canvas>` 2D context `fillStyle` (which correctly parses `oklch()`, `rgb()`, or any valid CSS color) and read back via `getImageData`, which always returns resolved sRGB bytes regardless of the source color space. This was verified to produce real, varied, sane numbers before being trusted for any decision.

**All ten presets × two modes were checked for `background/foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, and `success` foreground pairs (100 pairs total). Every pair passes WCAG AA (≥4.5:1) after the fixes below** — none were left silently failing:

| Preset / mode | Issue found | Fix applied |
|---|---|---|
| All ten, dark mode | Shared `destructive-foreground` (white) on the shared dark `destructive` red measured 2.82:1 — an AA failure present since the very first scaffold, undetected until the tooling fix above | Dark-mode `destructive-foreground` switched to a dark tone (`oklch(0.15 0.03 22)`) for all ten presets — a genuine, previously-invisible bug, now fixed everywhere at once |
| `modern-minimal`, light + dark | Primary (official `#3b82f6` converted) measured 3.67:1 with white text | Primary darkened slightly (same hue) to pass 4.5:1 |
| `mono`, dark | Primary measured 3.78:1 | See "ring vs. primary" trade-off below — resolved by lightening primary and flipping to dark-on-primary text |
| `starry-night`, light | `accent`/`accent-foreground` pairing was wrong (a foreground meant for use on `primary` was mistakenly reused on the light-cyan `accent`, ~1.59:1) | Corrected to a dark, readable foreground on that slot |
| `starry-night`, dark | Primary measured 3.08:1 against its gold foreground | Primary darkened; a residual ring-visibility trade-off remains and is documented below, not hidden |
| `bold-tech`, both modes | Primary (official value, reused unchanged across modes) measured 4.22:1 | Darkened slightly, same hue, to comfortably clear 4.5:1 |
| `violet-bloom`, light | Primary measured 4.43:1 | Darkened slightly |
| `northern-lights`, light | `secondary` (sky blue) with white text measured 2.97:1 | Darkened |
| `northern-lights`, dark | `primary`, `secondary`, `muted`, and `accent` all measured under 4.5:1 | All four adjusted (primary/secondary darkened; `muted-foreground` lightened) |

### Two documented, comprovado divergences that are *not* fully closed

Per this round's explicit instruction ("não corrija silenciosamente uma referência; se precisar divergir, documente"), two trade-offs are recorded here rather than hidden:

1. **`northern-lights` and `supabase` (dark mode): `primary` is brighter than the official reference's exact value.** Both official references pair a very dark/medium primary with a *decoupled* `ring` (a different, brighter color) — almost certainly because the primary itself would be a poor focus-ring against a near-black background. Proteus's `ring = var(--primary)` invariant (Section 3) doesn't allow that decoupling, so in both cases `primary` itself was kept brighter than official's exact dark-mode value, verified to pass both the text-contrast and the ring-vs-background checks. This is a real trade-off: slightly less literal fidelity to the reference's darkest value, in exchange for a focus ring that's actually visible — Proteus's Decision Priority (Section "Decision Priority" in `AGENTS.md`: security/accessibility above fidelity) resolves the conflict deliberately, not by accident.
2. **`starry-night` (dark mode): the focus ring remains below the ideal 3:1 threshold (measured ≈2.5:1) after the best available fix.** This preset's identity depends on a fairly dark blue `primary` paired with a light warm-gold *text* color; pushing `primary` light enough for a fully-compliant ring against the dark background would either break the text-contrast pass (gold-on-too-light-blue) or dilute the "deep blue" identity the preset exists to deliver. Rather than sacrificing the preset's core character or silently accepting the original, worse value, a partial improvement was applied (ring-vs-background improved from ~2.1:1 to ~2.5:1 while keeping text contrast comfortably above 4.5:1) and the residual gap is recorded here as a known, bounded limitation — a candidate for a future ADR-level decision (e.g. a preset-specific ring treatment) rather than something to paper over now.

Every other preset/mode combination's `ring` passes the 3:1 non-text WCAG threshold against its own background.

### Typography implementation notes

All seven typefaces (Inter plus six alternates) are loaded once, upfront, in `apps/web/app/layout.tsx` via `next/font/local` (WOFF2 files committed in `apps/web/app/fonts/`), each as its own CSS variable applied as a class on `<html>`. A preset selects its typeface by setting `--font-sans` to point at one of these pre-loaded variables inside its `globals.css` block; because every face is already loaded regardless of the active preset, switching presets is a pure CSS indirection change — **no additional network request, no flash of unstyled text, and no layout instability**, verified directly by switching presets repeatedly in the running app and watching for reflow/jank (none observed). Each preset selector (`html[data-theme="x"]`) is written with an explicit `html` prefix specifically so its `--font-sans` declaration has guaranteed CSS specificity over next/font's own class-based declaration on the same element, regardless of stylesheet load order — a real, verified detail, not an assumption.

### What stayed the same

`slate`'s and `mono`'s neutral/accent color families, the shared `success`/`destructive`/`warning`/`information` simplification (one shared value across presets, with `northern-lights` as the sole bespoke exception, now joined conceptually by the same reasoning wherever a preset's own primary sits close to a shared status hue), the `ring = primary` invariant, the ban on a `--sidebar-*` token namespace, and the Overview screen's content (untouched, per this round's explicit instruction) are all unchanged from the v0.3 build.

## 22.1 `modern-minimal` Fidelity Fix — Live-Site Verification

A later human review of this round's build found `modern-minimal` reading as visually redundant with `slate` — closer than the earlier "color-token-only" research pass (Section 22, main text) had assumed. The review explicitly rejected re-guessing ("não assuma novamente que o formato observado é 'provavelmente só padding'"); this pass instead drove a headless browser to `tweakcn.com/editor/theme`, selected the live "Modern Minimal" preset, and read real `getComputedStyle()` values off its actual Button, Input, Select-trigger, and Card elements — not just the color tokens already captured in `theme-presets.ts` (`docs/design/research/TWEAKCN_PRESET_REFERENCE.md`).

**What the earlier pass got wrong:** it treated `modern-minimal` as a pure palette-plus-single-radius preset (matching `slate`'s structure exactly, just tighter numbers) because that is all `theme-presets.ts`'s color-token export shows. It does not show how shadcn's real component classes turn that data into pixels.

**What the live inspection actually found**, classified by origin:

| Finding | Origin |
|---|---|
| Button/Input/Select-trigger `border-radius`: 4px, i.e. `radius − 2px` on a 6px base (shadcn's classic subtractive radius scale) | (B) TweakCN's own reusable component library — not a `modern-minimal`-specific value, but the first time Proteus's investigation surfaced that Proteus's Button/Input share the *card's* radius tier (`rounded-lg` = full `--radius`) instead of a smaller control-specific one |
| `.bg-card` `border-radius`: 10px, i.e. `radius + 4px` | (B) same scale, the additive end |
| Input/Select-trigger `box-shadow`: `0 1px 3px 0 black/5%` (official's `--shadow-xs`) | (B) shadcn's default Input treatment; Proteus's `Input` never applied any shadow, for any preset |
| Button `box-shadow`: none | Confirms buttons should stay shadow-free — no change needed there |
| Font family/weights/tracking (Inter, weight 500 on controls, 0 tracking) | (A)/(B) confirms the original preset data — no typography change needed |
| Radio/toggle "pill" shapes, marketing-page CTA buttons | (C) landing/demo-page-only or unrelated component (radio inputs, not Button) — explicitly **not** ported |

Because items 1–3 are real, general shadcn component-scale facts (not `modern-minimal`-only data), but this round's mandate is `modern-minimal`-only, Proteus reproduces them as two new **scoped** semantic tokens rather than changing the shared Button/Input classes: `--control-radius` and `--control-shadow` (Section 8), both defined and consumed only under `html[data-theme="modern-minimal"]` in `globals.css`, following the same non-forking, `data-slot`-attribute-scoped mechanism already used for `neo-brutalism`'s control treatment. No other preset's tokens, defaults, or rendered output changed. Cards (`.bg-card`, no dedicated `Card` component exists yet) get their own scoped radius the same way.

**Before → after (light mode, `modern-minimal`):**

| Element | Before | After |
|---|---|---|
| Button radius | 6px (`rounded-lg` = `--radius`) | 4px (`--control-radius` = `radius − 2px`) — **superseded in Section 22.2**, which gives Button its own `--button-radius` (pill) instead |
| Input radius | 6px | 4px |
| Select-trigger radius | 6px | 4px |
| Input/Select-trigger shadow | none | `0 1px 3px 0 black/5%` |
| Button shadow | none | none (unchanged — matches reference) |
| Card radius (`.bg-card`) | 6px | 10px (`radius + 4px`) |
| Typography, color tokens, border weight | unchanged | unchanged |

## 22.2 `modern-minimal` Button — Pill/Capsule Experiment

Human visual review of the 22.1 fix found `modern-minimal` still reading as too close to `slate` — the control-radius correction was real and verified, but not enough to make the preset *feel* distinct. The product decision made this round: for Theme Presets, the reference may include not just a preset's technical tokens, but the broader visual experience TweakCN's own site presents for that preset — the impression that motivated choosing the preset in the first place, not only what a computed-style script can measure.

**Investigation before implementing:** the live Dashboard/Application/Cards previews for Modern Minimal on `tweakcn.com/editor/theme` were re-inspected specifically for pill-shaped buttons; none of TweakCN's own reusable dashboard components render a pill button (all measured 4px, per Section 22.1) — the only near-pill controls found were the editor's own tab chrome (unrelated UI, not the theme preview) and shadcncraft-Pro marketing blocks under the "Marketing" tab (explicitly third-party template content, not TweakCN's reusable component set, and not part of the preset). Hover was also re-verified directly on the live primary/secondary buttons: hover recolors the same background via alpha only (`/90` primary, `/80` secondary), `150ms cubic-bezier(0.4,0,0.2,1)`, no shadow, no glow — confirming the existing Button component's own hover mechanism (`hover:bg-primary/80` etc., opacity-based, shadow-free) already matches that intent with no changes needed.

Given no literal pixel-measured pill button exists in the inspected reference, this change is recorded plainly as a **deliberate design decision**, not a corrected measurement: Button in `modern-minimal` is given a pill/capsule shape via a new scoped token, `--button-radius: 999px`, consumed only by `html[data-theme="modern-minimal"] [data-slot="button"]`. This is intentionally a *separate* token from `--control-radius` (Section 22.1/Section 8) so Input and Select-trigger are unaffected and keep their 4px measured radius — only Button gets its own shape. Cards are untouched (still `radius + 4px` from Section 22.1). Hover, active (press-nudge), disabled, and focus-visible all come from the existing shared Button component and were not modified — verified to still behave correctly at the new radius (a pill shape doesn't change how `focus-visible:ring-3`, the active `translate-y-px` nudge, or `disabled:opacity-50` render, only the corner geometry). Every other preset's Button is unaffected — `--button-radius` is defined and consumed only under `html[data-theme="modern-minimal"]`.

Dark mode inherits the same `--control-radius`/`--control-shadow` values (they are mode-invariant); the added ~5% black shadow is negligible against a dark background, so dark mode stays visually coherent with no separate dark-specific value needed.

*Correction, Section 22.3:* the claim two paragraphs up — that Button's existing opacity-based hover "already matches that intent with no changes needed" — turned out to be wrong in practice for this preset specifically, once the pill shape made short-label buttons prominent enough for hover feedback to matter more. Section 22.3 replaces that hover for `modern-minimal` and records why.

## 22.3 `modern-minimal` Button — Proportion and Hover Feedback

A second human review of the pill experiment found it directionally right but two steps short: buttons with short labels ("New", "Save") read as "clickable badges" rather than buttons, and hover feedback on both the primary and outline variants was too weak to register — including on the Appearance icon button, which the 22.2 fix had made circular but not, it turned out, hoverable-looking.

**Proportion.** At the app's real usage — `size="lg"` (`h-9`/36px, `px-2.5`/10px each side) — a 999px pill on a short label leaves too little breathing room at the ends. Two new scoped tokens, `--button-height` (2.5rem/40px) and `--button-padding-x` (1.25rem/20px each side), are applied only to Button's *text* sizes via `:not([data-size*="icon"])` — the same attribute Button already uses to distinguish its icon sizes (`icon`, `icon-xs`, `icon-sm`, `icon-lg`) from its text ones. The Appearance button (`size="icon"`, explicit `size-11` override) is untouched by this rule and stays a true 44×44 circle.

**Primary hover — root cause.** Button's default hover, `hover:bg-primary/80`, composites 80%-opacity primary over the page background. Measured on this preset's plain white background, that's a lightness shift of only L 42→52 (Lab) — a real change, but one that reads as "washed out" rather than deliberate. Replaced, for `modern-minimal` only, with a fixed, hand-chosen darker solid (`--button-primary-hover: oklch(0.46 0.2 260)`, vs. the base `--primary: oklch(0.52 0.19 260)`) — a small but deliberate darken-and-richen, no opacity composite, no glow/scale/gradient/heavy shadow. Active (press-nudge) is untouched.

**Outline/secondary hover — root cause.** Button's default outline hover, `hover:bg-muted`, was measured essentially invisible in this preset: `modern-minimal`'s `--muted` (L≈0.985) sits only ~1.5% off its `--background` (L=1) in light mode — the smallest background/muted gap of any of the ten presets, which is why this specific preset's hover read as broken while the mechanism itself is unchanged everywhere else. Fixed by swapping, for `modern-minimal`'s outline buttons only, to the preset's own `--accent`/`--accent-foreground` pair (the light-blue hover tint the preset's persona, Section 5, already calls for) plus a slightly firmer border (`color-mix(in oklch, var(--primary) 35%, var(--border))`). This is a real, visible surface + foreground + border shift in both light and dark mode, verified live (light: L100→L94.4 with a blue tint; dark: a translucent overlay to a solid mid-blue).

**Appearance button hover — root cause.** Not a new bug, the same `--muted`-too-close-to-`--background` issue as above, plus one wrinkle: the Appearance button is `variant="outline"`, so it needed the same outline-hover fix — but it's rendered via `PopoverTrigger asChild`, and Radix's Slot merge lets the outer primitive's own `data-slot="popover-trigger"` win over Button's `data-slot="button"` on the DOM node (the same collision Section 22.2 already found and fixed for `--button-radius`, verified in-DOM again this round rather than assumed). The outline-hover rule above uses the same dual selector (`[data-slot="button"][data-variant="outline"]` and `[data-variant="outline"][data-size]`, the latter matching on the `data-variant`/`data-size` pair only Button ever sets together) so it reaches the Appearance button regardless of which primitive's `data-slot` wins.

Every rule above is scoped to `html[data-theme="modern-minimal"]`; no other preset's Button height, padding, or hover changed — verified directly (`slate`'s Button still measures 36px/10px-padding with its original opacity-based hover, unchanged).

## 22.4 `modern-minimal` Button — Height Alignment with Input

A third human review found one remaining issue: in the "Rename workspace" row, `Save` (Button) sat visibly taller than the Input beside it — 22.3's `--button-height: 2.5rem` (40px) exceeded Input's own `h-8` (2rem/32px), breaking the row's alignment. `--button-height` is now pinned to Input's height (2rem/32px) instead of exceeding it; `--button-padding-x` (1.25rem/20px each side, unchanged from 22.3) is what still gives short labels like "Save"/"New" visual body, rather than extra height. Button and Input now measure pixel-identical height and top/bottom edges when they share a row (verified live: both 32px, same bounding-box top/bottom). Hover, active, focus-visible, and disabled were not touched this round — confirmed byte-identical to 22.3's already-approved computed values.

## 22.5 / Section 23 — Methodology Rollout to the Other Nine Presets

With `modern-minimal` approved as the pilot case, the same investigation methodology (official tokens → live TweakCN component rendering → real computed styles → classify preset-vs-component-vs-landing-only → decide consciously) was applied to `slate`, `mono`, `starry-night`, `bold-tech`, `neo-brutalism`, `violet-bloom`, `cosmic-night`, `northern-lights`, and `supabase`. **`modern-minimal` itself was frozen this round** — re-verified byte-identical (idle/hover/active computed values unchanged) after every change below, since it carries its own higher-specificity, theme-scoped rules that this round's changes fall through around.

**The universal finding (B — component-library-wide, not preset-specific):** live inspection of all nine remaining presets on `tweakcn.com/editor/theme` showed every single one — regardless of radius, palette, or persona — uses the exact same shadcn radius scale `modern-minimal` alone was thought to use: Button/Input/Select-trigger render at `radius − 2px`, `.bg-card` at `radius + 4px`. Even `mono` (0 radius) and `neo-brutalism` (0.1875rem) follow it for their Card. This is now generalized as a **fallback chain** in `globals.css` (Section 23) — `[data-slot="button"]`, `[data-slot="input"]`/`[data-slot="select-trigger"]`, and `.bg-card` all read `var(--button-radius, var(--control-radius, var(--radius-lg)))`-style chains — rather than repeating `modern-minimal`'s scoped consuming rules nine more times. A preset that sets nothing renders exactly as before (default = today's shared `--radius-lg`); nine presets now set `--control-radius`/`--card-radius` (`mono` pins `--control-radius: 0px` explicitly, since `calc(0 - 2px)` is invalid). None of them get `--button-radius` — the live data confirmed Button never diverges from Input/Select-trigger's radius in any real reference; the pill shape stays a `modern-minimal`-only persona decision (Section 22.2), not a template.

**Control shadow, per preset (A — preset-specific values, once the B-level pattern justified adding the tokens at all):** live data showed real, preset-tinted elevation shadows on Input almost everywhere. Given a plain shared default:
- `slate`, `starry-night`, `violet-bloom`, `northern-lights`, `supabase`: `--control-shadow: 0 1px 3px 0 oklch(0 0 0 / 6%)` (a plain neutral tint close to what all five measured).
- `bold-tech`: violet-tinted (`oklch(0.606 0.219 293 / 10%)`), reinforcing the same colored-shadow character its existing `.bg-popover` rule already carries.
- `cosmic-night`: cool indigo-tinted (`oklch(0.25 0.05 288 / 8%)`), reinforcing its documented "atmosphere" persona.
- `mono`: none — its own austere, no-shadow identity (already the rule for its popover) is extended to controls rather than contradicted.
- `neo-brutalism`: none added — its existing `2px 2px 0 var(--border)` control shadow already exists and is not layered under a second one.

**Global Button hover correction (B — a shared-component fix, not a preset override):** live data measured the same hover convention on every single preset's primary button: `bg-primary` composited at **90%** opacity, not Proteus's shared `hover:bg-primary/80`. Corrected once in `button.tsx` (`hover:bg-primary/80` → `hover:bg-primary/90`) — a real, universally-evidenced correction to the shared component, safe for `modern-minimal` because its own fixed-color hover override (Section 22.3) always takes precedence regardless of the Tailwind class underneath. Rechecked: hover contrast stays ≥4.5:1 for every preset/mode (range 4.64:1–8.03:1).

**`supabase` — a documentation bug caught, not a code bug fixed.** The existing comment claimed Proteus's `primary-foreground` was dark "exactly as official specifies." Live-checking the *actual rendered* Proteus color (not official's) found it renders as `rgb(0,124,70)` — considerably darker/more saturated than official's pale mint — specifically because a dark alternative only reaches 3.52:1 against it (fails AA) while white reaches 5.15:1 (passes). The shipped code (white foreground) was already correct; only the misleading comment, which would have led a future change toward a real contrast regression, was rewritten (Section 22.5's comment in `globals.css`). No CSS value changed.

**Explicit per-preset findings requested this round:**
- **`northern-lights`:** re-verified live — primary-foreground is white in both modes, matching official and the existing implementation exactly. No change beyond the universal radius split.
- **`neo-brutalism`:** live reference's real control shadow is a stark `4px 4px 0 black/50%`, heavier than Proteus's already-tempered `2px 2px 0 var(--border)`. Deliberately **not** reverted toward the heavier original — the softening was a human-reviewed fix for a real "pile of heavy boxes" complaint (Section 21/22) and stays. Only the small, universal radius split was added.
- **`starry-night` × `cosmic-night`:** remain clearly distinct — serif (Libre Baskerville) + warm gold/cream vs. sans (Inter) + cool violet/indigo — the strongest possible differentiator, untouched, reconfirmed via live screenshots.
- **`bold-tech` × `violet-bloom`:** remain distinct — Roboto/high-chroma violet (0.22)/violet-tinted control shadow/moderate 0.625rem radius vs. Plus Jakarta Sans/softer violet (0.16)/tightened tracking/roundest-in-collection 1.25rem radius. Reconfirmed live, not assumed.
- **`northern-lights` × `supabase`:** remain distinct — brighter kelly-green primary + blue secondary (with white text) + Plus Jakarta Sans vs. darker/more-saturated green primary + near-white secondary (dark text) + Outfit with +0.025em tracking. Reconfirmed via side-by-side screenshots; not "two greens."
- **`slate`, `mono`:** kept conservative. `slate` only gained the universal radius split and a plain control shadow (no palette/typography change — still Proteus's neutral default). `mono` gained the radius split (control pinned to literal 0, card softened to 4px per live evidence) and explicitly no control shadow, preserving its austere identity.

**Not changed this round (considered, consciously deferred):** the `--muted`-vs-`--background` gap that made `modern-minimal`'s outline hover imperceptible (Section 22.3) is smallest in `modern-minimal` (1.5%) but nonzero elsewhere too (`slate`/`cosmic-night` ≈2%). None reach `modern-minimal`'s severity, and this round's brief didn't ask for a system-wide outline-hover pass — flagged here rather than silently addressed, so a future round can decide whether it's worth a similar fix.

## 24. Button Shape Scale, Hover Robustness, and Neo Brutalism's Shadow (Human Review Rounds)

Three follow-up human-review rounds on the nine non-`modern-minimal` presets, recorded together:

**Button shape, curated (not measured — Section 22.2 already established no real reference uses a pill Button).** A three-way scale, chosen per preset persona: **pill** (`--button-radius: 999px`) for `violet-bloom`, `northern-lights`, `supabase` (already the softest personas); **soft-rounded** (a literal px value clearly past `--control-radius` but short of a capsule at Button's pinned 32px height) for `slate` (12px), `starry-night` (12px), `bold-tech` (14px), `cosmic-night` (12px); **geometric** (no override — falls through to the already-tight `--control-radius`) for `mono` and `neo-brutalism`. `--button-height`/`--button-padding-x` (2rem/1.25rem) were promoted to real `:root` defaults for all ten presets — the "badge, not a button" proportion problem Modern Minimal hit turned out universal (every preset's `size="lg"` Button, h-9/36px, sat taller than Input's h-8/32px).

**Hover robustness.** `starry-night` and `northern-lights` read as perceptible by human review specifically because both happen to have an unusually large `--background`-vs-`--muted` gap — not because of anything deliberate in their hover treatment. `--button-primary-hover` (a literal, per-preset, contrast-verified solid color, replacing the shared opacity composite) and `--button-outline-hover-bg`/`-fg` (a `color-mix` of each preset's own `--muted`/`--foreground`, or that preset's own `--accent` where it already had a bigger, more characterful gap — `bold-tech`, `cosmic-night`) were added for `slate`, `mono`, `bold-tech`, `neo-brutalism`, `violet-bloom`, `cosmic-night`, `supabase`. `starry-night`, `northern-lights`, and `modern-minimal` were deliberately left alone. **Caught during this work:** the first pass accidentally declared Slate's new tokens inside its `:root, html[data-theme="slate"]` compound selector — `:root` matches `<html>` unconditionally, so the value leaked into every preset that didn't set its own (exactly `starry-night`/`northern-lights`, whose hover was supposed to stay untouched). Found via direct before/after comparison of computed hover colors, not assumed; fixed by moving every non-palette token into a `html[data-theme="slate"]`-only rule, `:root` reverted to palette-only.

**Neo Brutalism's shadow, removed entirely.** Two rounds: first only Buttons (human review called the graphic offset shadow caricatural), then Input/Select-trigger too (a follow-up review asked for it gone everywhere, not just Buttons — the earlier pass had quietly kept it there). No shadow was reinstated to "compensate" anywhere; personality comes from the 2px border, tight geometry, DM Sans, and a deliberately bigger hover/active color jump.

**A second real gap found by asking, not assumed:** the topbar's account-area trigger ("Proteus User") is not the `Button` component — a plain `DropdownMenuTrigger` (`components/shell/topbar.tsx`) with its own hardcoded `hover:bg-muted`, carrying none of `data-slot="button"`/`data-variant`/`data-size`. None of the Button-hover selectors above ever matched it, so — like the `starry-night`/`northern-lights` case — it only "worked" where `--muted` happened to have a big enough gap on its own. Fixed by adding `[data-slot="dropdown-menu-trigger"]` to the same global (and `modern-minimal`-scoped) outline-hover rule, so it now shares the identical, already-verified treatment.

**Verified against the live TweakCN reference, honestly:** `tweakcn.com`'s own hover for every one of these seven presets is the same generic 90%/80% opacity composite Proteus started with — there is no per-persona hover design in the reference to match. The bigger, hand-tuned hover jump above is a deliberate divergence for perceptibility (the same reasoning already accepted for `modern-minimal`, Section 22.3), not a fidelity correction — recorded here rather than implied to be a reference match it isn't.

## 25. Product Theme Formalization (v0.5)

This round closed the Theme Preset phase architecturally and formalized the **Product Theme** layer (Section 4's cascade, Section 15.1) — documentation and a token cascade, not a runtime feature. Concretely:

- **Token cascade (Section 4)** rewritten from four stages to five: `Foundation/Semantic → Theme Preset → Product Theme Overrides → resolved by the active Color Mode → Shared Components` (the "resolved by" wording is deliberate — see the v0.5.1 correction below). v0.4's single "product accent override" (scoped to `primary`/`accent`/`ring` only) is superseded by the fuller Product Theme (Section 15.1), which also covers `secondary`, base neutrals, font selection/tracking, and control/button/card shape — every one of which was already a real token by the time Sections 22–24 finished, not a hardcode needing new plumbing.
- **Audit result: no component-level hardcode blocks a future Product Theme.** `Button`/`Input`/`Select` were checked line by line — every color, radius, and shadow already flows through a `var(--token)` (including the one `color-mix()` in `button.tsx`'s secondary hover, which references `var(--secondary)`/`var(--foreground)`, not a literal). The architecture Sections 22–24 built for preset-level token overrides (fallback chains, specificity-scoped rules) is the *exact same mechanism* a future Product Theme implementation would use, just keyed by a product attribute instead of `data-theme` — verified sound by construction, not assumed.
- **One real refactor, behavior-preserving:** `letter-spacing` was hardcoded directly on `html[data-theme="violet-bloom"]`/`html[data-theme="supabase"]`, the only customizable-per-Section-15.1 dimension that wasn't yet a token. Promoted to `--tracking` (`:root` default `normal`, consumed once via `html { letter-spacing: var(--tracking) }`), with the two presets now setting the token instead of the raw property. Verified byte-identical computed `letter-spacing` for all ten presets before/after (`normal` for eight, `-0.4px`/`+0.4px` for `violet-bloom`/`supabase`, unchanged).
- **No preset's rendered output changed.** This round touched zero color, radius, shadow, or typography *values* — only where `letter-spacing` comes from. Confirmed via full radius/height re-check across all ten presets and a `git diff --check` pass.
- **Explicitly not done, per this round's own scope:** no `data-product-theme` attribute, no theme editor, no Branding page, no persistence, no tenant settings, no new preset. Section 15.1 documents the mechanism precisely so a future round can implement it directly against this spec, without re-deriving the architecture.

**v0.5.1 correction (documentation only, immediately following v0.5):** the diagram above, as first written, drew `Color Mode` as a fifth box strictly *after* `Product Theme Overrides` — which reads as "Color Mode is one more override layer stacked on top of Product Theme," contradicting how Theme Presets have always actually worked (a preset supplies light *and* dark simultaneously, never one after the other). Corrected in Section 4 to frame Color Mode explicitly as a **resolution axis** across both Theme Preset and Product Theme, not a sequential override step, and to state clearly that a Product Theme override is **global by default today**, with light/dark-*specific* overrides documented as an explicit, unimplemented future extension rather than something already available. No CSS, token, component, preset, or runtime behavior changed for this correction — `globals.css`, all ten presets, and every component are untouched.
