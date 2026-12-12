import type { Metadata } from "next";
import Preview from "./preview";
import { scenes, type Scene } from "../data";
import "../tokens.css";

export const metadata: Metadata = { title: "Blanc · Round 3 review", robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ moment?: string; view?: string; capture?: string }> }) {
  const { moment, view, capture } = await searchParams;
  return <Preview initial={moment && Object.hasOwn(scenes, moment) ? moment as Scene : "week"}
    view={view === "detail" || view === "quiet" ? view : ""} capture={capture === "1"} />;
}
