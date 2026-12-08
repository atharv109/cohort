import type { MetadataRoute } from "next";
import { site } from "@/data/site";

// Only the public landing page. The app routes are not for crawlers.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${site.url}/`, changeFrequency: "monthly", priority: 1 }];
}
