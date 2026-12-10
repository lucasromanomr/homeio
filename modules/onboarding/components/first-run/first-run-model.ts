import { t as translateNow, msg } from "@/lib/i18n";
import type { HomeioIconName } from "@/components/icons/icon-assets";
import { ONBOARDING_LAST_STEP, type OnboardingStepNumber } from "@/lib/shared/contracts/onboarding";

/**
 * The first-run wizard from the canvas ("CSetup"): a handwritten Welcome, a
 * welcome card, the account, then six steps on a horizontal track, then a
 * summary. The account is created through /api/auth/register; the six steps
 * after it are the ones the server remembers (step 1–6), so a reload resumes.
 */

export type FirstRunStep =
  | "intro"
  | "welcome"
  | "restore"
  | "restoring"
  | "account"
  | "time"
  | "remote"
  | "expose"
  | "twofactor"
  | "phone"
  | "apps"
  | "backup"
  | "done";

/** Every step but the intro sits on the track; "signin" only shows as the card after restoring. */
export type TrackStep = Exclude<FirstRunStep, "intro"> | "signin";

/** Restoring is a side road off the welcome card: welcome, restore, restoring, then sign in. */
const RESTORE_ROAD: Partial<Record<FirstRunStep, [TrackStep, TrackStep]>> = {
  restore: ["welcome", "restoring"],
  restoring: ["restore", "signin"],
};

/** The numbered steps, with the dots under the track. */
export const NUMBERED: TrackStep[] = ["account", "time", "remote", "twofactor", "phone", "apps", "backup"];

/** The steps after the account, in the server's step numbers 1 to 6. */
export const SAVED_STEPS: FirstRunStep[] = ["time", "remote", "twofactor", "phone", "apps", "backup"];

export const FLOW: TrackStep[] = ["welcome", ...NUMBERED, "done"];

/**
 * After an update from 1.x (boards CUpg_*): only what 1.x never had. The
 * account, clock, first apps and phone are left out; the apps step follows a
 * started trial; two-factor and backups only show when not already set.
 */
export function upgradeSteps(state: { remoteDomain?: string; twoFactorOn: boolean; backupScheduled: boolean }): TrackStep[] {
  const steps: TrackStep[] = ["remote"];
  if (state.remoteDomain) steps.push("expose");
  if (!state.twoFactorOn) steps.push("twofactor");
  if (!state.backupScheduled) steps.push("backup");
  return steps;
}

export function serverStepFor(step: FirstRunStep): OnboardingStepNumber | null {
  const index = SAVED_STEPS.indexOf(step);
  return index === -1 ? null : ((index + 1) as OnboardingStepNumber);
}

export function stepForServer(step: number): FirstRunStep {
  const index = Math.min(Math.max(step, 1), ONBOARDING_LAST_STEP) - 1;
  return SAVED_STEPS[index] ?? "time";
}

export function nextStep(step: FirstRunStep, numbered: TrackStep[] = NUMBERED): TrackStep | null {
  if (step === "intro") return "welcome";
  if (RESTORE_ROAD[step]) return RESTORE_ROAD[step][1];
  const flow: TrackStep[] = ["welcome", ...numbered, "done"];
  const index = flow.indexOf(step);
  return index === -1 || index === flow.length - 1 ? null : flow[index + 1];
}

export function previousStep(step: FirstRunStep, numbered: TrackStep[] = NUMBERED): TrackStep | null {
  if (step === "intro") return null;
  if (RESTORE_ROAD[step]) return RESTORE_ROAD[step][0];
  const flow: TrackStep[] = ["welcome", ...numbered, "done"];
  const index = flow.indexOf(step);
  return index <= 0 ? null : flow[index - 1];
}

type StepCopy = { kicker: string; title: string; lead: string; next: string; eta: string };

export function copyFor(step: FirstRunStep, version: string, numbered: TrackStep[] = NUMBERED, upgrade = false): StepCopy {
  const n = step === "intro" ? -1 : numbered.indexOf(step);
  const kicker = n >= 0 ? translateNow("Step {step} of {total}", { step: n + 1, total: numbered.length }) : "";
  if (upgrade && step === "welcome")
    return {
      kicker: translateNow("Homeio {version}", { version }),
      title: translateNow("Welcome to Homeio 2.0"),
      lead: translateNow("Your apps, files and settings came across. A few things are new and worth a minute."),
      next: translateNow("Set them up"),
      eta: translateNow("About 2 minutes"),
    };
  if (upgrade && step === "done") return { kicker: translateNow("All set"), title: translateNow("Homeio 2.0 is ready"), lead: "", next: translateNow("Open my desktop"), eta: translateNow("Done") };
  switch (step) {
    case "welcome":
      return {
        kicker: translateNow("Homeio {version}", { version }),
        title: translateNow("Welcome to Homeio"),
        lead: translateNow("Your apps, files and photos, on a server you own. Setup takes about three minutes."),
        next: translateNow("Get started"),
        eta: translateNow("About 3 minutes"),
      };
    case "restore":
      return {
        kicker: translateNow("Restore"),
        title: translateNow("Restore from a backup"),
        lead: translateNow("Bring back your account, settings, apps and files from a Homeio backup. What is on the data disk now is replaced by the backup."),
        next: translateNow("Restore this backup"),
        eta: translateNow("About 5 minutes"),
      };
    case "restoring":
      return {
        kicker: translateNow("Restoring"),
        title: translateNow("Bringing Homeio back"),
        lead: translateNow("When it is done, you sign in with the password you had then."),
        next: "",
        eta: translateNow("A few minutes"),
      };
    case "account":
      return {
        kicker,
        title: translateNow("Create your account"),
        lead: translateNow("It is the only account on this server. From now on you unlock Homeio with your password."),
        next: translateNow("Create account"),
        eta: translateNow("About 3 minutes"),
      };
    case "time":
      return {
        kicker,
        title: translateNow("Time and storage"),
        lead: translateNow("Homeio set the clock from your browser. Choose where app data lives."),
        next: translateNow("Continue"),
        eta: translateNow("About 3 minutes"),
      };
    case "remote":
      return {
        kicker,
        title: translateNow("Reach Homeio from anywhere"),
        lead: translateNow("Your own address on the internet, with a certificate, set up in a minute."),
        next: translateNow("Start free trial"),
        eta: translateNow("About 2 minutes"),
      };
    case "expose":
      return {
        kicker,
        title: translateNow("Open your apps from outside"),
        lead: translateNow("Each app you turn on gets its own address under your homeio.me name. Nothing opens until you say so."),
        next: translateNow("Continue"),
        eta: translateNow("About 1 minute"),
      };
    case "twofactor":
      return {
        kicker,
        title: translateNow("Protect your account"),
        lead: translateNow("A code from your phone, on top of your password, when you sign in from a new browser."),
        next: translateNow("Turn on"),
        eta: translateNow("About 2 minutes"),
      };
    case "phone":
      return {
        kicker,
        title: translateNow("Add your phone"),
        lead: translateNow("Scan this with the Homeio app. Your phone signs in without a password."),
        next: translateNow("I have scanned it"),
        eta: translateNow("About 1 minute"),
      };
    case "apps":
      return {
        kicker,
        title: translateNow("Pick your first apps"),
        lead: translateNow("They install in the background while you finish. Add more from the App Store any time."),
        next: translateNow("Continue"),
        eta: translateNow("Almost done"),
      };
    case "backup":
      return {
        kicker,
        title: translateNow("Back up Homeio"),
        lead: translateNow("Settings, your account, apps and their data. Your files, such as photos and videos, aren’t included: keep a copy on another disk."),
        next: translateNow("Finish"),
        eta: translateNow("Last step"),
      };
    case "done":
      return { kicker: translateNow("All set"), title: translateNow("Homeio is ready"), lead: "", next: translateNow("Open my desktop"), eta: translateNow("Done") };
    case "intro":
      return { kicker: "", title: "", lead: "", next: "", eta: "" };
  }
}

/** What a neighbouring card shows: its icon, title, and what was chosen or what comes. */
export const PEEKS: Record<TrackStep, { icon: HomeioIconName; title: string; upcoming: string }> = {
  welcome: { icon: "homeio-box", title: msg("Welcome to Homeio"), upcoming: msg("Setup takes about three minutes") },
  restore: { icon: "backup", title: msg("Restore from a backup"), upcoming: msg("Pick a backup") },
  restoring: { icon: "update", title: msg("Restoring"), upcoming: msg("Takes a few minutes") },
  signin: { icon: "secret-key", title: msg("Sign in"), upcoming: msg("With the password from your backup") },
  account: { icon: "users", title: msg("Your account"), upcoming: msg("One account, unlocked with your password") },
  time: { icon: "clock", title: msg("Time and storage"), upcoming: msg("Clock and where app data lives") },
  remote: { icon: "language", title: msg("Remote access"), upcoming: msg("Your own address, free for 30 days") },
  expose: { icon: "app-store", title: msg("Apps from outside"), upcoming: msg("Pick which apps answer from outside") },
  twofactor: { icon: "secret-key", title: msg("Two-factor sign-in"), upcoming: msg("A code from your phone when you sign in") },
  phone: { icon: "phone", title: msg("Your phone"), upcoming: msg("Scan a code with the Homeio app") },
  apps: { icon: "app-store", title: msg("First apps"), upcoming: msg("Pick a few to install now") },
  backup: { icon: "backup", title: msg("Backups"), upcoming: msg("Keep a copy of your settings") },
  done: { icon: "homeio-box", title: msg("Homeio is ready"), upcoming: msg("A summary, then your desktop") },
};

/** The welcome and summary cards say 2.0 after an update. */
export function peekFor(step: TrackStep, upgrade: boolean) {
  if (upgrade && step === "welcome") return { ...PEEKS.welcome, title: translateNow("Welcome to Homeio 2.0") };
  if (upgrade && step === "done") return { ...PEEKS.done, title: translateNow("Homeio 2.0 is ready") };
  return PEEKS[step];
}

/** What each finished step settled, for the card it leaves behind and the summary. */
export type FirstRunAnswers = {
  username?: string;
  timezone?: string;
  storage?: string;
  remote?: string;
  /** <name>.homeio.me when remote access was set up here; the apps step offers to open apps under it. */
  remoteDomain?: string;
  twoFactor?: boolean;
  phone?: boolean;
  apps?: string[];
  /** Apps opened from outside at the step after remote access, after an update. */
  exposed?: string[];
  backup?: string;
};

/** "A and B", in the interface language; names are kept as they are. */
export function joinNames(names: string[]) {
  return names.join(translateNow(" and "));
}

export function summaryFor(step: FirstRunStep | TrackStep, answers: FirstRunAnswers): string {
  switch (step) {
    case "welcome":
      return translateNow("Setup takes about three minutes");
    case "account":
      return answers.username ? translateNow("{name} · password set", { name: answers.username }) : translateNow("Password set");
    case "time":
      return [answers.timezone, answers.storage].filter(Boolean).join(" · ") || translateNow("Skipped");
    case "remote":
      return translateNow(answers.remote ?? msg("Home only"));
    case "expose":
      return answers.exposed?.length ? joinNames(answers.exposed) : translateNow("None for now");
    case "twofactor":
      return answers.twoFactor ? translateNow("On · backup codes saved") : translateNow("Skipped");
    case "phone":
      return answers.phone ? translateNow("Pairing code shown") : translateNow("Skipped");
    case "apps":
      return answers.apps?.length ? translateNow("{names} installing", { names: joinNames(answers.apps) }) : translateNow("None for now");
    case "backup":
      return translateNow(answers.backup ?? msg("By hand"));
    default:
      return "";
  }
}

export type PasswordCheck = { text: string; ok: boolean; optional?: boolean };

export const MIN_PASSWORD = 12;

export function passwordChecks(password: string, again: string): PasswordCheck[] {
  return [
    { text: translateNow("{MIN_PASSWORD} characters or more", { MIN_PASSWORD }), ok: password.length >= MIN_PASSWORD },
    { text: translateNow("Both passwords match"), ok: password.length > 0 && password === again },
    { text: translateNow("A number or symbol (optional)"), ok: /[^A-Za-z]/.test(password), optional: true },
  ];
}

/** The server's rule for a username: 3 to 32 lowercase letters, digits, - or _. */
export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function isValidUsername(value: string) {
  return /^[a-z0-9_-]{3,32}$/.test(normalizeUsername(value));
}

/** One picked app on the "Installing your apps" view (board CSetup_installing). */
export type StarterInstall = {
  state: "waiting" | "running" | "done" | "failed";
  status: string;
  percent: number;
};

/**
 * What a store operation means on that view. The server runs a few at a time
 * and keeps the rest "queued", which reads as waiting its turn.
 */
export function starterInstall(operation: { status: string; currentStep: string; progressPercent: number } | null): StarterInstall {
  if (!operation || operation.status === "queued") return { state: "waiting", status: translateNow("Waiting its turn"), percent: 0 };
  if (operation.status === "success") return { state: "done", status: translateNow("Installed · on the taskbar"), percent: 100 };
  if (operation.status === "error") return { state: "failed", status: translateNow("Couldn’t install · retry from the App Store"), percent: 100 };
  const percent = Math.max(2, Math.min(99, Math.round(operation.progressPercent)));
  if (operation.currentStep === "pull-images") {
    // Pulling runs from 15% to 80% of the whole operation (see installSteps).
    const pulled = Math.min(100, Math.max(0, Math.round(((operation.progressPercent - 15) / 65) * 100)));
    return { state: "running", status: translateNow("Downloading · {percent}%", { percent: pulled }), percent };
  }
  if (operation.currentStep === "compose-up" || operation.currentStep === "health-check") return { state: "running", status: translateNow("Starting up"), percent };
  return { state: "running", status: translateNow("Preparing"), percent };
}

/** The homeio.me views inside step 3 (boards CSetup_remote*). */
export type RemoteView = "pick" | "email" | "code" | "name" | "connecting" | "on" | "error";

export function remoteCopy(
  view: RemoteView,
  ctx: { email: string; domain: string },
  numbered: TrackStep[] = NUMBERED,
): { kicker: string; title: string; lead: string } | null {
  const kicker = translateNow("Step {step} of {total} · homeio.me", { step: numbered.indexOf("remote") + 1, total: numbered.length });
  switch (view) {
    case "pick":
      return null;
    case "email":
      return { kicker, title: translateNow("Create your homeio.me account"), lead: translateNow("It holds your address and your trial. You sign in with a code sent by email, no password.") };
    case "code":
      return { kicker, title: translateNow("Check your email"), lead: translateNow("Type the 6-digit code we sent to {email}.", { email: ctx.email }) };
    case "name":
      return { kicker, title: translateNow("Choose your address"), lead: translateNow("Homeio opens at this name from anywhere. Apps you open from outside get their own address under it.") };
    case "connecting":
      return { kicker, title: translateNow("Connecting {domain}", { domain: ctx.domain }), lead: translateNow("Homeio checks from outside that your address answers before going on.") };
    case "on":
      return { kicker, title: translateNow("{domain} is ready", { domain: ctx.domain }), lead: translateNow("Homeio now opens from anywhere at this address, always behind your sign-in.") };
    case "error":
      return { kicker, title: translateNow("{domain} does not answer yet", { domain: ctx.domain }), lead: translateNow("Your account and name are saved. The last check failed.") };
  }
}

/** The address an app gets under <name>.homeio.me, as the server builds it (toSubdomain). */
export function remoteAppHost(appId: string, domain: string) {
  const label = appId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").replace(/-$/, "").slice(0, 63);
  return `${label}.${domain}`;
}

export const INSTALLING_COPY = {
  title: msg("Installing your apps"),
  lead: msg("They keep going in the background, so you can finish setup now. Each app shows up in the launcher when it is ready."),
};
