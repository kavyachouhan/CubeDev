import { MetadataRoute } from "next";
import { TOOLS, toolHref } from "@/lib/wca-tools/registry";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://cubedev.xyz";

  // Static pages
  const staticPages = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 1,
    },
    {
      url: `${baseUrl}/about`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    },
    {
      url: `${baseUrl}/credits`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: new Date(),
      changeFrequency: "yearly" as const,
      priority: 0.4,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: new Date(),
      changeFrequency: "yearly" as const,
      priority: 0.4,
    },
  ];

  // Cube Lab pages
  const cubeLabPages = [
    {
      url: `${baseUrl}/cube-lab`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/cube-lab/timer`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/cube-lab/statistics`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/cube-lab/challenges`,
      lastModified: new Date(),
      changeFrequency: "daily" as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/cube-lab/competitions`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    },
  ];

  // Algorithm Trainer pages
  const algorithmTrainerPages = [
    {
      url: `${baseUrl}/cube-lab/algorithm-trainer`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.9,
    },
    // Algorithm Sets
    {
      url: `${baseUrl}/cube-lab/algorithm-trainer/sets/pll`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/cube-lab/algorithm-trainer/sets/oll`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/cube-lab/algorithm-trainer/sets/f2l`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    },
    {
      url: `${baseUrl}/cube-lab/algorithm-trainer/sets/coll`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    },
  ];

  // Cuber directory
  const cuberPages = [
    {
      url: `${baseUrl}/cuber`,
      lastModified: new Date(),
      changeFrequency: "daily" as const,
      priority: 0.7,
    },
  ];

  // WCA Tools hub and every tool in the registry
  const wcaToolsPages = [
    {
      url: `${baseUrl}/wca-tools`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    },
    ...TOOLS.map((tool) => ({
      url: `${baseUrl}${toolHref(tool.slug)}`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];

  // Coach pages
  const coachPages = [
    {
      url: `${baseUrl}/cube-lab/coach`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.85,
    },
  ];

  // Help Center pages
  const helpPages = [
    {
      url: `${baseUrl}/help`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    },
  ];

  return [
    ...staticPages,
    ...cubeLabPages,
    ...algorithmTrainerPages,
    ...coachPages,
    ...cuberPages,
    ...wcaToolsPages,
    ...helpPages,
  ];
}