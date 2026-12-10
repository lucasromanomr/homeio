"use client";

import { useT } from "@/lib/i18n";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useState, type ComponentProps, type ReactNode } from "react";

export const PILL = "flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-bold disabled:opacity-60";

export function AlbumNameDialog({ title, initial, action, onSave, onOpenChange, description, placeholder }: { title: string; initial: string; action: string; onSave: (name: string) => Promise<unknown>; onOpenChange: (open: boolean) => void; description?: string; placeholder?: string }) {
  const t = useT();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave(name.trim());
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description ?? t("Photos stay where they are: an album only gathers them.")}</DialogDescription>
        </DialogHeader>
        <input autoFocus aria-label={t("Name")} value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && name.trim() && void save()} placeholder={placeholder ?? t("Iceland 2026")} className="h-12 rounded-[14px] border border-line bg-surface px-4 text-[15px] font-semibold outline-none focus:border-accent-fill" />
        {error ? <p role="alert" className="m-0 text-[13px] font-semibold text-danger-ink">{error}</p> : null}
        <DialogFooter>
          <button type="button" className={cn(PILL, "bg-bg")} onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </button>
          <button type="button" className={cn(PILL, "bg-accent-fill text-white")} disabled={busy || !name.trim()} onClick={() => void save()}>
            {action}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmButton({
  title,
  description,
  action,
  danger,
  onConfirm,
  children,
  ...button
}: {
  title: string;
  description: string;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
  children: ReactNode;
} & Omit<ComponentProps<"button">, "onClick" | "title">) {
  const t = useT();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button type="button" {...button}>
          {children}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction className={danger ? "bg-danger-fill text-white hover:brightness-110" : undefined} onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Board CPho_people: who is in the photos, found on this server. Off until turned on: it runs a model. */
