import { StorageUnreachableError, type StorageProvider } from "../provider.js";
import { createLocalStorageProvider } from "./local-provider.js";

/**
 * Resolve the configured `StorageProvider` (ADR-014 §4, §34). v1: `local` only.
 * Built lazily at first use and cached per process.
 *
 * `@proteus/config/server` is `import "server-only"`, so it is imported
 * DYNAMICALLY here (call time), not statically — otherwise `node --test` would
 * throw when loading a module that transitively pulls it in. Tests always inject
 * their own provider via `createFilesService({ provider })` and never reach this.
 */
let cached: StorageProvider | undefined;

export async function getStorageProvider(): Promise<StorageProvider> {
  if (cached) return cached;
  const { getStorageEnv } = await import("@proteus/config/server");
  const env = getStorageEnv();
  if (env.provider === "local") {
    cached = createLocalStorageProvider({ root: env.localRoot });
    return cached;
  }
  throw new StorageUnreachableError(new Error(`unsupported storage provider "${env.provider}"`));
}

/** The configured Proteus hard size ceiling (bytes). Dynamically imported. */
export async function getConfiguredMaxBytes(): Promise<number> {
  const { getStorageEnv } = await import("@proteus/config/server");
  return getStorageEnv().maxBytes;
}

/** Test hook — drop the cached provider. */
export function resetStorageProviderForTest(): void {
  cached = undefined;
}
