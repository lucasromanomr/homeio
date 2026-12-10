"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { LanguageProvider } from "@/lib/i18n";
import type { DesktopLanguageCode } from "@/lib/desktop/preferences";
import { ElevationProvider } from "@/modules/auth/elevation/elevation-provider";

export function AppProviders({
  children,
  language = "en-US",
}: {
  children: React.ReactNode;
  language?: DesktopLanguageCode;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  return (
    <LanguageProvider language={language}>
      <QueryClientProvider client={queryClient}>
        <ElevationProvider>
          {children}
          <Toaster position="bottom-center" offset="5.75rem" />
        </ElevationProvider>
      </QueryClientProvider>
    </LanguageProvider>
  );
}
