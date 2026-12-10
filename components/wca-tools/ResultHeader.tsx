"use client";

import type { ReactNode } from "react";
import { Download, ExternalLink, Share2 } from "lucide-react";
import { Button, ShareMenu, ShareRow } from "@/components/ui";
import { continentInfo } from "@/lib/wca-tools/scope";
import type { WcaPerson } from "@/lib/wca-tools/types";
import { downloadCsv } from "./download-csv";

interface ResultHeaderProps {
  person: WcaPerson;
  /** What is being shared, e.g. "Kinch score". */
  shareTitle: string;
  /** Builds the CSV on demand. Omit when there is nothing tabular to export. */
  getCsv?: () => { fileName: string; content: string };
  /** Extra line under the name, e.g. the active scope. */
  meta?: ReactNode;
}


/**
 * Who a result is for, plus one Share control (copy link, native share, CSV).
 * Opens as a bottom sheet on phones.
 */
export function ResultHeader({ person, shareTitle, getCsv, meta }: ResultHeaderProps) {
  const continent = continentInfo(person.country.continentId)?.name;
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h2 className="type-card-title truncate">{person.name}</h2>
        <p className="type-caption mt-0.5 flex flex-wrap items-center gap-x-1.5">
          <span className="font-mono">{person.wcaId}</span>
          <span aria-hidden>·</span>
          <span>
            {person.country.name}
            {continent ? `, ${continent}` : ""}
          </span>
          <span aria-hidden>·</span>
          <a
            href={`https://www.worldcubeassociation.org/persons/${person.wcaId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-(--primary) hover:underline"
          >
            WCA profile
            <ExternalLink className="w-3 h-3" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </p>
        {meta && <p className="type-caption mt-0.5">{meta}</p>}
      </div>
      <ShareMenu
        title={`Share ${shareTitle.toLowerCase()}`}
        data={() => ({
          title: `${shareTitle}: ${person.name}`,
          text: `${person.name}'s ${shareTitle.toLowerCase()} on CubeDev WCA Tools`,
          url: window.location.href,
        })}
        trigger={(props) => (
          // One element, not a hidden desktop twin: the menu anchors on it.
          <Button
            {...props}
            size="sm"
            variant="secondary"
            aria-label="Share"
            iconLeft={<Share2 className="w-4 h-4" />}
            className="shrink-0"
          >
            <span className="hidden sm:inline">Share</span>
          </Button>
        )}
      >
        {getCsv
          ? (close) => (
              <ShareRow
                icon={<Download className="w-4 h-4" />}
                label="Download CSV"
                onClick={() => {
                  downloadCsv(getCsv());
                  close();
                }}
              />
            )
          : undefined}
      </ShareMenu>
    </div>
  );
}
