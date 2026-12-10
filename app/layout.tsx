import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AppProviders } from "@/components/providers/app-providers";
import { requestLanguage } from "@/lib/i18n/server";
import "./globals.css";

// Fonts ship with Homeio (SIL OFL, from Fontsource): a build that fetched them
// from Google failed on a server that could not reach it, and an update from
// 1.x then left Homeio stopped.
const figtree = localFont({
  src: "./fonts/figtree-latin-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-figtree",
});
// Only for the terminal, code and backup codes.
const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains-mono",
});

// The saved appearance arrives with the first API call, after paint. This sets
// the theme the last visit resolved to before anything renders, so a light
// desktop does not flash dark (or the reverse) on load.
const themeBootScript = `try{var t=localStorage.getItem("homeio.theme");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}var r=document.documentElement;r.classList.toggle("dark",t==="dark");r.dataset.desktopTheme=t;r.style.colorScheme=t}catch(e){}`;

// iOS Safari ignores user-scalable=no for a pinch. On a touch screen without
// a mouse the gesture is cancelled; a computer's trackpad pinch (Safari on a
// Mac sends the same event) keeps zooming the page.
const zoomGuardScript = `document.addEventListener("gesturestart",function(e){if(matchMedia("(pointer: coarse) and (hover: none)").matches)e.preventDefault()},{passive:false})`;

export const metadata: Metadata = {
  title: "Homeio",
  description:
    "Your home server dashboard - manage all your self-hosted services in one place.",
  icons: {
    icon: [
      {
        url: "/icon.png",
        type: "image/png",
        sizes: "512x512",
      },
    ],
    apple: "/icon.png",
  },
  // Added to the Home Screen, Homeio opens full screen like an app, under a
  // translucent status bar so the wallpaper runs to the top edge instead of a
  // light strip. Next writes the standard mobile-web-app-capable tag; older
  // iOS still reads only the Apple one.
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Homeio",
  },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f8" },
    { media: "(prefers-color-scheme: dark)", color: "#16171c" },
  ],
  // On phones and tablets Homeio is an app, not a page: no pinch or
  // double-tap zoom, and with maximum-scale iOS no longer zooms into a field
  // whose text is under 16px when it gets focus. Desktop browsers ignore the
  // viewport tag, so page zoom keeps working there.
  userScalable: false,
  maximumScale: 1,
  // Draw into the notch and gesture areas rather than letterboxing the page,
  // then keep the shell's own chrome clear of them with env(safe-area-inset-*).
  // Without cover, those insets are always 0 and the phone's status bar sits on
  // top of Homeio's own.
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The UI language is a per-browser preference mirrored into a cookie, so the
  // first paint is already in it instead of flashing English.
  const language = await requestLanguage();
  return (
    <html lang={language} suppressHydrationWarning={true}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <script dangerouslySetInnerHTML={{ __html: zoomGuardScript }} />
      </head>
      <body
        className={`${figtree.variable} ${jetbrainsMono.variable} font-sans antialiased`}
      >
        <AppProviders language={language}>{children}</AppProviders>
      </body>
    </html>
  );
}
