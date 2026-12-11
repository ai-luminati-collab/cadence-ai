import type { Metadata } from "next";
import Preview from "./preview";
import { moments, type Moment } from "../fixtures";
import "../tokens.css";

export const metadata: Metadata = { title: "Blanc design review", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: {
  searchParams: Promise<{ moment?: string; view?: string; capture?: string }>;
}) {
  const { moment, view, capture } = await searchParams;
  const initialMoment = moment && Object.hasOwn(moments, moment) ? moment as Moment : "morning";
  return <Preview initialMoment={initialMoment} initialView={view} capture={capture === "1"} />;
}
