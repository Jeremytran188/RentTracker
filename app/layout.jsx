import "./style.css";
export const metadata = { title: "RentTracker | Rental management" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
