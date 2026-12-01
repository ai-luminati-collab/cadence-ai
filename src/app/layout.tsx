import type { Metadata } from "next";
import "./globals.css";

export const maxDuration = 300;

export const metadata: Metadata = {
  title: "BLANC - Autonomous AI Creative Agency OS",
  description: "Your autonomous Creative Director, living 3D Brand Brain, zero-slop content calendar, and approval before anything publishes.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app'),
  openGraph: { title: 'BLANC', description: 'An AI creative director that plans, checks and publishes with your approval.', type: 'website' },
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
