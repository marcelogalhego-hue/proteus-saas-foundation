# Installing a Proteus application

This is the one guide to standing up a Proteus application, written for someone
who is **not** a Proteus developer and may be only lightly technical. You will
run some commands on a Linux server (or ask someone to run them for you), but
you will never be asked about how Proteus is built — only about **your
application** and **your server**.

## Read this first: three different things

These are **not** the same step, and finishing one does **not** finish the
others:

| Stage | What it means | Done by |
|---|---|---|
| **Installation** | Your application is *configured*: database set up, settings written, structure applied. | `pnpm proteus install` (this guide, §1–§9) |
| **Running service** | The application is *actually running* as a background service that survives a reboot. | You, with a process manager (§11) |
| **Public deployment** | People on the internet can open your domain and reach the app. | You, with DNS + a reverse proxy + TLS (§12) |

> **`pnpm proteus install` finishes the first stage only.** It configures your
> application; it does not start it as a service and does not deploy it to the
> internet. Unless you set those up separately, sections 10–14 are how you get
> from "installed" to "live".

The whole journey:

```
get Proteus  →  proteus create  →  pnpm install  →  proteus install
             →  run it as a service  →  connect your domain  →  proteus doctor
```

---

## 1. What you are installing

- **Proteus** is the *foundation* (the source code base) that your product is
  built from. You received authorized access to it as a private Git repository
  or an archive.
- **`proteus create`** makes an independent copy of that foundation for **your**
  product — its own folder, its own future Git history.
- **`proteus install`** *configures* that copy into a working instance: it
  connects a database, writes settings, applies the database structure, and
  prepares the app to be started.
- **`proteus install` does not put your app on the internet.** It does not start
  a permanent service, does not set up a web server, and does not touch DNS or
  TLS certificates. Those are separate steps you do afterward (§11–§12).
- **Your product's own data models are part of the foundation contract.**
  Proteus owns the database mechanism (one PostgreSQL connection, one Prisma
  project, one migration history); your product owns its tenant-scoped domain
  models and repositories and adds them after `proteus create`. The Foundation
  stays product-agnostic. `install` / `create` / `doctor` behave exactly as
  described here whether or not your product has added models. Building product
  features is covered in
  [`docs/WORKING_WITH_AGENTS.md`](WORKING_WITH_AGENTS.md) and
  [`docs/adr/ADR-018`](adr/ADR-018-product-persistence-foundation-v1.md).

---

## 2. Before you start

You need a Linux server (a VPS or a dedicated machine) that you can log into and
run commands on. On that server, check each item below. "Success" is what you
should see.

| You need | Command to check it | Success looks like |
|---|---|---|
| **A Linux server** you can administer | `uname -a` | prints a Linux kernel line |
| **Node.js**, version 20 | `node -v` | `v20.` followed by more numbers (e.g. `v20.18.1`) |
| **pnpm**, version 10 | `pnpm -v` | `10.` followed by more numbers |
| **PostgreSQL**, version 14 or newer, reachable from this server | `psql --version` | `psql (PostgreSQL) 14.x` or higher |
| **A domain name** (only if you want public access) | — | you own it and can edit its DNS records |
| **Access to a web server / reverse proxy** (only for public access) | — | you can edit nginx / Caddy / OpenLiteSpeed config |
| **The Linux user the app will run as** | `whoami` | a non-root user, e.g. `appuser` (you can create one) |

If something is missing:

- **Node 24** (20 to 24 work; 24 is recommended) — install [nvm](https://github.com/nvm-sh/nvm), then
  `nvm install 24 && nvm use 24`. Or download from [nodejs.org](https://nodejs.org/).
  *(Node is the runtime that runs the application.)*
- **pnpm 10** — `npm install -g pnpm@10`.
  *(pnpm downloads and links the project's building blocks.)*
- **PostgreSQL** — install it with your Linux distribution's package manager
  (e.g. `apt install postgresql`). Proteus does **not** install it for you.
  *(PostgreSQL is the database that stores your application's data.)*

Proteus never installs PostgreSQL, Node, a web server, TLS certificates, or a
process manager for you. It configures the **application** and nothing else.

Not sure which reverse proxy to use, or already committed to one (e.g.
CyberPanel)? See [`docs/HOSTING_COMPATIBILITY.md`](HOSTING_COMPATIBILITY.md)
for hosting requirements and a compatibility matrix before you continue.

---

## 3. Database — the recommended path

Your application needs a PostgreSQL **database** and a **login** (username +
password) to use it. There are two ways to provide them.

### Recommended: use a database and login that already exist

This is the simplest and safest path, especially if you are less comfortable
with PostgreSQL.

1. Create an empty database and a login for it **now**, before running the
   installer — using your hosting provider's control panel, a managed-database
   dashboard, or by asking whoever administers your PostgreSQL server. You just
   need:
   - a database name (e.g. `myapp`)
   - a login and password that can use that database
   - the host and port (usually `localhost` and `5432`)
2. During the installer's Database section (§7), choose
   **"Use a database you already created"** and type in those details. Proteus
   builds the connection string for you — you never type a `postgresql://…` URL.

### Advanced alternative: let Proteus create the database

Proteus can create a dedicated database and a least-privilege login for your app
automatically. For this it needs a **temporary PostgreSQL admin login** that is
allowed to create databases and logins. Create it once, as a PostgreSQL
superuser:

```bash
sudo -u postgres psql -c \
  "CREATE ROLE <slug>_installer LOGIN PASSWORD '<choose-a-strong-password>' CREATEDB CREATEROLE NOSUPERUSER;"
```

Replace `<slug>` with your project's short name. You give this login and its
password to the installer; it is used **only** during installation. The
application itself always runs as a separate, limited login (`<slug>_app`) that
Proteus creates. Afterward you may remove the temporary login:

```bash
sudo -u postgres psql -c 'DROP ROLE <slug>_installer;'
```

---

## 4. Create the product

From **inside the Proteus source** you were given, create your product's own
folder.

**First, preview it** — `--dry-run` means *"show me what would happen, but
change nothing"*:

```bash
node tooling/installer/create.mjs /path/to/your-app --name "Your App" --dry-run
```

**Then create it for real:**

```bash
node tooling/installer/create.mjs /path/to/your-app --name "Your App"
```

This copies the foundation into a new folder — without Proteus's Git history,
secrets, or build output — records which Proteus version it came from, and
stops. It does **not** install anything or start anything.

**If you ran that as `root`,** give the new folder to the user the app will run
as, so that later steps don't create root-owned files:

```bash
chown -R <app-user>:<app-group> /path/to/your-app
```

(Details: [`docs/PROJECT_INITIALIZATION.md`](PROJECT_INITIALIZATION.md).)

---

## 5. Install dependencies

```bash
cd /path/to/your-app
pnpm install
```

**What this does:** downloads and links every building block the project needs,
and makes the `proteus` command available in this folder (`pnpm proteus …`).

**What this does NOT do:** it does not configure your app, does not touch a
database, and does not start anything.

The **first** `pnpm proteus …` command you run (other than `create`) compiles
the installer once — this is normal and happens automatically:

```
Preparing the Proteus installer (first run, one time)…
✓ Installer ready (30s)
```

To do that as its own step up front, run `pnpm proteus prepare`. Add
`--verbose` to any command to see full output.

---

## 6. Preview the installation

```bash
pnpm proteus install --dry-run
```

**What `--dry-run` means:** the installer asks you the questions, then shows you
the complete plan — and stops **without changing anything**.

During a dry run:

- you go through the **five short sections** (Application, Database, File
  storage, Email, First workspace)
- it shows the **Review screen** — everything it *would* create and change
- **nothing is written, migrated, created, or sent**
- it may run **read-only** checks against your database (just looking, never
  writing)
- the first time, it may spend ~30s preparing the installer locally

Use this to sanity-check your answers before committing.

---

## 7. Install for real

```bash
pnpm proteus install
```

You go through the same five sections:

### 1/5 · Application
- **Public URL of this application** — e.g. `https://app.yourdomain.com`. This is
  the address people will eventually use. Required. (It's fine that the domain
  isn't live yet — you're just telling the app what its own address will be.)
- **Display name** — defaults to your project name.

### 2/5 · Database
Pick one:
- **Use a database you already created** *(recommended — see §3)* — type in
  host, port, database name, login, and password (hidden as you type).
- **Create a new database and login** *(advanced)* — provide the temporary admin
  login from §3; Proteus creates the app's database and login, and generates the
  app login's password for you.

Proteus checks the database connection **before** the Review screen and tells
you in plain language if it can't reach PostgreSQL, the login is wrong, or the
admin login can't create databases — each with the fix and whether it's safe to
re-run (it is).

### 3/5 · File storage
- **Folder for uploaded files** — a folder on disk, outside the app folder. A
  safe default is offered. This is where user uploads are stored.

### 4/5 · Email
- **Set up outbound email now?** — optional. If you skip it: outside
  production, the app keeps outgoing mail in a local folder for testing; **in
  production, anything that needs to send an email — including verifying a new
  sign-up — will fail** until you configure real email (SMTP).

### 5/5 · First workspace & owner
- **Create the first workspace and owner now?** — optional, and it needs a
  person who has **already signed up and verified their email in the running
  app** — which isn't possible yet if the app isn't running. Most operators skip
  this here and do it after the app is live (§14 / §8).

### Review & confirm
Proteus shows the full plan — with **no passwords or secrets shown** — then asks
once:

```
Proceed?  [y/N]
```

Type `y` and press Enter. From there it runs to completion with no more
questions. (`N` / Enter cancels and changes nothing.)

Anything technical you don't want in this flow — SSL mode, environment name,
pasting a full connection URL, the admin database name — is hidden unless you
run `pnpm proteus install --advanced`, or pass it as a flag / environment
variable.

---

## 8. What `proteus install` DOES

| It does this | Notes |
|---|---|
| Sets up / connects your app's database & login | If you chose "create", it creates them; if "use existing", it just connects |
| Generates the app's security secrets | e.g. the session-signing secret |
| Writes the app's configuration files | the `.env` files the app reads on start |
| Applies the database structure (tables, indexes) | runs the pending database migrations |
| Prepares the data-access layer | so the app can talk to the database |
| Loads the permission catalogue | the built-in roles/permissions the app uses |
| Creates the file-storage folder | if it doesn't exist and the location is writable |
| Records installation metadata | a small `.proteus/instance.json` file, no secrets |

It is **idempotent**: running it again is safe and only applies what's missing.
It never rolls back, and it resumes where it stopped.

---

## 9. What `proteus install` does NOT do

| It does NOT do this | You do this later |
|---|---|
| Start the application permanently | §11 — a process manager (systemd) |
| Create a systemd or PM2 service | §11 |
| Keep the app running after a reboot | §11 |
| Configure OpenLiteSpeed / nginx / Caddy | §12 — a reverse proxy |
| Configure DNS | §12 — at your domain registrar / DNS host |
| Configure Cloudflare | §12 |
| Obtain or install TLS/HTTPS certificates | §12 — usually the reverse proxy does this |
| Publish the app to the internet | §11 + §12 together |
| Configure real outbound email (SMTP) | optional, whenever you want |
| Build the app for production (`next build`) | §10 / §11 — done before first start |

> **⚠️ Expectation check:** when `pnpm proteus install` prints its success
> summary, your application is **configured**, but Proteus has not started or
> publicly deployed it. Unless you prepared those pieces separately, you still
> need a persistent application service, a reverse proxy, DNS and TLS as
> applicable. Continue with §10.

---

## 10. Test the app manually (temporary)

This is a quick, **temporary** way to confirm the app starts. It is **not** how
you run it in production.

Build it once (production build — required before `start`):

```bash
pnpm --filter web build
```

Then start it in the foreground:

```bash
pnpm --filter web start
```

**This guide uses port `3000` everywhere** — it is the default and you do not
have to change it. If you *do* want a different port, set `PORT` when you start
it:

```bash
PORT=<your-port> pnpm --filter web start
```

If you change the port, use that **same** value in every later stage: the
`curl` check below, the systemd unit (§11), and the reverse-proxy target (§12).

**Understand what this is:**

- It runs **in your terminal**. The terminal is now busy showing its logs.
- **If you close the terminal (or your SSH session drops), the app stops.**
- It does **not** restart on crash or reboot.
- This is a smoke test, **not a deployment method**.

While it's running, open a **second** terminal on the same server and check it
responds:

```bash
curl -I http://127.0.0.1:3000/
```

Success looks like an `HTTP/1.1 200 OK` (or a `3xx` redirect to the login page).
A "connection refused" means the app isn't actually listening — check the first
terminal for an error.

Press `Ctrl+C` in the first terminal to stop it, then set up a real service
(§11).

---

## 11. Make the app run permanently

A **process manager** is a small piece of the operating system whose job is to
keep your application running: start it on boot, restart it if it crashes, and
collect its logs. Without one, your app only runs while you're personally
holding a terminal open.

The recommended path for Proteus V1 is **systemd** (built into essentially every
modern Linux server). PM2 is a fine alternative but is not covered as the
primary path here.

### systemd (recommended)

1. Build the app once, as the app's user, in the project folder:

   ```bash
   pnpm --filter web build
   ```

2. Create `/etc/systemd/system/your-app.service` (replace the placeholders):

   ```ini
   [Unit]
   Description=Your App (Proteus)
   After=network.target postgresql.service
   Wants=postgresql.service

   [Service]
   Type=simple
   User=<app-user>
   Group=<app-group>
   WorkingDirectory=/path/to/your-app
   Environment=NODE_ENV=production
   Environment=PORT=3000
   # keep this port equal to the one the reverse proxy forwards to (§12);
   # pnpm must be on PATH for the service; adjust if it lives elsewhere:
   ExecStart=/usr/bin/env pnpm --filter web start
   Restart=on-failure
   RestartSec=5
   NoNewPrivileges=true
   ProtectSystem=strict
   ReadWritePaths=/path/to/your-app /path/to/your-storage-folder

   [Install]
   WantedBy=multi-user.target
   ```

3. Enable and start it:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now your-app
   sudo systemctl status your-app
   ```

   `enable` makes it start on every boot; `--now` starts it immediately;
   `status` should show `active (running)`.

4. View its logs at any time:

   ```bash
   journalctl -u your-app -f
   ```

The service runs as `User=`, which **must** own the project folder and be able
to write the storage folder from §7. The app reads its configuration from the
`.env` files `proteus install` wrote.

Full recipe, including PM2 notes:
[`docs/deployment/README.md`](deployment/README.md).

---

## 12. Connect your domain to the app

Right now the app answers only on `127.0.0.1:3000` — the server talking to
itself. (`3000` is the default from §10/§11; if you chose a different `PORT`,
substitute it everywhere below.) To let the public reach it by domain name, you
put a **reverse proxy** (a web server) in front of it:

```
browser  →  your domain (DNS)  →  web server / reverse proxy  →  127.0.0.1:3000  →  the app
```

You need three things, none of them provided by Proteus:

1. **DNS** — an `A` record for your domain (e.g. `app.yourdomain.com`) pointing
   at your server's public IP address. Set this at your domain registrar or DNS
   host.
2. **A reverse proxy** — nginx, Caddy, or OpenLiteSpeed — that receives requests
   on ports 80/443 and forwards them to `127.0.0.1:3000`.
3. **TLS (HTTPS)** — a certificate for your domain. Caddy does this
   automatically; nginx typically uses Let's Encrypt / certbot.

Minimal Caddy example (`/etc/caddy/Caddyfile`):

```
app.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

nginx and a fuller walkthrough are in
[`docs/deployment/README.md`](deployment/README.md). Not sure your reverse
proxy is compatible, or using CyberPanel / OpenLiteSpeed? See
[`docs/HOSTING_COMPATIBILITY.md`](HOSTING_COMPATIBILITY.md) for the
compatibility matrix, and [`docs/PROXY_COMPATIBILITY.md`](PROXY_COMPATIBILITY.md)
for the technical detail.

> The **Public URL** you gave the installer must match the real HTTPS address the
> proxy serves (this is stored as `BETTER_AUTH_URL`). If they differ, login will
> fail.

### Three different "SSL / security" things — don't confuse them

| Thing | Where it lives | What it's for |
|---|---|---|
| **Cloudflare / DNS / TLS certificate** | between the browser and your reverse proxy | encrypting and routing public internet traffic to your server |
| **PostgreSQL SSL mode** | between the app and the database | encrypting the app↔database connection (for a local database this is normally `disable`; Proteus handles it — you are not asked) |
| **The local app port (`127.0.0.1:3000`)** | inside your server only | how the reverse proxy reaches the app; never exposed to the internet directly |

---

## 13. Final validation — `doctor`

```bash
pnpm proteus doctor
```

**Run this. Do not skip it.** `doctor` is a read-only health check of your
**installation** — configuration, secrets, `.env` files, database connection,
database structure, permissions, and the storage folder. Every line is one of:

- **PASS** — this part is fine.
- **WARN** — worth reviewing, but the installation can still be valid (e.g.
  "no SMTP configured", "storage folder is world-writable").
- **FAIL** — fix this before you consider the deployment complete. `doctor` exits
  with an error if any check FAILs.

> `doctor` checks that the app is **correctly installed**. It does **not** check
> that the service is running or that your domain works — those you verify with
> `systemctl status` (§11) and by opening the URL in a browser (§12/§14).

---

## 14. After installation — the checklist

Work down this list. When every line is true, you are actually live.

- [ ] The project folder is owned by the app's Linux user (not `root`).
- [ ] The storage folder from §7 is writable by that user.
- [ ] `pnpm proteus doctor` shows **no FAIL**.
- [ ] The app service is running: `sudo systemctl status your-app` → `active (running)`.
- [ ] The service is enabled on boot: `sudo systemctl is-enabled your-app` → `enabled`.
- [ ] DNS for your domain points at the server: `dig +short app.yourdomain.com`.
- [ ] The reverse proxy is configured and reloaded.
- [ ] Opening `https://app.yourdomain.com` in a browser loads the app.
- [ ] The **login page** loads (styles, no errors).
- [ ] *(optional)* Real outbound email (SMTP) is configured.
- [ ] *(optional / if skipped in §7)* The first workspace & owner exist — see §8:
      the person signs up and verifies their email in the running app, then you
      run `pnpm proteus workspace:create --slug <slug> --name "<Name>" --owner-email <their-verified-email>`.
- [ ] *(if you used the advanced "create database" path)* The temporary
      `<slug>_installer` PostgreSQL login is removed if you no longer need it.

### Optional: branding & theme

Your product's look is **configuration**, not an install question. Set these in
`apps/web/.env` (they take effect on the next restart, no rebuild):

| Setting | Default | Meaning |
|---|---|---|
| `PROTEUS_THEME_PRESET` | `slate` | the visual preset your product uses |
| `PROTEUS_THEME_PRESET_SELECTOR` | `false` | whether end users can pick a preset (leave `false` for a shipped product) |
| `PROTEUS_POWERED_BY` | `true` | show the small "Powered by Proteus" footer (`false` for white-label) |
| `PROTEUS_POWERED_BY_URL` | `https://github.com/marcelogalhego-hue/proteus-saas-foundation` | where that footer links |

End users always get an independent **Light / Dark / System** switch regardless.

---

## 15. Troubleshooting

Installer errors always tell you **what failed**, **what to do**, and **whether
it's safe to re-run** (it almost always is). Below are the common situations
*after* install, plus a few install-time ones.

### The site shows "404 Not Found"
- **What it means:** something answered, but not your app — usually the reverse
  proxy's default page, or it's pointing at the wrong place.
- **What to check:** the reverse proxy config forwards to `127.0.0.1:3000` (or
  your chosen port); the app is actually running (`systemctl status your-app`).
- **What to do next:** fix the `reverse_proxy` / `proxy_pass` target, reload the
  proxy, confirm `curl -I http://127.0.0.1:3000/` works on the server.
- **Safe to retry?** Yes.

### The site shows "503 Service Unavailable"
- **What it means:** the reverse proxy is up but can't get a response from the
  app behind it.
- **What to check:** `systemctl status your-app` (is it `active (running)`?);
  `journalctl -u your-app -e` for a crash; the port in the service matches the
  port in the proxy.
- **What to do next:** start/fix the service, then reload the proxy.
- **Safe to retry?** Yes.

### Cloudflare shows "Error 522" (connection timed out)
- **What it means:** Cloudflare reached your server's IP but nothing accepted the
  connection on 80/443.
- **What to check:** the reverse proxy is running and listening on 80/443; the
  server firewall allows those ports; DNS points at the right IP.
- **What to do next:** start the reverse proxy, open the firewall ports, correct
  the DNS `A` record.
- **Safe to retry?** Yes.

### It works on `localhost` but not on the domain
- **What it means:** the app is fine; the path from the internet to it isn't.
- **What to check:** DNS (`dig +short app.yourdomain.com` → your server IP);
  the reverse proxy config and that it was reloaded; TLS certificate present;
  the **Public URL** you gave the installer matches the real HTTPS URL.
- **What to do next:** fix whichever link is broken (usually DNS or proxy
  config). If the Public URL is wrong, re-run `pnpm proteus install --update`
  with the correct URL.
- **Safe to retry?** Yes.

### The app stops when I close the terminal
- **What it means:** you started it manually (§10) instead of as a service.
- **What to check:** whether a systemd service exists
  (`systemctl status your-app`).
- **What to do next:** set up the systemd service (§11). Never rely on
  `pnpm --filter web start` in a terminal for production.
- **Safe to retry?** Yes.

### The systemd service won't start ("pnpm: command not found" or similar)
- **What it means:** the service environment can't find `pnpm` or `node`.
- **What to check:** `which pnpm` as the app user; whether it's under a
  version-manager path (nvm) that systemd doesn't load.
- **What to do next:** use an absolute path in `ExecStart`, or add the directory
  via `Environment=PATH=…` in the unit, then `systemctl daemon-reload` and
  restart.
- **Safe to retry?** Yes.

### `doctor` warns about storage folder ownership
- **What it means:** the folder for uploads exists but its permissions are loose
  (world-writable) or it's owned by `root`.
- **What to check:** `ls -ld /path/to/your-storage-folder`.
- **What to do next:** `chown -R <app-user>:<app-group> /path/to/your-storage-folder`
  and tighten permissions (e.g. `chmod 750`). Re-run `pnpm proteus doctor`.
- **Safe to retry?** Yes — it's a WARN, not a FAIL; the app still runs, but fix
  it before going live.

### "PostgreSQL refused the … login" (authentication failed)
- **What it means:** wrong username/password, or that login isn't allowed to
  connect from this server.
- **What to check:** the credentials; PostgreSQL's `pg_hba.conf` rules for this
  host; that the database name exists.
- **What to do next:** re-run `pnpm proteus install` with correct credentials, or
  fix the PostgreSQL access rule.
- **Safe to retry?** Yes — nothing was changed.

### "the database you pointed at already contains data that is not a Proteus install"
- **What it means:** the target database has tables that aren't Proteus's — the
  installer will not touch someone else's data.
- **What to check:** whether you pointed at the wrong database.
- **What to do next:** point Proteus at an **empty** database, or one it set up
  before, then re-run.
- **Safe to retry?** Yes.

### "Node <x> is not supported" / "pnpm was not found"
- **What it means:** the required tool version isn't active in this shell.
- **What to check:** `node -v` (need `v20.x`), `pnpm -v` (need `10.x`).
- **What to do next:** `nvm install 20 && nvm use 20`; `npm install -g pnpm@10`.
  Then re-run.
- **Safe to retry?** Yes.

### "the PostgreSQL application login "…_app" already exists, but Proteus does not have the password it needs"
- **What it means:** a previous "create database" run made the login, then
  stopped before saving its password.
- **What to check:** whether you can recover or reset that login's password.
- **What to do next:** **recover or reset the password** (your PostgreSQL admin
  can set a new one), then re-run install and choose *"use a database you
  already created"* with that login and password. Proteus never changes or
  removes the login itself.
- **Safe to retry?** Yes, once the password is known.

Re-run any installer command with `--verbose` for full diagnostic output.

---

*This is the installation guide. [`docs/deployment/README.md`](deployment/README.md) is
the generic Linux deployment recipe. [`docs/INSTALLATION.md`](INSTALLATION.md) is
a deeper reference for advanced operators and automation. `docs/adr/ADR-016` and
`docs/adr/ADR-017` are architecture records for people extending Proteus, not
installation instructions.*
