import type { Metadata } from "next";
import { ConsentFlow } from "@/components/participant/ConsentFlow";

export const metadata: Metadata = { title: "Join the study", robots: { index: false } };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <ConsentFlow code={decodeURIComponent(code)} />;
}
