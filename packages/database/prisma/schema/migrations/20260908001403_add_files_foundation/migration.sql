-- CreateEnum
CREATE TYPE "stored_file_status" AS ENUM ('PENDING', 'READY');

-- CreateEnum
CREATE TYPE "stored_file_origin" AS ENUM ('UPLOAD', 'GENERATED');

-- CreateTable
CREATE TABLE "stored_file" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "storage_provider" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "display_name" TEXT,
    "media_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "checksum_sha256" TEXT NOT NULL,
    "status" "stored_file_status" NOT NULL DEFAULT 'PENDING',
    "origin" "stored_file_origin" NOT NULL DEFAULT 'UPLOAD',
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stored_file_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stored_file_tenant_id_created_at_idx" ON "stored_file"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "stored_file_tenant_id_status_idx" ON "stored_file"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stored_file_tenant_id_id_key" ON "stored_file"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stored_file_storage_provider_storage_key_key" ON "stored_file"("storage_provider", "storage_key");

-- AddForeignKey
ALTER TABLE "stored_file" ADD CONSTRAINT "stored_file_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

