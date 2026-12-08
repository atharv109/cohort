import type { Metadata } from "next";
import { AlertSection } from "@/components/landing/AlertSection";
import { ExportSection } from "@/components/landing/ExportSection";
import { Hero } from "@/components/landing/Hero";
import { LandingMotion } from "@/components/landing/LandingMotion";
import { ProtocolSection } from "@/components/landing/ProtocolSection";
import { StreamsSection } from "@/components/landing/StreamsSection";
import { site } from "@/data/site";

export const metadata: Metadata = {
  title: site.title,
  description: site.description,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: site.name,
    title: `${site.name} | ${site.title}`,
    description: site.description,
    url: "/",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: `${site.name}: ${site.title}` }],
  },
  twitter: { card: "summary_large_image", title: `${site.name} | ${site.title}`, description: site.description },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: site.name,
  description: site.description,
  url: site.url,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
};

export default function Landing() {
  return (
    <>
      <Hero />
      <ProtocolSection />
      <StreamsSection />
      <AlertSection />
      <ExportSection />
      <LandingMotion />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
    </>
  );
}
