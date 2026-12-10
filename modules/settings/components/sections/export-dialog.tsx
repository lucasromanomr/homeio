"use client";

import { useT, t as translateNow, msg } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FIELD, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/modules/settings/components/settings-parts";
import { useState } from "react";

type Part = "settings" | "apps" | "users" | "integrations";
const PARTS: { key: Part; title: string; sub: string; on: boolean }[] = [
  { key: "settings", title: msg("Settings and look"), sub: msg("Name, time zone, wallpaper, notifications, tasks"), on: true },
  { key: "apps", title: msg("Apps and their settings"), sub: msg("Compose files and variables, not their data"), on: true },
  { key: "users", title: msg("Account and access"), sub: msg("People, their passwords and two-factor"), on: true },
  { key: "integrations", title: msg("Integrations and their keys"), sub: msg("Cloudflare, Tailscale, Google Drive, email, webhooks"), on: false },
];

function Checks({ value, onChange }: { value: Part[]; onChange: (parts: Part[]) => void }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[18px] border border-line">
      {PARTS.map((part) => (
        <label key={part.key} className="flex min-h-[52px] items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
          <input
            type="checkbox"
            className="size-5 accent-[#1A66E0]"
            checked={value.includes(part.key)}
            onChange={() => onChange(value.includes(part.key) ? value.filter((p) => p !== part.key) : [...value, part.key])}
          />
          <span className="flex flex-col">
            <span className="text-[15px] font-extrabold">{part.title}</span>
            <span className="text-[13px] font-semibold text-fg-2">{part.sub}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Board CSet21_export. */
export function ExportDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [parts, setParts] = useState<Part[]>(PARTS.filter((p) => p.on).map((p) => p.key));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = `homeio-settings-${new Date().toISOString().slice(0, 10)}.homeio`;

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/system/settings-export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ parts, password }) });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? t("The export failed."));
      const url = URL.createObjectURL(await response.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[580px]">
        <DialogHeader>
          <DialogTitle>{t("Export settings")}</DialogTitle>
          <DialogDescription>{t("One file, to keep or to set up another server the same way.")}</DialogDescription>
        </DialogHeader>
        <Checks value={parts} onChange={setParts} />
        <Field label={t("Protect the file with a password")} hint={t("Asked when the file is imported. At least 8 characters.")}>
          <input className={FIELD} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </Field>
        <Notice tone="info">{t("Files and app data are not in it: that is what backups are for. Import it here under Advanced, on this server or a new one.")}</Notice>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter className="items-center">
          <span className="mr-auto font-mono text-[12.5px] text-fg-2">{name}</span>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={busy || password.length < 8 || parts.length === 0} onClick={() => void download()}>
            {busy ? t("Preparing…") : t("Download")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Summary = { settings: boolean; integrations: boolean; users: number; apps: number; tasks: number };

/** Not drawn: the other half of Export, as small as it can be. */
export function ImportDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Summary | null>(null);

  async function run() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("password", password);
      form.append("file", file);
      const response = await fetch("/api/v1/system/settings-import", { method: "POST", body: form });
      const json = (await response.json().catch(() => ({}))) as { data?: Summary; error?: string };
      if (!response.ok || !json.data) throw new Error(json.error ?? translateNow("The import failed."));
      setDone(json.data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  const added = done
    ? [
        done.settings && t("settings"),
        done.integrations && t("integrations"),
        done.users && (done.users === 1 ? t("1 user") : t("{count} users", { count: done.users })),
        done.apps && (done.apps === 1 ? t("1 app (stopped)") : t("{count} apps (stopped)", { count: done.apps })),
        done.tasks && (done.tasks === 1 ? t("1 task") : t("{count} tasks", { count: done.tasks })),
      ].filter(Boolean)
    : [];

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t("Import settings")}</DialogTitle>
          <DialogDescription>{t("From a .homeio file. Settings and integrations are replaced; users, apps and tasks already here stay as they are.")}</DialogDescription>
        </DialogHeader>
        {done ? (
          <Notice tone="info">{added.length ? t("Imported {items}. Start the apps from the launcher when you are ready.", { items: added.join(", ") }) : t("Nothing new: everything in the file was already here.")}</Notice>
        ) : (
          <>
            <Field label={t("File")}>
              <input type="file" accept=".homeio" className={FIELD} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </Field>
            <Field label={t("Password of the file")}>
              <input className={FIELD} type="password" autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
          </>
        )}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => onOpenChange(false)}>
            {done ? t("Done") : t("Cancel")}
          </button>
          {done ? null : (
            <button type="button" className={PRIMARY_BUTTON} disabled={busy || !file || !password} onClick={() => void run()}>
              {busy ? t("Importing…") : t("Import")}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
