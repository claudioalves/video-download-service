import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Video Download Service",
  description: "A video download web service",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
