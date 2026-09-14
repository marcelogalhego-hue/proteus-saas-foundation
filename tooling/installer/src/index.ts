/**
 * `@proteus/installer` — library surface (for tests and programmatic use).
 * The CLI entrypoint is `./cli.js` (`bin: proteus`). This package is
 * operator/dev tooling and MUST NOT be a runtime dependency of `apps/web`.
 */

export { INSTALLER_VERSION, INSTALLER_BUILD_RELEASE, INSTALLER_BUILD_COMMIT } from "./version.js";
export { redact, redactEnvValue, isSensitiveKey, maskEmail } from "./redact.js";
export { generateBetterAuthSecret, generateDbPassword, newCorrelationId } from "./secrets.js";
export {
  assembleConfig,
  parseCli,
  validateAppUrl,
  validateIdentifier,
  validateStorageRoot,
  validateSmtpStructural,
  validateInviteTtlHours,
  validateInviteCooldownSeconds,
  validateTenantSlug,
  validateEmail,
  resolveSslMode,
  buildDatabaseUrl,
  IDENTIFIER_RE,
  MIN_SECRET_LENGTH,
  type InstallConfig,
  type RawInput,
  type ParsedCli,
  type SslMode,
} from "./config.js";
export { parseEnv, mergeEnv, envTargets, describeEnvPlan, writeEnvAtomic, backupEnv } from "./env.js";
export {
  probeConnectivity,
  probeAdmin,
  classifyConnError,
  planModeA,
  applyModeA,
  planTestDatabaseCreate,
  applyTestDatabaseCreate,
  type PgConnector,
  type PgSession,
  type ConnErrorKind,
  type AdminPrivReport,
  type TestDbCreatePlan,
} from "./db.js";
export { deriveDefaults, type DerivedDefaults } from "./derive.js";
export { renderReview, type ReviewInput } from "./review.js";
export {
  composeRegistryEntries,
  diffCatalog,
  loadProjectRegistry,
  PROTEUS_CORE_PERMISSION_IDS,
  PROTEUS_CORE_PERMISSION_LISTS,
} from "./permissions.js";
export { classifyMigrateStatus, migrateStatus, migrateDeploy, prismaGenerate, type SubprocessRunner } from "./prisma.js";
export { inspectStorageRoot, createStorageRoot } from "./storage.js";
export {
  runningAsRoot,
  detectCyberPanel,
  CYBERPANEL_MARKER_PATH,
  ROOT_STORAGE_WARNING,
  ROOT_DOCTOR_STORAGE_NOTE,
  type GetUid,
  type PathExists,
} from "./platform.js";
export { bootstrapFirstTenant, type BootstrapOutcome } from "./tenant.js";
export { buildPlan, planAborts, type Step, type DetectedState } from "./plan.js";
export { preflight, hasFail, type Check } from "./preflight.js";
export { runDoctor, type DoctorReport } from "./doctor.js";
export {
  readProvenance,
  writeProvenance,
  markFirstTenantBootstrapped,
  provenancePath,
  sourceProvenancePath,
  readSourceProvenanceFile,
  resolveSourceProvenance,
  INSTANCE_SCHEMA_VERSION,
  SOURCE_PROVENANCE_FILE,
  type Provenance,
  type SourceProvenance,
  type ProvenanceOrigin,
  type ResolvedSource,
  type ReadSourceResult,
  type WriteProvenanceResult,
  type MarkFirstTenantBootstrappedResult,
} from "./provenance.js";
export {
  systemContext,
  realInstallerDb,
  type InstallerDb,
  type TenantBootstrapState,
  type PlatformAdminInfo,
} from "./db-installer.js";
export { collectInteractive, type PromptIO, type CollectOptions } from "./prompts.js";
export {
  cmdInstall,
  cmdDoctor,
  cmdPermissionsSync,
  cmdTenantBootstrap,
  cmdPlatformAdminSet,
  cmdTestDbInit,
  realTestDbSafety,
  applyDerived,
  commandHelp,
  type Env,
  type TestDbSafety,
} from "./commands.js";
