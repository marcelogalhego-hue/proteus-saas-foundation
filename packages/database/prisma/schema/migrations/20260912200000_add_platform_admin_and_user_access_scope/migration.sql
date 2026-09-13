-- User Access Lifecycle v1 (User Access Scope + Platform Admin). Purely
-- additive: one enum, two GLOBAL tables, their indexes, and two foreign keys
-- to the pre-existing `user` table (ON DELETE CASCADE) — no ALTER on `user`
-- or any other pre-existing table (`User.userAccessProfile` /
-- `User.platformAdmin` are Prisma-only virtual back-relations).
--
-- Absence of a `user_access_profile` row means SINGLE_TENANT (the
-- conservative default) — no backfill needed for pre-existing Users.

-- CreateEnum
CREATE TYPE "user_access_scope" AS ENUM ('SINGLE_TENANT', 'MULTI_TENANT');

-- CreateTable
CREATE TABLE "user_access_profile" (
    "user_id" TEXT NOT NULL,
    "access_scope" "user_access_scope" NOT NULL DEFAULT 'SINGLE_TENANT',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_access_profile_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "platform_admin" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by" TEXT,

    CONSTRAINT "platform_admin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_admin_user_id_key" ON "platform_admin"("user_id");

-- AddForeignKey
ALTER TABLE "user_access_profile" ADD CONSTRAINT "user_access_profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admin" ADD CONSTRAINT "platform_admin_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
