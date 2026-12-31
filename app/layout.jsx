import "./style.css";
import { IBM_Plex_Sans, La_Belle_Aurore } from "next/font/google";
import { tagline } from "./branding.mjs";
// Vietnamese and the other subsets load only on pages that use them.
const plex = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-plex" });
// The handwriting of "by Jeremy" on the logo. "block" keeps it from flashing in a plain font first.
const signature = La_Belle_Aurore({ weight: "400", subsets: ["latin"], display: "block", variable: "--font-signature" });
export const metadata = {
  title: "RentTracker | Rental management",
  description: tagline,
  icons: { icon: "/rent-tracker-house.png", apple: "/house-180.png" },
  appleWebApp: { capable: true, title: "RentTracker" },
};
export default function Layout({ children }) {
  return (
    <html lang="en" className={`${plex.variable} ${signature.variable}`}>
      <body>{children}</body>
    </html>
  );
}
