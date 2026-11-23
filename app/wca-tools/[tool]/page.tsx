import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { ToolLoading, ToolRenderer, ToolShell } from "@/components/wca-tools";
import { TOOLS, getTool } from "@/lib/wca-tools/registry";

interface ToolPageProps {
  params: Promise<{ tool: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return TOOLS.map((tool) => ({ tool: tool.slug }));
}

export async function generateMetadata({ params }: ToolPageProps): Promise<Metadata> {
  const tool = getTool((await params).tool);
  if (!tool) return {};
  const title = `${tool.title} | WCA Tools | CubeDev`;
  return {
    title,
    description: tool.description,
    openGraph: { title, description: tool.description, type: "website" },
  };
}

export default async function ToolPage({ params }: ToolPageProps) {
  const tool = getTool((await params).tool);
  if (!tool) notFound();

  return (
    <div className="min-h-screen bg-(--background) flex flex-col">
      <Header />
      <main className="flex-1">
        <ToolShell tool={tool}>
          {/* Tools read their inputs from the URL, which needs a Suspense boundary. */}
          <Suspense fallback={<ToolLoading label="Loading tool" />}>
            <ToolRenderer slug={tool.slug} />
          </Suspense>
        </ToolShell>
      </main>
      <Footer />
    </div>
  );
}
