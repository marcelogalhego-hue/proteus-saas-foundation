// Invitation success feedback — the one Foundation toast outlet, fed only
// after a CONFIRMED success. Source-level checks (apps/web's convention);
// the store's behavior is tested in packages/ui/test/toast.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");
const INVITE = "components/workspace/invite-member-sheet.tsx";

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" || name.startsWith(".next") ? [] : sourceFiles(p);
    return /\.(tsx|ts)$/.test(name) ? [relative(root, p)] : [];
  });
}

test("<Toaster /> is mounted exactly once, in the root layout, with translated labels", () => {
  const mounts = [...sourceFiles(root + "app"), ...sourceFiles(root + "components"), ...sourceFiles(root + "lib")]
    .filter((rel) => /<Toaster\b/.test(read(rel)));
  assert.deepEqual(mounts, ["app/layout.tsx"]);
  const layout = read("app/layout.tsx");
  assert.match(layout, /import \{ Toaster, TooltipProvider \} from "@proteus\/ui";/);
  assert.match(layout, /const tToast = await getTranslations\("toast"\);/);
  assert.match(layout, /<Toaster label=\{tToast\("label"\)\} regionLabel=\{tToast\("regionLabel"\)\} closeLabel=\{tToast\("close"\)\} \/>/);
});

test("the invite success toast fires only in the confirmed-success branch, after the sheet closes and the list refreshes", () => {
  const src = read(INVITE);
  const body = src.slice(src.indexOf("startTransition(async () => {"), src.indexOf("async function handleCopyLink"));
  const failed = body.indexOf("if (!result.ok) {");
  const undelivered = body.indexOf("if (!result.emailDelivered) {");
  const close = body.indexOf("handleOpenChange(false);");
  const refresh = body.indexOf("router.refresh();", close);
  const toastCall = body.indexOf("toast({");
  assert.ok(failed > 0 && failed < undelivered && undelivered < close && close < refresh && refresh < toastCall, "validation/auth failure and delivery failure both return before the toast");
  assert.equal([...src.matchAll(/\btoast\(\{/g)].length, 1, "exactly one toast call");
  // each early-return branch ends before the toast
  assert.match(body.slice(failed, undelivered), /return;\s*\}/);
  assert.match(body.slice(undelivered, close), /setUndeliveredAcceptUrl\(result\.acceptUrl\);\s*return;/);
  assert.match(body, /toast\(\{\s*variant: "success",\s*title: t\("inviteForm\.successTitle"\),\s*description: t\("inviteForm\.successDescription", \{ email: invitedEmail \}\),\s*\}\);/);
});

test("the invited address is captured before the form resets (the toast never shows an empty email)", () => {
  const src = read(INVITE);
  const capture = src.indexOf("const invitedEmail = email;");
  assert.ok(capture > 0 && capture < src.indexOf("startTransition(async () => {"));
});

test("toast strings exist in both locales", () => {
  for (const locale of ["en-US", "pt-BR"]) {
    const m = JSON.parse(read(`messages/${locale}.json`));
    for (const k of ["label", "regionLabel", "close"]) assert.equal(typeof m.toast[k], "string", `${locale} toast.${k}`);
    assert.equal(typeof m.workspace.members.inviteForm.successTitle, "string", locale);
    assert.match(m.workspace.members.inviteForm.successDescription, /\{email\}/, locale);
  }
});
