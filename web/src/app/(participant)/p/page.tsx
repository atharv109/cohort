import type { Metadata } from "next";
import { StreamPage } from "@/components/participant/StreamPage";

export const metadata: Metadata = { title: "Your study", robots: { index: false, follow: false } };

export default function Page() {
  return <StreamPage />;
}
