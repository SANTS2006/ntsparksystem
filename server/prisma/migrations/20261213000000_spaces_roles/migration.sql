ALTER TABLE "User" ADD COLUMN "customerActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Session" ADD COLUMN "activeSpace" TEXT;
UPDATE "User" SET "customerActive" = false WHERE "isPlatform" = true OR EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = "User"."id" AND m."role" <> 'PASSENGER');
