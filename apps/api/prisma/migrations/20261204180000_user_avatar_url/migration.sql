-- Add optional user profile avatar URL (HTTPS URL or compressed image data URI).
ALTER TABLE "users" ADD COLUMN "avatar_url" TEXT;
