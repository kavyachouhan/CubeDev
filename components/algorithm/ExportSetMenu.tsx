"use client";

import { useState } from "react";
import { useConvex } from "convex/react";
import { Download, FileJson, Sheet } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button, Menu, useToast } from "@/components/ui";
import {
  downloadText,
  serializeSet,
  setFileName,
  type SetFileType,
} from "@/lib/algorithms/export-set";
import { logger } from "@/lib/logger";

interface ExportSetMenuProps {
  source: { setSlug: string } | { customSetId: string };
}

/** Saves a set to a file that the trainer's import reads back. */
export default function ExportSetMenu({ source }: ExportSetMenuProps) {
  const convex = useConvex();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  const exportAs = async (type: SetFileType) => {
    setExporting(true);
    try {
      const set = await convex.query(api.trainerViews.getSetForExport, source);
      if (!set) throw new Error("Set not found");
      downloadText(serializeSet(set, type), setFileName(set.name, type), type);
    } catch (error) {
      logger.error("custom_set.export_failed", { error: String(error) });
      toast.error("Couldn't export the set. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Menu
      title="Export set"
      items={[
        {
          label: "CubeDev file (JSON)",
          description: "Best for importing back or sharing with other CubeDev users",
          icon: <FileJson />,
          onSelect: () => void exportAs("json"),
        },
        {
          label: "Spreadsheet (CSV)",
          description: "Opens in Excel, Google Sheets and other tools",
          icon: <Sheet />,
          onSelect: () => void exportAs("csv"),
        },
      ]}
      trigger={(props) => (
        <Button
          {...props}
          variant="secondary"
          loading={exporting}
          loadingText="Exporting…"
          iconLeft={<Download aria-hidden className="w-4 h-4" />}
        >
          Export
        </Button>
      )}
    />
  );
}
