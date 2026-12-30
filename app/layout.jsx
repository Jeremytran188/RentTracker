import "./style.css";
import { IBM_Plex_Sans } from "next/font/google";
import { tagline } from "./branding.mjs";
// Vietnamese and the other subsets load only on pages that use them.
const plex = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-plex" });
export const metadata = {
  title: "RentTracker | Rental management",
  description: tagline,
  icons: { icon: "/rent-tracker-house.png", apple: "/house-180.png" },
  appleWebApp: { capable: true, title: "RentTracker" },
};
export default function Layout({ children }) {
  return (
    <html lang="en" className={plex.variable}>
      <body>{children}</body>
    </html>
  );
}
