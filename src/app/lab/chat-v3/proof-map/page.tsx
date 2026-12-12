import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Preview from "./preview";
import LiveProofMap from "./live";
import { scenes, type Scene } from "../data";
import "../tokens.css";

export const metadata: Metadata = { title: "Blanc · Round 3 review", robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ moment?: string; view?: string; capture?: string; live?: string; brandId?: string; tab?: string; postId?: string }> }) {
  const { moment, view, capture, live, brandId, tab, postId } = await searchParams;
  if (live === '1' && process.env.NODE_ENV === 'development' && process.env.BLANC_CHAT_LOCAL_PORT) {
    return <LiveProofMap initialBrand={typeof brandId === 'string' ? brandId : ''} />;
  }
  if (typeof brandId === 'string' && /^brand_chat_[a-f\d]+$/.test(brandId)) {
    redirect('/brand-chat?' + new URLSearchParams({ brandId, ...(typeof tab === 'string' && { tab }),
      ...(typeof postId === 'string' && { postId }) }))
  }
  return <Preview initial={moment && Object.hasOwn(scenes, moment) ? moment as Scene : "home"}
    view={view === "detail" || view === "quiet" ? view : ""} capture={capture === "1"} />;
}
