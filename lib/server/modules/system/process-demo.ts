import "server-only";

import type { HostProcess, HostProcessList } from "@/lib/shared/contracts/system";

/** name, user, command, base CPU %, memory MiB, threads, container (one of the demo apps) */
type DemoProcess = [string, string, string, number, number, number, string | null];

const DEMO_PROCESSES: DemoProcess[] = [
  ["systemd", "root", "/sbin/init", 0.05, 12, 1, null],
  ["systemd-journal", "root", "/usr/lib/systemd/systemd-journald", 0.1, 48, 1, null],
  ["sshd", "root", "sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups", 0, 9, 1, null],
  ["dockerd", "root", "/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock", 0.9, 96, 18, null],
  ["containerd", "root", "/usr/bin/containerd", 0.4, 52, 14, null],
  ["postgres", "postgres", "/usr/lib/postgresql/16/bin/postgres -D /var/lib/postgresql/16/main", 0.6, 180, 1, null],
  ["node", "homeio", "node dist-server/server.js", 2.1, 236, 11, null],
  ["jellyfin", "jellyfin", "/jellyfin/jellyfin --datadir /config --cachedir /cache --ffmpeg /usr/lib/jellyfin-ffmpeg/ffmpeg", 6.5, 612, 32, "jellyfin"],
  ["ffmpeg", "jellyfin", "/usr/lib/jellyfin-ffmpeg/ffmpeg -analyzeduration 200M -i /media/movies/demo.mkv -c:v h264_v4l2m2m", 18, 344, 9, "jellyfin"],
  ["php-fpm", "www-data", "php-fpm: pool www", 1.4, 148, 1, "nextcloud"],
  ["apache2", "www-data", "apache2 -DFOREGROUND", 0.3, 64, 1, "nextcloud"],
  ["vaultwarden", "vaultwarden", "/vaultwarden", 0.1, 38, 6, "vaultwarden"],
  ["pihole-FTL", "pihole", "/usr/bin/pihole-FTL -f", 0.8, 72, 9, "pihole"],
  ["grafana", "grafana", "grafana server --homepath=/usr/share/grafana --config=/etc/grafana/grafana.ini", 0.7, 165, 14, "grafana"],
  ["portainer", "root", "/portainer", 0.2, 58, 10, "portainer"],
  ["immich-server", "root", "node /usr/src/app/dist/main", 1.1, 420, 12, "immich"],
  ["node", "node", "node server/server.js", 0.4, 96, 11, "uptime-kuma"],
  ["redis-server", "redis", "redis-server *:6379", 0.3, 22, 5, "immich"],
  ["smbd", "root", "/usr/sbin/smbd --foreground --no-process-group", 0, 31, 1, null],
  ["tailscaled", "root", "/usr/sbin/tailscaled --state=/var/lib/tailscale/tailscaled.state", 0.2, 44, 12, null],
  ["cron", "root", "/usr/sbin/cron -f", 0, 3, 1, null],
  ["chronyd", "_chrony", "/usr/sbin/chronyd -F 1", 0, 4, 1, null],
];

const KERNEL_THREADS = ["kthreadd", "ksoftirqd/0", "kworker/0:1-events", "kswapd0", "jbd2/sda1-8", "kworker/u8:2-flush"];

/** A stable made-up container id per name, so rows keep their key between readings. */
function demoContainerId(name: string) {
  let hex = "";
  for (let i = 0; hex.length < 64; i++) hex += ((name.charCodeAt(i % name.length) * 31 + i * 7) % 256).toString(16).padStart(2, "0");
  return hex.slice(0, 64);
}

/** A believable server for the public demo, so it never shows the demo host's own processes. */
export function createDemoProcessList(now = Date.now()): HostProcessList {
  const memoryTotalBytes = 16 * 1024 ** 3;
  const wave = (seed: number) => 0.65 + 0.35 * Math.sin(now / 4_000 + seed * 1.7);
  const bootedAt = now - 9 * 86_400_000;

  const processes: HostProcess[] = [
    ...KERNEL_THREADS.map(
      (name, i): HostProcess => ({
        pid: i === 0 ? 2 : 10 + i,
        ppid: i === 0 ? 0 : 2,
        name,
        command: "",
        user: "root",
        state: i === 2 ? "idle" : "sleeping",
        cpu: i === 2 ? Math.round(wave(i) * 20) / 100 : 0,
        memoryBytes: 0,
        startedAt: new Date(bootedAt).toISOString(),
        threads: 1,
        containerId: null,
        containerName: null,
        kernelThread: true,
      }),
    ),
    ...DEMO_PROCESSES.map(([name, user, command, cpu, memoryMiB, threads, container], i): HostProcess => ({
      pid: i === 0 ? 1 : 300 + i * 137,
      ppid: i === 0 ? 0 : 1,
      name,
      command,
      user,
      state: cpu > 5 ? "running" : "sleeping",
      cpu: Math.round(cpu * wave(i) * 100) / 100,
      memoryBytes: Math.round(memoryMiB * 1024 ** 2 * (0.97 + 0.03 * wave(i + 3))),
      startedAt: new Date(bootedAt + i * 41_000).toISOString(),
      threads,
      containerId: container ? demoContainerId(container) : null,
      containerName: container,
      kernelThread: false,
    })),
  ];

  return {
    total: processes.length,
    running: processes.filter((p) => p.state === "running").length,
    kernelThreads: KERNEL_THREADS.length,
    threads: processes.reduce((sum, p) => sum + (p.threads ?? 0), 0),
    cpu: Math.round(processes.reduce((sum, p) => sum + p.cpu, 0) * 100) / 100,
    memoryBytes: processes.reduce((sum, p) => sum + p.memoryBytes, 0),
    memoryTotalBytes,
    cpuCount: 4,
    processes,
    containerOnly: false,
  };
}
