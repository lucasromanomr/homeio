-- Files › video thumbnails: off, only videos that were opened, or every video
-- (found by a slow background pass).
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "media_thumbnails" text DEFAULT 'opened' NOT NULL;
