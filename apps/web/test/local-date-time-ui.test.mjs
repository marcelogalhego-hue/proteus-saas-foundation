// Instants are shown in the VIEWER's time zone (@proteus/ui LocalDateTime).
// A Server Component formatting a date with Intl runs in the server's zone
// (UTC on a VPS), which is wrong for the person reading it. Source-level
// checks (apps/web's convention).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" || name.startsWith(".next") ? [] : sourceFiles(p);
    return /\.(tsx|ts)$/.test(name) ? [relative(root, p)] : [];
  });
}

test("no app page or component formats dates itself (use LocalDateTime / formatInstant from @proteus/ui; number toLocaleString is fine)", () => {
  const offenders = ["app", "components", "lib"]
    .flatMap((d) => sourceFiles(root + d))
    .filter((f) => /Intl\.DateTimeFormat|toLocale(Date|Time)String\(/.test(read(f)));
  assert.deepEqual(offenders, []);
});

test("the invite page shows the expiry with LocalDateTime and the app locale", () => {
  const src = read("app/(auth)/invite/[token]/page.tsx");
  assert.match(src, /import \{[^}]*\bLocalDateTime\b[^}]*\} from "@proteus\/ui"/);
  assert.match(src, /t\.rich\("expiresLine", \{ date: \(\) => <LocalDateTime value=\{resolved\.expiresAt\} locale=\{locale\} \/> \}\)/);
  for (const loc of ["en-US", "pt-BR"]) {
    const messages = JSON.parse(read(`messages/${loc}.json`));
    const line = JSON.stringify(messages).match(/"expiresLine":"([^"]*)"/)[1];
    assert.match(line, /<date><\/date>/, `${loc} expiresLine must carry the <date></date> slot`);
  }
});

test("the members page shows invite expiry with LocalDateTime", () => {
  const src = read("app/workspace/members/page.tsx");
  assert.match(src, /<LocalDateTime value=\{invite\.expiresAt\} locale=\{locale\} \/>/);
});
