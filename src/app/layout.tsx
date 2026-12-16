// nexxo-fp: d9b8677b
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shared Expenses",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
