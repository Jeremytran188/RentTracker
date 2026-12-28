import "./style.css";
export const metadata = {
  title: "Rent Tracker | Rental management",
  icons: { icon: "/rent-tracker-house.png", apple: "/house-180.png" },
  appleWebApp: { capable: true, title: "Rent Tracker" },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
