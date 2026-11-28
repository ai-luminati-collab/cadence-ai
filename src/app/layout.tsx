import type { Metadata } from "next";
import "./globals.css";

export const maxDuration = 300;

export const metadata: Metadata = {
  title: "Cadence - AI Marketing Agency Suite",
  description: "Your AI Creative Director, sector-tuned specialist team, and living Brand Brain.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
