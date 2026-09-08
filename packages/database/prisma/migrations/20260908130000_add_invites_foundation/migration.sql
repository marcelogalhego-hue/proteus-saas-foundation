-- Invites / Tenant Invitations Foundation v1 (ADR-015). Purely additive:
-- one enum, the `tenant_invite` table, its indexes, one tenant FK
-- (ON DELETE CASCADE) and one tenant-inclusive composite role FK
-- (ON DELETE RESTRICT). No ALTER on any pre-existing table
-- (`Tenant.tenantInvites` / `Role.tenantInvites` are Prisma-only virtual
-- back-relations — no column is added to `tenant` or `role`).

-- CreateEnum
CREATE TYPE "tenant_invite_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED');

-- CreateTable
CREATE TABLE "tenant_invite" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "email_original" TEXT NOT NULL,
    "token_hash" TEXT,
    "status" "tenant_invite_status" NOT NULL DEFAULT 'PENDING',
    "role_id" UUID,
    "role_key_snapshot" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "invited_by_user_id" TEXT NOT NULL,
    "accepted_by_user_id" TEXT,
    "accepted_at" TIMESTAMP(3),
    "declined_at" TIMESTAMP(3),
    "revoked_by_user_id" TEXT,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_invite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tenant_invite_tenant_id_status_created_at_idx" ON "tenant_invite"("tenant_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "tenant_invite_tenant_id_email_idx" ON "tenant_invite"("tenant_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_invite_tenant_id_id_key" ON "tenant_invite"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_invite_token_hash_key" ON "tenant_invite"("token_hash");

-- CreateIndex (hand-written — Prisma cannot express a partial index).
-- The concurrency backstop for the "at most one PENDING invite per
-- (tenant_id, email)" rule (ADR-015 §18): the application revokes any prior
-- PENDING row before inserting a new one, inside one transaction; this index
-- makes a racing double-insert fail instead of creating two live invites.
CREATE UNIQUE INDEX "tenant_invite_one_pending_per_email"
    ON "tenant_invite"("tenant_id", "email")
    WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "tenant_invite" ADD CONSTRAINT "tenant_invite_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_invite" ADD CONSTRAINT "tenant_invite_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "role"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
