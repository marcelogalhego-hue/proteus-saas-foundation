# Deploying a Proteus application

`pnpm proteus install` prepares the **application**. Running it and exposing it
to the internet is your server's job, and it is environment-specific. This page
is a **minimal, generic Linux recipe** you can adapt. It is documentation, not
automation — Proteus ships no deployment tooling.

Assumes you have already followed [`../INSTALL.md`](../INSTALL.md) through
`pnpm proteus install` and `pnpm proteus doctor` shows no failures.
[`../INSTALL.md`](../INSTALL.md) §10–§14 walk the same ground in plain language
for a less technical operator; this page is the terser operator recipe. Not sure
which reverse proxy to use? See
[`../HOSTING_COMPATIBILITY.md`](../HOSTING_COMPATIBILITY.md) for the
compatibility matrix.

---

## What you provide (not Proteus)

- **DNS** — your domain pointing at the server's IP.
- **TLS** — a certificate (Let's Encrypt via the reverse proxy is simplest).
- **A reverse proxy** — nginx or Caddy — terminating TLS and forwarding to the
  app on `127.0.0.1:3000`.
- **A process manager** — systemd (shown here) or pm2 — to build and run the app
  and restart it on reboot / crash.
- **The PostgreSQL server** — installed, running, and backed up.

---

## 1. Build the application

As the application's user, in the project directory:

```bash
pnpm --filter web build
```

## 2. Run it under systemd

`/etc/systemd/system/your-app.service`:

```ini
[Unit]
Description=Your App (Proteus)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=your-app-user
Group=your-app-group
WorkingDirectory=/path/to/your-app
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/usr/bin/env pnpm --filter web start
Restart=on-failure
RestartSec=5
# harden as appropriate:
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/path/to/your-app /path/to/your-storage-folder

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now your-app
sudo systemctl status your-app
```

The app reads its configuration from the `.env` files `proteus install` wrote.
The storage folder from `proteus install` must be writable by `User=`.

## 3. Reverse proxy + TLS

### Caddy (`/etc/caddy/Caddyfile`)

```
app.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy obtains and renews TLS automatically.

### nginx (sketch)

```nginx
server {
    listen 443 ssl;
    server_name app.yourdomain.com;
    ssl_certificate     /etc/letsencrypt/live/app.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/app.yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

> The application URL you gave `proteus install` (`BETTER_AUTH_URL`) must match
> the public HTTPS URL the proxy serves. If your proxy duplicates the `Origin`
> header (some OpenLiteSpeed builds do), see `docs/PROXY_COMPATIBILITY.md`.

## 4. Verify

```bash
curl -I https://app.yourdomain.com/
pnpm proteus doctor
```

Then create the first workspace owner if you haven't:
`pnpm proteus workspace:create --slug <slug> --name "<Name>" --owner-email <verified-email>`
(after that person has signed up and verified their email in the running app).

---

## Updating later

```bash
git pull                       # your product repo
pnpm install
pnpm proteus install           # idempotent — applies only what changed
pnpm --filter web build
sudo systemctl restart your-app
```

---

## Other environments

- **CyberPanel / OpenLiteSpeed** — same shape as above (build the app, run it
  under a process manager, put a reverse proxy in front). `proteus install`
  detects CyberPanel automatically and offers to enable its one required
  compatibility fix; `proteus doctor` also checks it. See
  `../HOSTING_COMPATIBILITY.md` for its validated status and
  `docs/PROXY_COMPATIBILITY.md` + ADR-009 for what the fix does.
- **Docker Compose** — a Compose stack has not started (ARCHITECTURE.md §15).

Each ends the same way: `pnpm proteus install`, then `pnpm proteus doctor`.
