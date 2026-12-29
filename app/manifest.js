import { tagline } from "./branding.mjs";

export default function manifest() {
  return {
    name: "RentTracker",
    short_name: "RentTracker",
    description: tagline,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: "#102f32",
    background_color: "#f5f7f7",
    icons: [192, 512].map(size => ({
      src: `/house-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "any maskable",
    })),
  };
}
