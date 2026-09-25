// AlertDialog primitive — source-level contract (Radix handles focus trap,
// Escape and the alertdialog role; this checks our wrapper keeps them intact).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL, fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const src = readFileSync(root + "src/components/ui/alert-dialog.tsx", "utf8");

test("built on Radix AlertDialog from the existing radix-ui dependency", () => {
  assert.match(src, /import \{ AlertDialog as AlertDialogPrimitive \} from "radix-ui"/);
  const pkg = JSON.parse(readFileSync(root + "package.json", "utf8"));
  assert.equal(Object.keys({ ...pkg.dependencies }).some((d) => /alert-dialog/i.test(d)), false, "no new dependency");
});

test("Cancel is a plain Radix Cancel (closes without acting); Action/Cancel reuse the Button styles", () => {
  assert.match(src, /<AlertDialogPrimitive\.Cancel\s+data-slot="alert-dialog-cancel"/);
  assert.match(src, /className=\{cn\(buttonVariants\(\{ variant: "outline" \}\), className\)\}/);
  assert.match(src, /className=\{cn\(buttonVariants\(\{ variant \}\), className\)\}/);
  assert.match(src, /variant\?: "default" \| "destructive"/);
});

test("content is centered, width-capped for phones, and uses theme tokens only", () => {
  assert.match(src, /fixed top-1\/2 left-1\/2 z-50 flex w-\[calc\(100%-2rem\)\] max-w-md -translate-x-1\/2 -translate-y-1\/2/);
  assert.match(src, /bg-popover/);
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(|\b(?:bg|text|border)-(?:red|green|blue|gray|slate|zinc)-\d{2,3}\b/);
});
