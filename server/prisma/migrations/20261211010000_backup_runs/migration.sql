-- CreateTable
CREATE TABLE "BackupRun" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "bytes" BIGINT,
    "sha256" TEXT,
    "rows" INTEGER,
    "tables" JSONB,
    "filesCopied" INTEGER,
    "filesTotal" INTEGER,
    "error" TEXT,
    "createdBy" UUID,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BackupRun_startedAt_idx" ON "BackupRun"("startedAt");

-- At most one backup may be RUNNING at a time (race-proof claim).
CREATE UNIQUE INDEX "one_running_backup" ON "BackupRun"("status") WHERE "status" = 'RUNNING';
