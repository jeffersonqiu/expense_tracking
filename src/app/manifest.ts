import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Expenses",
    short_name: "Expenses",
    description: "Spending captured from Gmail, reviewed by you.",
    start_url: "/",
    display: "standalone",
    background_color: "#f2f2f7",
    theme_color: "#f2f2f7",
    // Icon: the "receipt" direction. Alternatives (bars, ring) are in public/icons; to switch,
    // copy <name>-192/-512/-maskable-512 over these and <name>-180 / -32 to src/app/apple-icon.png
    // and src/app/icon.png. Regenerate with `node scripts/make-icons.js public/icons`.
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
