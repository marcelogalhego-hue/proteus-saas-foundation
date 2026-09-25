// Toast store (the queue behind <Toaster />) — real behavior against the
// built module. The store is import-free, so it loads without React/DOM.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL, fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

import {
  toast,
  dismissToast,
  subscribeToasts,
  getToasts,
  getServerToasts,
  MAX_TOASTS,
  TOAST_REMOVE_DELAY_MS,
} from "../dist/components/ui/toast-store.js";

const root = fileURLToPath(new URL("../", import.meta.url));

async function drain() {
  for (const t of getToasts()) dismissToast(t.id);
  await wait(TOAST_REMOVE_DELAY_MS + 20);
}

test("toast() queues an open toast with a unique id and notifies subscribers", async () => {
  await drain();
  let calls = 0;
  const unsubscribe = subscribeToasts(() => calls++);
  const a = toast({ title: "Saved", variant: "success" });
  const b = toast({ title: "Also saved" });
  unsubscribe();
  assert.notEqual(a, b);
  assert.equal(calls, 2);
  const items = getToasts();
  assert.deepEqual(items.map((t) => [t.title, t.open, t.variant]), [["Saved", true, "success"], ["Also saved", true, undefined]]);
  await drain();
});

test("a burst keeps only the newest MAX_TOASTS", async () => {
  await drain();
  for (let i = 0; i < MAX_TOASTS + 2; i++) toast({ title: `t${i}` });
  assert.equal(getToasts().length, MAX_TOASTS);
  assert.deepEqual(getToasts().map((t) => t.title), Array.from({ length: MAX_TOASTS }, (_, i) => `t${i + 2}`));
  await drain();
});

test("dismissToast() closes first (so it can animate out), then removes; unknown ids are a no-op", async () => {
  await drain();
  const id = toast({ title: "Bye" });
  dismissToast(9_999_999);
  assert.equal(getToasts().find((t) => t.id === id).open, true);
  dismissToast(id);
  assert.equal(getToasts().find((t) => t.id === id).open, false);
  await wait(TOAST_REMOVE_DELAY_MS + 20);
  assert.equal(getToasts().some((t) => t.id === id), false);
});

test("the server snapshot is always empty (toasts are client-only)", async () => {
  toast({ title: "client" });
  assert.deepEqual([...getServerToasts()], []);
  await drain();
});

test("<Toaster /> uses theme tokens only, takes translatable labels, and needs no new dependency", () => {
  const src = readFileSync(root + "src/components/ui/toast.tsx", "utf8");
  assert.match(src, /import \{ Toast as ToastPrimitive \} from "radix-ui"/);
  assert.match(src, /useSyncExternalStore\(subscribeToasts, getToasts, getServerToasts\)/);
  assert.match(src, /<ToastPrimitive\.Provider label=\{label\} duration=\{duration\} swipeDirection="right">/);
  assert.match(src, /<ToastClose aria-label=\{closeLabel\} \/>/);
  assert.match(src, /<ToastViewport label=\{`\$\{regionLabel\} \(\{hotkey\}\)`\} \/>/);
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(|\b(?:bg|text|border)-(?:black|white|red|green|blue|gray|slate|zinc)(?:-\d{2,3})?\b/);
  const pkg = JSON.parse(readFileSync(root + "package.json", "utf8"));
  assert.equal(Object.keys({ ...pkg.dependencies }).some((d) => /toast|sonner/i.test(d)), false, "no toast library added");
});
