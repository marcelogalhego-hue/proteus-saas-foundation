# Visual regression — admin screens

A small, reproducible check for the admin screens and states covered by
Admin UI Polish v1 (`docs/design/ADMIN_UI_POLISH_V1.md`): Members, Manage
Access, Roles, Edit permissions, the invite form, the revoke confirmation,
page states, the success toast and the shell/navigation.

It renders the **real app components** with the **real theme CSS**
(`app/globals.css` through the app's Tailwind pipeline) and screenshots them
in headless Chromium, across 3 presets (`slate`, `violet-bloom` dark,
`neo-brutalism`) × desktop (1280 px) / mobile (390 px), asserting layout and
state invariants:

- no horizontal page overflow; row actions stay on screen;
- sheets keep header and footer (with their buttons) in view;
- overlays (menus, popover, dialog, toast) are fully in view;
- the expected color mode is actually applied;
- expected states: spinner while pending, field marked invalid only for a
  field error, a form/dialog-level alert only when an error is shown;
- shell: equal top-bar control heights (44 px mobile / 36 px desktop) and
  the active navigation item.

## Run

From `apps/web`, after building the workspace packages it imports
(`pnpm turbo run build --filter='web^...'`):

```sh
node visual-regression/run.mjs            # all scenarios
node visual-regression/run.mjs --only revoke   # scenarios whose name contains "revoke"
```

Requires `playwright-core` and a Chromium it can launch — deliberately **not**
a project dependency. Either install them once
(`npx playwright-core install chromium-headless-shell`) or point to existing
ones:

```sh
PLAYWRIGHT_CORE_PATH=/path/to/node_modules/playwright-core \
CHROMIUM_PATH=/path/to/chrome-headless-shell \
node visual-regression/run.mjs
```

Screenshots and generated files go to `visual-regression/.output/`
(git-ignored). Exit code is `1` if any assertion fails.

## What this is — and is not

- **It is** a layout/state regression check. Client components are the real
  ones; Next.js router/links, server actions and the auth client are stubbed,
  and Radix overlays (which only mount client-side through a portal) are
  drawn inline and forced open, with class strings read from
  `packages/ui/src` so they cannot drift. Error/pending states are seeded
  into component state for the screenshot only.
- Page tables, `<AccessDenied />`, the tenant notice and the email banner are
  async Server Components; `scenarios.mjs` **mirrors** their markup (each
  mirror names its source file). Update the mirror when that file changes.
- **It is not** an authenticated end-to-end test: it never talks to a
  server, a database or a mail relay, and it does not prove that an action
  succeeds. Validate real flows in an authenticated session on a development deployment.

Scope is intentionally limited to these screens; add a scenario only for an
admin screen/state that actually changed.
