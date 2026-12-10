"use client";

import { useT, msg } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { queryKeys } from "@/lib/shared/query-keys";
import { Card, CardGrid, Gallery, GalleryItem, Hero, type HeroChip } from "@/modules/settings/components/settings-parts";
import { fetchGoogleOAuthConfig, GoogleDriveConfig } from "@/modules/settings/components/sections/integration-forms";
import { AiAssistantsDialog, useMcpOverview } from "@/modules/settings/components/sections/ai-assistants-dialog";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { EmailDialog, useEmail } from "@/modules/settings/components/sections/email-dialog";
import { WebhooksDialog, useWebhooks } from "@/modules/settings/components/sections/webhooks-dialog";

export type Service = "drive";

const DIALOGS: Record<Service, { title: string; description: string; body: () => ReactNode }> = {
  drive: {
    title: msg("Google Drive"),
    description: msg("Browse and copy your Drive files from inside Files."),
    body: () => <GoogleDriveConfig />,
  },
};

export function IntegrationsSection() {
  const t = useT();
  const drive = useQuery({ queryKey: queryKeys.googleOAuthConfig, queryFn: fetchGoogleOAuthConfig });
  const [open, setOpen] = useState<Service | null>(null);
  const mcp = useMcpOverview();
  const [aiOpen, setAiOpen] = useState(false);
  const [webhooksOpen, setWebhooksOpen] = useState(false);
  const webhookCount = useWebhooks().data?.length ?? 0;
  const email = useEmail().data ?? null;
  const emailOn = Boolean(email?.host);
  const [emailOpen, setEmailOpen] = useState(false);
  const aiCount = mcp.data?.keys.length ?? 0;
  const aiOn = aiCount > 0 && mcp.data?.enabled !== false;

  const driveOn = Boolean(drive.data?.clientId && drive.data?.hasSecret);
  const connected = [aiOn && t("AI assistants"), driveOn && t("Google Drive"), webhookCount > 0 && t("Webhooks"), emailOn && t("Email")].filter(Boolean) as string[];

  return (
    <>
      <Hero
        label={t("Integrations")}
        icon="integrations"
        title={t("{count} connected", { count: connected.length })}
        sub={t("Services Homeio works with. Tailscale and Cloudflare Tunnel are in Network.")}
        chips={connected.map((name): HeroChip => ({ text: name, tone: "ok" }))}
      />
      <CardGrid>
        <Card title={t("Services")} wide>
          <Gallery cols={3}>
            <GalleryItem
              icon="category-ai"
              title={t("AI assistants")}
              sub={aiCount > 0 ? (aiCount === 1 ? t("1 assistant can read this server") : t("{count} assistants can read this server", { count: aiCount })) : t("Let Claude or another assistant read this server")}
              chip={aiOn ? t("Connected") : aiCount > 0 ? t("Turned off") : t("Not set up")}
              tone={aiOn ? "ok" : aiCount > 0 ? "warn" : "off"}
              action={{ label: aiCount > 0 ? t("Manage") : t("Connect"), onClick: () => setAiOpen(true) }}
            />
            <GalleryItem
              icon="google-drive"
              title={t("Google Drive")}
              sub={t("Browse Drive inside Files")}
              chip={driveOn ? t("Connected") : t("Not set up")}
              tone={driveOn ? "ok" : "off"}
              action={{ label: driveOn ? t("Manage") : t("Connect"), onClick: () => setOpen("drive") }}
            />
            <GalleryItem
              icon="mail"
              title={t("Email")}
              sub={emailOn ? t("{host} · alerts to {address}", { host: email?.host, address: email?.from.replace(/^.*<|>$/g, "") }) : t("Alerts and invitations by SMTP")}
              chip={emailOn ? t("Set up") : t("Not set up")}
              tone={emailOn ? "ok" : "off"}
              action={{ label: emailOn ? t("Settings") : t("Set up"), onClick: () => setEmailOpen(true), disabled: !email }}
            />
            <GalleryItem
              icon="webhook"
              title={t("Webhooks")}
              sub={webhookCount ? (webhookCount === 1 ? t("1 address is called") : t("{count} addresses are called", { count: webhookCount })) : t("Call a URL when something happens")}
              chip={webhookCount ? t("On") : t("Not set up")}
              tone={webhookCount ? "ok" : "off"}
              action={{ label: webhookCount ? t("Manage") : t("Add"), onClick: () => setWebhooksOpen(true) }}
            />
          </Gallery>
        </Card>
      </CardGrid>
      <ServiceDialog open={open} onClose={() => setOpen(null)} />
      {emailOpen && email ? <EmailDialog saved={email} onOpenChange={setEmailOpen} /> : null}
      {webhooksOpen ? <WebhooksDialog onOpenChange={setWebhooksOpen} /> : null}
      <AiAssistantsDialog open={aiOpen} startOn={aiCount > 0 ? "manage" : "connect"} onOpenChange={setAiOpen} />
    </>
  );
}

/** Google Drive set-up. Tailscale and Cloudflare Tunnel have their own dialogs in Network. */
export function ServiceDialog({ open, onClose }: { open: Service | null; onClose: () => void }) {
  return (
    <Dialog open={open !== null} onOpenChange={(next) => !next && onClose()}>
      {open ? (
        <DialogContent className="@container/form max-h-[86vh] overflow-y-auto sm:max-w-[640px]">
          <DialogHeader className="pr-10">
            <DialogTitle>{DIALOGS[open].title}</DialogTitle>
            <DialogDescription>{DIALOGS[open].description}</DialogDescription>
          </DialogHeader>
          {DIALOGS[open].body()}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
