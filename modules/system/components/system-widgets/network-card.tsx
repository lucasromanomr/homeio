import { ArrowDown, ArrowUp, Network } from "@/components/icons/platform-icons";
import type { NetworkWidgetData } from "@/modules/system/components/system-widgets/types";
import { WidgetCard } from "@/modules/system/components/system-widgets/widget-card";
import { useT } from "@/lib/i18n";

type NetworkCardProps = {
  network: NetworkWidgetData;
};

export function NetworkCard({ network }: NetworkCardProps) {
  const t = useT();
  return (
    <WidgetCard title={t("Network")} icon={Network}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex size-4 items-center justify-center rounded-md bg-status-green/15">
              <ArrowDown className="size-2.5 text-status-green" />
            </div>
            <span className="text-xs text-muted-foreground">{t("Download")}</span>
          </div>
          <span className="text-sm font-mono font-semibold text-status-green">
            {network.downloadText}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex size-4 items-center justify-center rounded-md bg-primary/12">
              <ArrowUp className="size-2.5 text-primary" />
            </div>
            <span className="text-xs text-muted-foreground">{t("Upload")}</span>
          </div>
          <span className="text-sm font-mono font-semibold text-primary">
            {network.uploadText}
          </span>
        </div>

        <div className="h-px bg-white/[0.07]" />

        <DetailRow label={t("SSID")} value={network.ssid ?? t("offline")} />
        <DetailRow label={t("Interface")} value={network.interfaceName} />
        {!network.isDemoMode && (
          <DetailRow label={t("Local IP")} value={network.ipAddress} />
        )}
        <DetailRow label={t("Hostname")} value={network.hostname} />
      </div>
    </WidgetCard>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-muted-foreground/70">{t(label)}</span>
      <span className="text-xs font-mono text-foreground/80">{value}</span>
    </div>
  );
}
