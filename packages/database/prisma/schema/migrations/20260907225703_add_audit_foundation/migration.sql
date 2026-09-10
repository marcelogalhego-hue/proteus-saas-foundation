-- CreateEnum
CREATE TYPE "audit_actor_type" AS ENUM ('USER', 'SERVICE');

-- CreateEnum
CREATE TYPE "audit_outcome" AS ENUM ('SUCCESS', 'FAILURE', 'DENIED');

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "outcome" "audit_outcome" NOT NULL,
    "actor_type" "audit_actor_type" NOT NULL,
    "actor_id" TEXT,
    "actor_label" TEXT,
    "resource_type" TEXT,
    "resource_id" TEXT,
    "resource_label" TEXT,
    "metadata" JSONB,
    "correlation_id" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_audit_event" (
    "id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "outcome" "audit_outcome" NOT NULL,
    "actor_type" "audit_actor_type" NOT NULL,
    "actor_id" TEXT,
    "actor_label" TEXT,
    "target_tenant_id" UUID,
    "resource_type" TEXT,
    "resource_id" TEXT,
    "resource_label" TEXT,
    "metadata" JSONB,
    "reason" TEXT,
    "correlation_id" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_event_tenant_id_occurred_at_idx" ON "audit_event"("tenant_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_event_tenant_id_resource_type_resource_id_occurred_at_idx" ON "audit_event"("tenant_id", "resource_type", "resource_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_event_tenant_id_actor_id_occurred_at_idx" ON "audit_event"("tenant_id", "actor_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_event_tenant_id_event_occurred_at_idx" ON "audit_event"("tenant_id", "event", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_event_tenant_id_correlation_id_idx" ON "audit_event"("tenant_id", "correlation_id");

-- CreateIndex
CREATE UNIQUE INDEX "audit_event_tenant_id_id_key" ON "audit_event"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "system_audit_event_occurred_at_idx" ON "system_audit_event"("occurred_at" DESC);

-- CreateIndex
CREATE INDEX "system_audit_event_event_occurred_at_idx" ON "system_audit_event"("event", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "system_audit_event_actor_id_occurred_at_idx" ON "system_audit_event"("actor_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "system_audit_event_target_tenant_id_occurred_at_idx" ON "system_audit_event"("target_tenant_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "system_audit_event_correlation_id_idx" ON "system_audit_event"("correlation_id");

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

