import type { Metadata, Viewport } from "next";
import { Motion } from "@/components/Motion";
import { mono, sans } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_BASE_URL ?? "http://localhost:3000"),
  title: { default: "Cohort | Live checks for sensor studies", template: "%s | Cohort" },
  description:
    "Cohort turns your study protocol into live checks on wearable and phone sensor data, and alerts you the moment an assumption breaks.",
  alternates: { canonical: "./" },
  openGraph: { type: "website", siteName: "Cohort", images: ["/og.png"] },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#edf1ef", width: "device-width", initialScale: 1 };

// Runs before first paint: hidden-until-revealed styles only apply when JS and motion are on.
const flags = `document.documentElement.classList.add('js');if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion')`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: flags }} />
      </head>
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <div id="curtain" aria-hidden="true"><div className="curtain__panel" /></div>
        {children}
        <Motion />
      </body>
    </html>
  );
}
