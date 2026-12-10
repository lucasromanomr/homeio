import type { MetadataRoute } from "next";

/**
 * "Add to Home Screen" (iOS) and "Install app" (Android Chrome) read this:
 * Homeio then opens from its own icon, full screen and without the browser's
 * address bar, like the desktop it draws.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Homeio",
    short_name: "Homeio",
    description: "Your home server dashboard - manage all your self-hosted services in one place.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#16171c",
    theme_color: "#16171c",
    icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
}
