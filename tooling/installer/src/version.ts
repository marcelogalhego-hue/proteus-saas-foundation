/**
 * INSTALLER / TOOL IDENTITY — not source provenance, not runtime provenance.
 *
 * Three distinct concepts (ADR-016 §29, ADR-017 §10-§11) that must never be
 * conflated:
 *
 *   A. SOURCE provenance   — "what Proteus baseline did this product tree come
 *      from?"  Canonical record: `proteus.source.json` (written by
 *      `proteus create`, committed with the product). The installer READS it;
 *      it never derives source provenance from the constants below.
 *
 *   B. INSTALLER identity  — "what version of the tool ran?"  `INSTALLER_VERSION`
 *      below; this is what `proteus --version` prints. `INSTALLER_BUILD_*`
 *      describe the Proteus release the installer PACKAGE was cut at — an
 *      attribute of the tool, NOT of any product's source.
 *
 *   C. RUNTIME provenance  — "how/when was THIS instance installed?"  Canonical
 *      record: `.proteus/instance.json` (written by `proteus install`), which
 *      embeds a COPY of the source provenance under a `source` block plus the
 *      installer identity — it does not replace `proteus.source.json`.
 *
 * `INSTALLER_BUILD_COMMIT` / `INSTALLER_BUILD_RELEASE` keep the historical
 * `proteus-v0.1.0` / `3951a53` values ON PURPOSE: they record the installer
 * build, and `proteus-v0.1.0` must not be moved. They are NEVER written as a
 * product's `proteusCommit` / `proteusRelease`.
 */

/** The installer/tool version. This is what `proteus --version` answers. */
export const INSTALLER_VERSION = "0.1.0";

/** The Proteus release tag the installer PACKAGE was built at (installer identity, not source provenance). */
export const INSTALLER_BUILD_RELEASE = "proteus-v0.1.0";

/** The Proteus commit the installer PACKAGE was built at (installer identity, not source provenance). */
export const INSTALLER_BUILD_COMMIT = "3951a53";
