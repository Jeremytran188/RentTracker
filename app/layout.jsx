import "./style.css";
import { tagline } from "./branding.mjs";
export const metadata = {
  title: "PropManage | Rental management",
  description: tagline,
  icons: { icon: "/rent-tracker-house.png", apple: "/house-180.png" },
  appleWebApp: { capable: true, title: "PropManage" },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
