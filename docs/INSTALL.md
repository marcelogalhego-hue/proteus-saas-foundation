# Installing a Proteus application

This is the one guide you need to stand up a Proteus-derived application. It
assumes you can administer a Linux server, but **not** that you know anything
about how Proteus is built. You will answer questions about **your application**
and **your infrastructure** — never about Proteus internals.

The whole journey is:

```
obtain Proteus  →  proteus create  →  pnpm install  →  pnpm proteus install
```

five short sections of questions, one review screen, one confirmation, done.

---

## 1. Prerequisites

On the machine where the application will run:

| Need | Check | If missing |
|---|---|---|
| **Linux** host you administer | — | — |
| **Node.js 20.x** | `node -v` → `v20.*` | install with [nvm](https://github.com/nvm-sh/nvm): `nvm install 20 && nvm use 20`, or from [nodejs.org](https://nodejs.org/) |
| **pnpm 10.x** | `pnpm -v` → `10.*` | `npm install -g pnpm@10` (or enable corepack) |
| **PostgreSQL 14+**, reachable from this machine | `psql --version` | install PostgreSQL for your distribution |
| **A PostgreSQL admin login** *(only if you want Proteus to create the database — see §3)* | — | see §3 |

Proteus does **not** install PostgreSQL, Node, a reverse proxy, TLS certificates,
or a process manager. Those are your server's job (see §9).

---

## 2. Get Proteus

You received authorized access to the Proteus source (a private Git repository or
an archive). Obtain it however you were told, for example:

```bash
git clone <the-authorized-proteus-repo> proteus
cd proteus
```

---

## 3. One-time PostgreSQL bootstrap login (only for “create a new database”)

If you want Proteus to **create a fresh database and login for your app**, it
needs a **temporary PostgreSQL admin login** that can create databases and
logins. Create one once, as a PostgreSQL superuser:

```bash
sudo -u postgres psql -c \
  "CREATE ROLE <slug>_installer LOGIN PASSWORD '<choose-a-strong-password>' CREATEDB CREATEROLE NOSUPERUSER;"
```

Replace `<slug>` with your project's short name (for PILOTAPP:
`pilotapp_installer`). You'll give this login and password to the installer in
§7. It is used **only** during installation — the application itself always runs
as a separate least-privilege login (`<slug>_app`) that Proteus creates.

After installation you can remove it if you don't need it again:

```bash
sudo -u postgres psql -c 'DROP ROLE <slug>_installer;'
```

**Alternative:** if you'd rather create the database and login yourself (with any
tool, hosting panel, or managed provider), do that now and choose *“use a
database you already created”* in §7 — then you don't need a bootstrap login.

---

## 4. Create your project

From inside the Proteus source, create an independent copy for your product:

```bash
node tooling/installer/create.mjs /path/to/your-app --name "Your App"
```

(That form needs no dependency install. Once dependencies exist you can also use
`pnpm proteus create /path/to/your-app --name "Your App"`.)

This copies the foundation into a new folder — **without** Proteus's Git history,
`.env` files, build output, or local tooling. It records which Proteus version it
came from and stops there. See
[`docs/PROJECT_INITIALIZATION.md`](PROJECT_INITIALIZATION.md) for the details.

If you ran that command as `root`, hand the folder to the user the app will run
as:

```bash
chown -R <app-user>:<app-group> /path/to/your-app
```

---

## 5. Install dependencies

```bash
cd /path/to/your-app
pnpm install
```

This links the `proteus` command. The **first** `pnpm proteus …` command
(other than `create`) compiles the installer once — you'll see:

```
Preparing the Proteus installer (first run, one time)…
✓ Installer ready (30s)
```

No manual per-package builds. To do it up front as its own step, run
`pnpm proteus prepare`. Add `--verbose` to any command to see full build output.

---

## 6. Preview the installation

```bash
pnpm proteus install --dry-run
```

A dry run asks only what it needs, then shows the **Review screen** — exactly
what would be created and changed — and stops. **It changes nothing.** (It may
compile the installer once and read your database read-only; it never creates,
migrates, writes, or sends anything.)

---

## 7. Run the installer

```bash
pnpm proteus install
```

You'll go through five short sections:

### 1/5 · Application
- **Public URL of this application** — e.g. `https://app.yourdomain.com`. Required.
- **Display name** — defaults to your project name.

### 2/5 · Database
Choose one:

- **Create a new database and login** — Proteus creates a dedicated database and
  a least-privilege login for your app. You provide:
  - PostgreSQL **host** `[localhost]` and **port** `[5432]`
  - the **installer/admin login** from §3 (defaults to `<slug>_installer`) and
    its **password** (hidden)
  - the **application database name** `[<slug>]` and **application login**
    `[<slug>_app]` — the app login's password is **generated for you**
- **Use a database you already created** — you provide **host**, **port**,
  **database name**, **login**, and **password** (hidden). Proteus builds the
  connection string for you and never asks you to type a `postgresql://…` URL.

Proteus checks the connection *before* the review screen and tells you plainly if
PostgreSQL is unreachable, the login is wrong, or the admin login can't create
databases — with the exact fix, and always “safe to re-run”.

### 3/5 · File storage
- **Folder for uploaded files** — an on-disk folder outside the app. A safe
  default is offered.

### 4/5 · Email
- **Set up outbound email now?** — optional. If you skip it, the app keeps
  outgoing mail in a local folder until you configure SMTP.

### 5/5 · First workspace & owner
- **Create the first workspace and owner now?** — optional. Needs a person who
  has already **signed up and verified their email** in the running app (see §8).
  If you skip it, run `pnpm proteus workspace:create` later.

### Review & confirm
Proteus shows the complete plan — application, database, storage, email, first
workspace, and every action it will and won't take — with **no secrets**. Then:

```
Proceed?  [y/N]
```

Answer once. From there the installer runs to completion with no more questions.

Anything technical you don't want in this flow — SSL mode, environment name,
pasting a full connection URL, the admin database name — is available with
`pnpm proteus install --advanced`, or as flags / environment variables for
automation.

### Branding & theme (optional — not asked by the installer)

Your product's visual identity is **configuration**, not an install question.
Set these in `apps/web/.env` (they take effect on the next start — no rebuild):

| Setting | Default | What it does |
|---|---|---|
| `PROTEUS_THEME_PRESET` | `slate` | The one visual preset your product uses (`slate`, `supabase`, `modern-minimal`, …). |
| `PROTEUS_THEME_PRESET_SELECTOR` | `false` | Whether end users see a preset picker. Leave `false` for a shipped product. |
| `PROTEUS_POWERED_BY` | `true` | Show the small "Powered by Proteus" footer. Set `false` for a white-label product. |
| `PROTEUS_POWERED_BY_URL` | `https://github.com/marcelogalhego-hue/proteus-saas-foundation` | Where "Proteus" in the footer links. |

End users always get an independent **Light / Dark / System** control regardless
of these settings.

---

## 8. First workspace & owner (if you skipped it in §7)

Proteus never creates login accounts. To make the first workspace owner:

1. Start the application (§9).
2. That person **signs up** normally in the app and **verifies their email**.
3. Run:
   ```bash
   pnpm proteus workspace:create --slug <slug> --name "<Workspace Name>" --owner-email <their-verified-email>
   ```

There is no authentication backdoor and no owner invitation.

---

## 9. Start / deploy the application

`proteus install` prepares the application. Running and exposing it is your
server's job:

- a **process manager** (systemd unit, or pm2) to run `pnpm --filter @proteus/web start`
- a **reverse proxy** (nginx, Caddy) terminating **TLS** and forwarding to the app
- DNS pointing your domain at the server

A minimal generic-Linux recipe is in
[`docs/deployment/README.md`](deployment/README.md).

Then confirm everything:

```bash
pnpm proteus doctor
```

---

## 10. Troubleshooting

Every installer error tells you **what failed**, **what to do next**, and
**whether it's safe to re-run** (it almost always is — the installer never rolls
back and resumes where it stopped).

| Message | Meaning / fix |
|---|---|
| `Node <x> is not supported … needs Node 20.x` | Install Node 20 (`nvm install 20 && nvm use 20`) and re-run. |
| `pnpm was not found` | `npm install -g pnpm@10`, then re-run. |
| `Could not prepare the Proteus installer` | `pnpm install` didn't finish, wrong Node version, or low disk. Re-run with `--verbose` for the full build log. |
| `PostgreSQL is not reachable` | Start PostgreSQL / fix host, port, firewall. Re-run. |
| `PostgreSQL refused the … login` | Wrong username or password (or the login isn't allowed from this host). Re-run with the right credentials. |
| `The installer/admin login "…" cannot create databases and logins` | As a superuser: `ALTER ROLE "…" CREATEDB CREATEROLE;` (or create a dedicated bootstrap login — §3). Re-run. |
| `the database you pointed at already contains data that is not a Proteus install` | Point Proteus at an empty database, or one it set up before. |
| `this project is already configured` | Re-run with `--update` to fill in only missing settings. |
| `the database structure is in an inconsistent state` | A previous attempt left the schema half-applied. Start from an empty database, or resolve it by hand, then re-run. |
| `the file-storage folder … its parent is not writable` / `cannot write to it` | Choose a writable location or fix folder ownership. Re-run. |
| `the PostgreSQL application login "…_app" already exists, but Proteus does not have the password it needs` | A previous run created the login, then stopped before saving its password. **Recover or reset that login's password** (your PostgreSQL admin can set a new one), then re-run install and choose *“use a database you already created”*, entering that login and password. Only if you have verified the login is disposable and unused may an admin remove it and re-run — Proteus never changes or removes the login itself. Safe to re-run once the password is known. |
| `first workspace not created — … sign up … verify their email` | The owner must sign up and verify in the running app first, then `pnpm proteus workspace:create`. |

Re-run with `--verbose` to see full diagnostic output for any failure.

---

*This guide is all a buyer needs. `docs/adr/ADR-016` and `docs/adr/ADR-017` are
architecture records for people extending Proteus, not installation
instructions. `docs/INSTALLATION.md` is a deeper reference for advanced operators
and automation.*
