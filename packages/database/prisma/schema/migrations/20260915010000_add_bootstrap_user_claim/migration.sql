-- Platform Admin Bootstrap Gate v1 (ADR-027) — a database-enforced mutex
-- closing the TOCTOU race in assertUserProvisioningAllowed: two concurrent
-- first-User registrations can both observe User.count() === 0 before
-- either INSERT commits. This table's fixed-id row makes "at most one
-- caller ever wins the bootstrap slot" a database-enforced fact, the same
-- singleton-row technique platform_admin already relies on. Purely
-- additive: one new GLOBAL table, no FK, no ALTER on any existing table.

-- CreateTable
CREATE TABLE "bootstrap_user_claim" (
    "id" TEXT NOT NULL,
    "claimed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bootstrap_user_claim_pkey" PRIMARY KEY ("id")
);
