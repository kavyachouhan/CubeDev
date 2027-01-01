"use client";

import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  makeCardPanelShell,
  type PanelShellComponent,
} from "./TimerShell";
import ImportModal from "./ImportModal";
import type { TimerRecord } from "@/lib/stats-utils";
import { serializeSolve } from "@/lib/cubing/solve-io";


interface Session {
  id: string;
  name: string;
  event: string;
  createdAt: Date;
  solveCount: number;
  convexId?: string;
}

const DataCardShell = makeCardPanelShell(
  "Data Management",
  "cubelab-import-export-expanded",
  false,
);

interface ImportExportButtonsProps {
  history: TimerRecord[];
  sessions: Session[];
  onImport: (solves: TimerRecord[]) => Promise<void>;
  isImportModalOpen?: boolean;
  onImportModalOpenChange?: (isOpen: boolean) => void;
  /** Set when importing can't happen now (offline); disables Import and says why. */
  importDisabledReason?: string;
  /** Chrome the panel renders inside. Defaults to the collapsible card. */
  shell?: PanelShellComponent;
}

export default function ImportExportButtons({
  history,
  sessions,
  onImport,
  isImportModalOpen,
  onImportModalOpenChange,
  importDisabledReason,
  shell,
}: ImportExportButtonsProps) {
  const Shell = shell ?? DataCardShell;
  const [internalImportModalOpen, setInternalImportModalOpen] = useState(false);

  const isImportModalControlled = typeof isImportModalOpen === "boolean";
  const importModalOpen = isImportModalControlled
    ? isImportModalOpen
    : internalImportModalOpen;

  const setImportModalOpen = (open: boolean) => {
    if (!isImportModalControlled) {
      setInternalImportModalOpen(open);
    }
    onImportModalOpenChange?.(open);
  };

  // Export timer data to TXT format
  const handleExport = () => {
    // Map session IDs to their solves
    const sessionSolveMap = new Map<string, TimerRecord[]>();

    history.forEach((solve) => {
      if (!sessionSolveMap.has(solve.sessionId)) {
        sessionSolveMap.set(solve.sessionId, []);
      }
      sessionSolveMap.get(solve.sessionId)!.push(solve);
    });

    // Create export object
    const exportData = {
      exportedAt: new Date().toISOString(),
      // v2 adds inspectionPenalty/mbld and writes DNF final times as "DNF"
      // (v1 had JSON null); the importer reads both
      format: "cubedev-v2",
      sessions: sessions.map((session) => ({
        id: session.id,
        name: session.name,
        event: session.event,
        createdAt: session.createdAt.toISOString(),
        solveCount: sessionSolveMap.get(session.id)?.length || 0,
      })),
      solves: history.map((solve) =>
        serializeSolve({
          id: solve.id,
          time: solve.time,
          timestamp: solve.timestamp.toISOString(),
          scramble: solve.scramble,
          penalty: solve.penalty,
          inspectionPenalty: solve.inspectionPenalty,
          mbld: solve.mbld,
          finalTime: solve.finalTime,
          event: solve.event,
          sessionId: solve.sessionId,
          notes: solve.notes,
          tags: solve.tags,
        }),
      ),
    };

    // Create and download the file
    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "text/plain;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cubedev-timer-export-${new Date().toISOString().split("T")[0]}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Shell>
        <p className="type-body mb-4">Import and export your timer data.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button
            variant="secondary"
            size="lg"
            onClick={handleExport}
            iconLeft={<Download className="w-4 h-4" />}
          >
            Export Data
          </Button>
          <Button
            size="lg"
            onClick={() => setImportModalOpen(true)}
            iconLeft={<Upload className="w-4 h-4" />}
            disabled={Boolean(importDisabledReason)}
            aria-describedby={importDisabledReason ? "import-disabled-reason" : undefined}
          >
            Import Data
          </Button>
        </div>
        {importDisabledReason && (
          <p id="import-disabled-reason" className="type-caption mt-2">
            {importDisabledReason}
          </p>
        )}
      </Shell>

      {/* Import Modal */}
      <ImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={onImport}
      />
    </>
  );
}
