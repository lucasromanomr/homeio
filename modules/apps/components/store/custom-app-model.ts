import yaml from "js-yaml";
import { t as translateNow, msg } from "@/lib/i18n";
import { convertDockerRunToCompose } from "@/lib/shared/docker-run";
import {
  safeComposeToClassicState,
  toAppId,
  type ClassicConfigState,
} from "@/modules/apps/components/configurator/configurator-mapper";

export type CustomAppMode = "compose" | "run" | "form";

/** What the page knows about a compose document as it is typed. */
export type ComposeReading =
  | { ok: true; serviceCount: number; serviceName: string; state: ClassicConfigState }
  | { ok: false; error: string };

export const STARTER_COMPOSE = `services:
  my-app:
    image: nginx:latest
    ports:
      - "8080:80"
    restart: unless-stopped
`;

export const STARTER_RUN = "docker run -d --name my-app -p 8080:80 nginx:latest";

export function readCompose(draft: string): ComposeReading {
  if (!draft.trim()) return { ok: false, error: translateNow("Paste a docker-compose.yml") };
  let services: Record<string, unknown> = {};
  try {
    const parsed = yaml.load(draft) as { services?: Record<string, unknown> } | null;
    services = parsed && typeof parsed === "object" && parsed.services && typeof parsed.services === "object" ? parsed.services : {};
  } catch (error) {
    const reason = error instanceof yaml.YAMLException ? error.reason : null;
    return { ok: false, error: reason ? translateNow("Not valid YAML: {reason}", { reason }) : translateNow("Not valid YAML") };
  }
  const names = Object.keys(services);
  if (names.length === 0) return { ok: false, error: translateNow("No services in this file") };

  const result = safeComposeToClassicState({
    composeDraft: draft,
    seed: { title: "", iconUrl: "" },
  });
  if (!result.state) return { ok: false, error: result.error ?? translateNow("Not a compose file Homeio can read") };
  if (!result.state.dockerImage) return { ok: false, error: translateNow("The service has no image") };
  return { ok: true, serviceCount: names.length, serviceName: names[0]!, state: result.state };
}

export type RunReading =
  | { ok: true; compose: string; reading: Extract<ComposeReading, { ok: true }>; containerName: string | null }
  | { ok: false; error: string };

export function readDockerRun(command: string): RunReading {
  if (!command.trim()) return { ok: false, error: translateNow("Paste a docker run command") };
  let compose: string;
  try {
    compose = convertDockerRunToCompose(command, "app");
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message.replace(/^Invalid docker run command: /, "") : translateNow("Can’t read this command") };
  }
  const reading = readCompose(compose);
  if (!reading.ok) return reading;
  const named = /--name[ =](\S+)/.exec(command);
  return { ok: true, compose, reading, containerName: named ? named[1]!.replace(/^['"]|['"]$/g, "") : null };
}

/** "sissbruecker/linkding:latest" → { name: "sissbruecker/linkding", tag: "latest" }. */
export function splitImage(image: string) {
  const lastSlash = image.lastIndexOf("/");
  const lastColon = image.lastIndexOf(":");
  if (lastColon > lastSlash) return { name: image.slice(0, lastColon), tag: image.slice(lastColon + 1) };
  return { name: image, tag: "latest" };
}

export function joinImage(name: string, tag: string) {
  const trimmedTag = tag.trim();
  return trimmedTag && trimmedTag !== "latest" ? `${name.trim()}:${trimmedTag}` : `${name.trim()}:latest`;
}

/** A readable app name from the service or the image: "corentinth/it-tools" → "it-tools". */
export function suggestName(serviceName: string | null, image: string) {
  if (serviceName && serviceName !== "app") return serviceName;
  const { name } = splitImage(image);
  return name.split("/").pop() || "my-app";
}

export const RESTART_LABELS: Record<string, string> = {
  "unless-stopped": msg("Unless stopped"),
  always: msg("Always"),
  "on-failure": msg("If it crashes"),
  no: msg("Never"),
};

export function restartLabel(policy: string) {
  const label = RESTART_LABELS[policy];
  return label ? translateNow(label) : policy;
}

/** Variables with no value yet, or still pointing at a ${VARIABLE} nobody set. */
export function variablesNeedingValue(state: ClassicConfigState) {
  return state.envVars
    .filter((row) => row.key.trim() && (!row.value.trim() || /\$\{[^}]+\}/.test(row.value)))
    .map((row) => row.key.trim());
}

export type FoundRow = { k: string; v: string; warn?: string };

/** The "What Homeio found" list beside the compose editor. */
export function foundRows(state: ClassicConfigState, host: string): FoundRow[] {
  const port = state.ports[0];
  const folder = state.volumes[0];
  const missing = variablesNeedingValue(state);
  const rows: FoundRow[] = [{ k: translateNow("Image"), v: state.dockerImage }];
  rows.push({
    k: translateNow("Web page"),
    v: port
      ? translateNow("Port {container} → {address}", { container: port.container || port.host, address: `${host}:${port.host || port.container}` })
      : translateNow("None published"),
  });
  rows.push({
    k: translateNow("Data"),
    v: folder
      ? `${folder.host || translateNow("a volume")} → ${folder.container}${state.volumes.length > 1 ? ` (+${state.volumes.length - 1})` : ""}`
      : translateNow("None, nothing is kept"),
  });
  rows.push({
    k: translateNow("Variables"),
    v:
      state.envVars.length === 0
        ? translateNow("None")
        : missing.length > 0
          ? `${state.envVars.length} · ${missing.length === 1 ? translateNow("1 needs a value") : translateNow("{count} need a value", { count: missing.length })}`
          : String(state.envVars.length),
    warn: missing.length > 0 ? missing.join(", ") : undefined,
  });
  rows.push({ k: translateNow("Restart"), v: state.restartPolicy });
  return rows;
}

/** Colour of one line in the compose view, as on the canvas: keys blue, strings amber. */
export function composeLineTone(line: string): "key" | "string" | "plain" {
  if (/^\s*-?\s*["']/.test(line) || line.includes("${")) return "string";
  if (/^\s*[A-Za-z0-9_.-]+:/.test(line)) return "key";
  return "plain";
}

export function appIdFor(name: string) {
  return toAppId(name) || "custom-app";
}
