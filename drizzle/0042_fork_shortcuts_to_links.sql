-- Fork only (lucasromanomr/homeio): the 1.12.1 betas kept desktop shortcuts in
-- "desktop_shortcuts" (0015_desktop_shortcuts). 2.0 has desktop links for the
-- same thing, so copy each shortcut into "desktop_links" once, then move the
-- old table out of the way so a rerun has nothing left to copy: db:init replays
-- every migration on every update, and a link removed in 2.0 must stay removed.
--
-- A shortcut to a URL keeps it. A shortcut to a port on this server opened
-- whatever host the browser was on; a link needs a full address, so it becomes
-- http://<this server's name>.local:<port>, the mDNS name install.sh sets up.
-- scripts/db-migrate.ts passes that name as homeio.lan_host; without it,
-- homeio.local. Ids and creation times are kept, so the tiles keep their order.
DO $$
DECLARE
	lan_host text := coalesce(nullif(current_setting('homeio.lan_host', true), ''), 'homeio.local');
BEGIN
	IF to_regclass('public.desktop_shortcuts') IS NULL OR to_regclass('public.desktop_links') IS NULL THEN
		RETURN;
	END IF;

	INSERT INTO "desktop_links" ("id", "name", "url", "icon_url", "created_at")
	SELECT s."id", s."name", s."address", s."icon", s."created_at"
	FROM (
		SELECT
			"id",
			left(btrim("name"), 80) AS "name",
			CASE
				WHEN btrim(coalesce("url", '')) ~* '^https?://' THEN btrim("url")
				ELSE 'http://' || lan_host || ':' || "port"
			END AS "address",
			CASE WHEN btrim(coalesce("icon_url", '')) ~* '^https?://' THEN btrim("icon_url") END AS "icon",
			"created_at"
		FROM "desktop_shortcuts"
		WHERE btrim("name") <> ''
			AND (btrim(coalesce("url", '')) ~* '^https?://' OR "port" BETWEEN 1 AND 65535)
	) s
	-- Already there: copied by an earlier run, or added again by hand in 2.0.
	WHERE NOT EXISTS (
		SELECT 1 FROM "desktop_links" l
		WHERE l."id" = s."id" OR (l."url" = s."address" AND l."name" = s."name")
	);

	-- Kept, renamed, in case anything needs to be looked up again. A copy left
	-- by an earlier move (the betas recreate the table on a downgrade) takes the
	-- new rows instead.
	IF to_regclass('public.desktop_shortcuts_fork_backup') IS NULL THEN
		ALTER TABLE "desktop_shortcuts" RENAME TO "desktop_shortcuts_fork_backup";
		IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'desktop_shortcuts_pkey') THEN
			ALTER TABLE "desktop_shortcuts_fork_backup" RENAME CONSTRAINT "desktop_shortcuts_pkey" TO "desktop_shortcuts_fork_backup_pkey";
		END IF;
	ELSE
		INSERT INTO "desktop_shortcuts_fork_backup" ("id", "name", "url", "port", "icon_url", "created_at", "updated_at")
		SELECT "id", "name", "url", "port", "icon_url", "created_at", "updated_at" FROM "desktop_shortcuts"
		ON CONFLICT ("id") DO NOTHING;
		DROP TABLE "desktop_shortcuts";
	END IF;
END $$;
