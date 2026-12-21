import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "RepoDeck — From code to slides",
    template: "%s · RepoDeck",
  },
  description:
    "Explore a developer workspace for turning code into technical presentations. Scan locally, review findings, and save presentation settings.",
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
