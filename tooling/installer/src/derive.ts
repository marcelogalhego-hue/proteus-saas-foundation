import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { validateStorageRoot } from "./config.js";

/**
 * Derived defaults (Operator Installation Experience V1). The installer should
 * ASK ONCE, DERIVE WHEN SAFE, ALLOW OVERRIDE. Everything here comes from what
 * `proteus create` already recorded (`proteus.source.json`, `package.json`);
 * nothing here prompts, connects, or mutates.
 */

export interface DerivedDefaults {
  projectName?: string;
  projectSlug?: string; // validated tenant-style slug, or undefined
  /** `<slug>` as a PostgreSQL identifier (hyphens -> underscores), or undefined. */
  appDatabaseName?: string;
  appDatabaseRole?: string; // `<id>_app`
  bootstrapDatabaseRole?: string; // `<id>_installer`
  workspaceName?: string;
  workspaceSlug?: string;
  environmentName: string; // "production"
  defaultLocale: string; // "en-US"
  dbHost: string; // "localhost"
  dbPort: string; // "5432"
  /** An absolute path that passes `validateStorageRoot`, or undefined. */
  storageRoot?: string;
  proteusCommit?: string | null;
  proteusRelease?: string | null;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;
const ID_RE = /^[a-z][a-z0-9_]{0,62}$/;

function toIdentifier(slug: string): string | undefined {
  const id = slug.replace(/-/g, "_").replace(/^[^a-z]+/, "");
  return ID_RE.test(id) ? id : undefined;
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function deriveDefaults(repoRoot: string, env: NodeJS.ProcessEnv = process.env): Promise<DerivedDefaults> {
  const pkg = await readJson(join(repoRoot, "package.json"));
  const src = await readJson(join(repoRoot, "proteus.source.json"));

  const pkgName =
    typeof pkg?.name === "string" && pkg.name !== "proteus-saas-foundation" ? pkg.name : undefined;
  const srcName = typeof src?.projectName === "string" ? src.projectName : undefined;
  const srcSlug = typeof src?.projectSlug === "string" ? src.projectSlug : undefined;
  const commit = typeof src?.proteusCommit === "string" ? src.proteusCommit : null;
  const release = typeof src?.proteusRelease === "string" ? src.proteusRelease : null;

  const slugRaw = (srcSlug ?? pkgName ?? "").trim().toLowerCase();
  const slug = SLUG_RE.test(slugRaw) ? slugRaw : undefined;
  const name = srcName ?? pkgName ?? slug;
  const id = slug ? toIdentifier(slug) : undefined;

  let storageRoot: string | undefined;
  if (slug) {
    const home = env.HOME;
    const candidates = [join(dirname(repoRoot), `${slug}-storage`), home ? join(home, ".local", "share", slug) : ""];
    for (const c of candidates) {
      if (!c) continue;
      const r = validateStorageRoot(c, repoRoot);
      if (r.ok) {
        storageRoot = r.value;
        break;
      }
    }
  }

  return {
    projectName: name,
    projectSlug: slug,
    appDatabaseName: id,
    appDatabaseRole: id ? `${id}_app` : undefined,
    bootstrapDatabaseRole: id ? `${id}_installer` : undefined,
    workspaceName: name,
    workspaceSlug: slug,
    environmentName: "production",
    defaultLocale: "en-US",
    dbHost: "localhost",
    dbPort: "5432",
    storageRoot,
    proteusCommit: commit,
    proteusRelease: release,
  };
}
