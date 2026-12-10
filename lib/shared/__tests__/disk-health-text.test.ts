import { describe, expect, it } from "vitest";
import { createTranslator, interpolate } from "@/lib/i18n/core";
import { DISK_ALERT_BODIES, diskCounterList, diskCounterText, translateDiskAlertBody } from "@/lib/shared/disk-health-text";

const ptBR = createTranslator("pt-BR");
const english = createTranslator("en-US");

describe("disk health alert text", () => {
  it("words the counters in English for the server", () => {
    expect(diskCounterList([diskCounterText("reallocated", 8), diskCounterText("pending", 1)])).toBe("8 reallocated sectors and 1 pending sector");
  });

  it("translates a stored body back into the viewer's language", () => {
    const body = interpolate(DISK_ALERT_BODIES.hot, { disk: "WDC WD40EFRX (/dev/sdb)", temperature: 58, limit: 55 });
    expect(translateDiskAlertBody(body, ptBR)).toBe(
      "WDC WD40EFRX (/dev/sdb) está a 58 °C, acima dos 55 °C para os quais foi projetado. Verifique o resfriamento e a ventilação.",
    );
  });

  it("translates the counters inside a bad-sector body, growing or not", () => {
    const counts = diskCounterList([diskCounterText("reallocated", 8), diskCounterText("pending", 2)]);
    const growing = interpolate(DISK_ALERT_BODIES.sectorsGrowing, { disk: "Disk (/dev/sda)", counts, previous: 8 });
    expect(translateDiskAlertBody(growing, ptBR)).toBe(
      "Disk (/dev/sda) relata 8 setores realocados e 2 setores pendentes (antes eram 8). Um número crescente indica que o disco está se desgastando: mantenha um backup dos dados dele.",
    );
    const first = interpolate(DISK_ALERT_BODIES.sectors, { disk: "Disk (/dev/sda)", counts: diskCounterText("media", 1) });
    expect(translateDiskAlertBody(first, english)).toBe(first);
  });

  it("leaves any other text alone", () => {
    expect(translateDiskAlertBody("Jellyfin restarted", ptBR)).toBeNull();
    expect(translateDiskAlertBody("Disk reports something else entirely.", ptBR)).toBeNull();
  });
});
