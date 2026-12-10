-- Updates › channel: true once someone picked a channel in Settings. Until
-- then a beta build keeps following Beta; afterwards the choice wins, so a
-- beta install can leave Beta and wait for the next stable release.
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "update_channel_chosen" boolean DEFAULT false NOT NULL;
