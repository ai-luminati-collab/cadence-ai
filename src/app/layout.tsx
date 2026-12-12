import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./site.css";

const funnelDisplay = localFont({ src: "./fonts/FunnelDisplay.ttf", weight: "300 800", variable: "--font-funnel-display", display: "swap" });
const funnelSans = localFont({ src: "./fonts/FunnelSans.ttf", weight: "300 800", variable: "--font-funnel-sans", display: "swap" });

export const maxDuration = 300;

export const metadata: Metadata = {
  title: { default: "Blanc: your month of content, planned and drafted", template: "%s | Blanc" },
  description: "Blanc studies your brand, builds the calendar and drafts every post. You approve each one.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app'),
  openGraph: {
    title: 'Blanc: fill the blank',
    description: 'Blanc plans and drafts your social posts. You approve every one.',
    type: 'website',
    images: [{ url: '/share.png', width: 1200, height: 630, alt: 'Blanc. Fill the blank.' }],
  },
  twitter: { card: 'summary_large_image', images: ['/share.png'] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`h-full antialiased ${funnelDisplay.variable} ${funnelSans.variable}`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
