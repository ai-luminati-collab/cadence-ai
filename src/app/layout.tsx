import type { Metadata } from "next";
import "./globals.css";

export const maxDuration = 300;

export const metadata: Metadata = {
  title: "BLANC - Autonomous AI Creative Agency OS",
  description: "Your autonomous Creative Director, living 3D Brand Brain, zero-slop content calendar, and 60-second morning approvals.",
  icons: {
    icon: "/blanc-logo.svg",
  },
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
