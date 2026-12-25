import type { MetadataRoute } from "next";

/** Install-to-home-screen metadata for the merchant app. No service worker: nothing here claims offline support. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DigiTechzo Commerce",
    short_name: "DigiTechzo",
    description: "Commerce, Connected.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#0b1b33",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
