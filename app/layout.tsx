import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AppProviders } from "@/components/providers/app-providers";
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

// iOS Safari ignores user-scalable=no for pinch; a handheld screen cancels the gesture.
const zoomGuardScript = `document.addEventListener("gesturestart",function(e){if(matchMedia("(width < 48rem), (pointer: coarse) and (hover: none)").matches)e.preventDefault()},{passive:false})`;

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
  // iOS still reads the Apple name to draw a Home Screen web app under a
  // translucent status bar, so the wallpaper shows there instead of a strip.
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Homeio",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f8" },
    { media: "(prefers-color-scheme: dark)", color: "#16171c" },
  ],
  // On phones and tablets Homeio is an app, not a page: no pinch or
  // double-tap zoom, and no zoom into a focused field on iOS. Desktop browsers
  // ignore these, so page zoom keeps working there.
  userScalable: false,
  maximumScale: 1,
  // Draw into the notch and gesture areas rather than letterboxing the page,
  // then keep the shell's own chrome clear of them with env(safe-area-inset-*).
  // Without cover, those insets are always 0 and the phone's status bar sits on
  // top of Homeio's own.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning={true}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <script dangerouslySetInnerHTML={{ __html: zoomGuardScript }} />
      </head>
      <body
        className={`${figtree.variable} ${jetbrainsMono.variable} font-sans antialiased`}
      >
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
