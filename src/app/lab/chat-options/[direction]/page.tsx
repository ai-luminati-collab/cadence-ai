import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChatPreview } from "./preview";

export const metadata: Metadata = {
  title: "Chat design preview",
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ direction: string }> }) {
  const { direction } = await params;
  if (direction !== "a" && direction !== "b" && direction !== "c") notFound();
  return <ChatPreview direction={direction} />;
}
