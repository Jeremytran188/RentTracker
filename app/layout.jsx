import "./style.css";
export const metadata = {
  title: "Rent Tracker | Rental management",
  icons: { icon: "/rent-tracker-house.png" },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
