import { msg } from "@/lib/i18n";

/**
 * Category names and descriptions come from the app store catalogs, so they are
 * not in the code. Listing the common ones here puts them in the translation
 * catalogs; the store shows them through t(), and unknown ones stay as they are.
 */
export const STORE_CATEGORY_MESSAGES = [
  msg("Media"), msg("Media Apps"),
  msg("Productivity"), msg("Productivity Apps"),
  msg("Home"), msg("Home Apps"),
  msg("Networking"), msg("Networking Apps"),
  msg("AI"), msg("AI Apps"),
  msg("Finance"), msg("Finance Apps"),
  msg("Social"), msg("Social Apps"),
  msg("Developer"), msg("Developer Apps"),
  msg("Utilities"), msg("Utilities Apps"),
  msg("Security"), msg("Security Apps"),
  msg("Backup"), msg("Backup Apps"),
  msg("Downloader"), msg("Downloader Apps"),
  msg("Analytics"), msg("Analytics Apps"),
  msg("Database"), msg("Database Apps"),
  msg("Games"), msg("Games Apps"),
  msg("Gallery"), msg("Gallery Apps"),
  msg("Chat"), msg("Chat Apps"),
  msg("Cloud"), msg("Cloud Apps"),
  msg("Notes"), msg("Notes Apps"),
  msg("Automation"), msg("Communication"), msg("Downloads"), msg("Containers"),
] as const;
