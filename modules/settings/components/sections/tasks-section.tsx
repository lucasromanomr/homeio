"use client";

import { useT, t as translateNow, msg } from "@/lib/i18n";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ScheduledTaskRecord, ScheduledTaskType } from "@/lib/shared/contracts/scheduled-tasks";
import { useScheduledTasks } from "@/modules/settings/hooks/useScheduledTasks";
import { NewTaskDialog } from "@/modules/settings/components/sections/new-task-dialog";
import {
  Card,
  CardGrid,
  Chip,
  Hero,
  LogBlock,
  Notice,
  PRIMARY_BUTTON,
  Row,
  RowSwitch,
  SECONDARY_BUTTON,
  errorText,
  type HeroChip,
  type Tone,
} from "@/modules/settings/components/settings-parts";
import { formatWhen } from "@/modules/settings/components/settings-model";
import { cn } from "@/lib/utils";
import { useState } from "react";

const TYPES: Record<ScheduledTaskType, { label: string; icon: HomeioIconName }> = {
  shell: { label: "command", icon: "terminal-tool" },
  script: { label: msg("bash script"), icon: "category-developer" },
  "restart-app": { label: msg("app action"), icon: "auto-heal" },
  backup: { label: msg("backup"), icon: "backup" },
  "pull-images": { label: msg("pull images"), icon: "apps" },
};

/** "Every night at 03:00" for the presets, the cron line otherwise. */
export function describeCron(cron: string) {
  const known: Record<string, string> = {
    "0 * * * *": msg("Every hour"),
    "0 3 * * *": msg("Every night at 03:00"),
    "0 3 * * 0": msg("Every Sunday at 03:00"),
    "0 3 1 * *": msg("1st of the month at 03:00"),
  };
  return known[cron] ? translateNow(known[cron]) : cron;
}

function taskState(task: ScheduledTaskRecord): { chip: string; tone: Tone } {
  if (!task.enabled) return { chip: translateNow("Off"), tone: "off" };
  if (task.lastRunStatus === "error") return { chip: translateNow("Failed"), tone: "bad" };
  if (task.lastRunStatus === "success") return { chip: translateNow("Last run OK"), tone: "ok" };
  const next = formatWhen(task.nextRunAt);
  return { chip: next ? translateNow("Next {next}", { next }) : translateNow("Waiting"), tone: "info" };
}

function TaskDialog({ task, onOpenChange }: { task: ScheduledTaskRecord; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const { updateTask, deleteTask, runNow } = useScheduledTasks();
  const [busy, setBusy] = useState<"run" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(kind: "run" | "delete") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "run") await runNow(task.id);
      else {
        await deleteTask(task.id);
        onOpenChange(false);
      }
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader className="pr-10">
          <DialogTitle>{task.label}</DialogTitle>
          <DialogDescription>
            {describeCron(task.cronExpression)} · {t(TYPES[task.taskType].label)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col">
          <Row icon={TYPES[task.taskType].icon} label={t("Runs on schedule")} hint={task.nextRunAt ? t("Next {when}", { when: formatWhen(task.nextRunAt) }) : t("Not scheduled")}>
            <RowSwitch label={t("Runs on schedule")} checked={task.enabled} onChange={(enabled) => void updateTask(task.id, { enabled }).catch((reason: unknown) => setError(errorText(reason)))} />
          </Row>
          <Row icon="clock" label={t("Last run")} hint={task.lastRunAt ? formatWhen(task.lastRunAt) : t("Never ran")}>
            {task.lastRunStatus ? <Chip tone={task.lastRunStatus === "error" ? "bad" : "ok"}>{task.lastRunStatus === "error" ? t("Failed") : t("OK")}</Chip> : null}
          </Row>
        </div>
        {task.lastRunOutput ? <LogBlock className="max-h-56 overflow-y-auto">{task.lastRunOutput}</LogBlock> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <DialogFooter className="sm:justify-between">
          <button type="button" className={cn(SECONDARY_BUTTON, "text-danger-ink")} disabled={busy !== null} onClick={() => void act("delete")}>
            {busy === "delete" ? t("Deleting…") : t("Delete")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} disabled={busy !== null} onClick={() => void act("run")}>
            {busy === "run" ? t("Running…") : t("Run now")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TasksSection({ creating, onCreatingChange }: { creating: boolean; onCreatingChange: (open: boolean) => void }) {
  const t = useT();
  const { tasks, isLoading } = useScheduledTasks();
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = tasks.find((task) => task.id === openId) ?? null;

  const ok = tasks.filter((task) => task.lastRunStatus === "success").length;
  const failed = tasks.filter((task) => task.lastRunStatus === "error").length;
  const next = tasks
    .filter((task) => task.enabled && task.nextRunAt)
    .sort((a, b) => Date.parse(a.nextRunAt!) - Date.parse(b.nextRunAt!))[0];
  const lastWithOutput = [...tasks]
    .filter((task) => task.lastRunOutput && task.lastRunAt)
    .sort((a, b) => Date.parse(b.lastRunAt!) - Date.parse(a.lastRunAt!))[0];

  const chips: HeroChip[] = [
    ...(ok ? [{ text: t("{ok} ran fine", { ok }), tone: "ok" as const }] : []),
    ...(failed ? [{ text: t("{failed} failed", { failed }), tone: "bad" as const }] : []),
  ];

  return (
    <>
      <Hero
        label={t("Scheduled tasks")}
        icon="scheduled-tasks"
        title={tasks.length === 0 ? t("No tasks") : tasks.length === 1 ? t("1 task") : t("{length} tasks", { length: tasks.length })}
        sub={next ? t("Next: {label}, {when}", { label: next.label, when: formatWhen(next.nextRunAt) }) : isLoading ? t("Reading the tasks…") : t("Nothing scheduled yet")}
        chips={chips}
      />
      <CardGrid>
        <Card title={t("Tasks")} wide>
          {tasks.length === 0 ? (
            <Row icon="scheduled-tasks" label={t("No tasks yet")} hint={t("Clean images, restart an app or run a script on a schedule.")} />
          ) : (
            tasks.map((task) => {
              const state = taskState(task);
              return (
                <button key={task.id} type="button" onClick={() => setOpenId(task.id)} className="-mx-2 rounded-xl px-2 text-left hover:bg-hover">
                  <Row icon={TYPES[task.taskType].icon} label={task.label} hint={`${describeCron(task.cronExpression)} · ${t(TYPES[task.taskType].label)}`}>
                    <Chip tone={state.tone}>{state.chip}</Chip>
                  </Row>
                </button>
              );
            })
          )}
        </Card>
        {lastWithOutput ? (
          <Card title={t("Last output · {label}", { label: lastWithOutput.label })} wide>
            <LogBlock className="max-h-64 overflow-y-auto">{lastWithOutput.lastRunOutput}</LogBlock>
          </Card>
        ) : null}
      </CardGrid>
      <NewTaskDialog open={creating} onOpenChange={onCreatingChange} />
      {shown ? <TaskDialog key={shown.id} task={shown} onOpenChange={(open) => !open && setOpenId(null)} /> : null}
    </>
  );
}
