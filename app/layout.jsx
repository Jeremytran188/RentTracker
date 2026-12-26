import "./style.css";
export const metadata = { title: "Rent Tracker | Rental management" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
