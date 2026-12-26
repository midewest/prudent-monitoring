import type { Metadata } from "next";
import { Reddit_Sans } from "next/font/google";
import "./globals.css";

// One family throughout. Chosen because it draws the naira sign itself, which most don't, and has digits of
// equal width for columns of amounts. The sign is in the "latin-ext" part.
const body = Reddit_Sans({
  variable: "--font-body",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: { default: "Prudent Monitoring", template: "%s | Prudent Monitoring" },
  description: "Independent monitoring of financed transactions.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
