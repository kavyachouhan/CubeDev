"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardPaste, File, FolderOpen, Upload } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CardIcon } from "@/components/ui/Card";
import { Field, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";
import type { TimerRecord } from "@/lib/stats-utils";
import { getEvent } from "@/lib/cubing/events";
import type { Penalty } from "@/lib/cubing/penalty";
import { reviveSolve } from "@/lib/cubing/solve-io";

/** A parsed solve before its final time is derived from the raw facts. */
type ImportedSolve = Omit<TimerRecord, "finalTime"> & { finalTime?: unknown };

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (solves: TimerRecord[]) => Promise<void>;
}

const CSTIMER_SESSION_KEY_REGEX = /^session(\d+)$/i;


function parseDelimitedLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  fields.push(current.trim());
  return fields;
}

function parseDateValue(input: string): Date | undefined {
  const value = input.trim();
  if (!value) return undefined;

  const numericValue = Number(value);
  if (Number.isFinite(numericValue) && numericValue > 0) {
    if (numericValue > 1_000_000_000_000) {
      return new Date(numericValue);
    }
    if (numericValue > 1_000_000_000) {
      return new Date(numericValue * 1000);
    }
    return new Date(numericValue);
  }

  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed;
  }

  return undefined;
}

function parseCsTimerEvent(scrType?: string): string {
  if (!scrType) return "";

  const normalized = scrType.trim().toLowerCase();
  const stripped = normalized.endsWith("wca")
    ? normalized.slice(0, -3)
    : normalized;

  // csTimer's WCA scramble types match registry ids/aliases (e.g. "sqrs");
  // "333ft" (retired) is kept as-is so it is not merged into 3x3.
  const event = getEvent(stripped);
  if (event) return event.id;
  if (stripped === "333ft") return "333ft";

  if (stripped.startsWith("333")) {
    return "333";
  }

  return "";
}

export function parseTimeToMs(value: string): {
  time: number;
  penalty: Penalty;
  /** A second +2 ("+4"), recorded as the inspection +2. */
  inspectionPenalty?: Penalty;
} {
  const raw = value.trim();
  if (!raw) {
    throw new Error("Empty time value");
  }

  const upper = raw.toUpperCase();
  if (upper.includes("DNF")) {
    return { time: 0, penalty: "DNF" };
  }

  let penalty: Penalty = "none";
  let inspectionPenalty: Penalty | undefined;
  let working = raw;

  if (/\+4\s*$/.test(working)) {
    penalty = "+2";
    inspectionPenalty = "+2";
    working = working.replace(/\+4\s*$/, "").trim();
  } else if (/\+2\s*$/.test(working)) {
    penalty = "+2";
    working = working.replace(/\+2\s*$/, "").trim();
  } else if (/\+\s*$/.test(working)) {
    penalty = "+2";
    working = working.replace(/\+\s*$/, "").trim();
  }

  if (!working) {
    throw new Error("Missing base time value");
  }

  const colonParts = working.split(":");
  let milliseconds = 0;

  if (colonParts.length > 1) {
    let totalSeconds = 0;
    for (let i = 0; i < colonParts.length; i++) {
      const part = Number(colonParts[i]);
      if (!Number.isFinite(part)) {
        throw new Error("Invalid colon time format");
      }

      const exponent = colonParts.length - i - 1;
      totalSeconds += part * Math.pow(60, exponent);
    }

    milliseconds = Math.round(totalSeconds * 1000);
  } else {
    const numeric = Number(working);
    if (!Number.isFinite(numeric)) {
      throw new Error("Invalid numeric time format");
    }

    if (working.includes(".")) {
      milliseconds = Math.round(numeric * 1000);
    } else if (numeric > 1000) {
      milliseconds = Math.round(numeric);
    } else {
      milliseconds = Math.round(numeric * 1000);
    }
  }

  return { time: Math.max(0, milliseconds), penalty, inspectionPenalty };
}

/**
 * csTimer stores a solve's total time penalty in ms: -1 is DNF, 2000 is +2,
 * 4000 is +4 (its inspection-overrun +2 plus a +2). Old files use 2 for +2.
 */
export function csTimerPenalty(penaltyMs: number): {
  penalty: Penalty;
  inspectionPenalty?: Penalty;
} {
  if (penaltyMs === -1) return { penalty: "DNF" };
  if (penaltyMs === 2 || penaltyMs === 2000) return { penalty: "+2" };
  if (penaltyMs === 4000) return { penalty: "+2", inspectionPenalty: "+2" };
  return { penalty: "none" };
}

function parseCsTimerSessionData(parsed: any): Record<string, string> {
  const rawSessionData = parsed?.properties?.sessionData;
  if (!rawSessionData) {
    return {};
  }

  let sessionData = rawSessionData;
  if (typeof sessionData === "string") {
    try {
      sessionData = JSON.parse(sessionData);
    } catch {
      return {};
    }
  }

  if (!sessionData || typeof sessionData !== "object") {
    return {};
  }

  const eventBySessionKey: Record<string, string> = {};
  for (const [sessionNumber, metadata] of Object.entries(
    sessionData as Record<string, any>,
  )) {
    const scrType = metadata?.scrType;
    const mappedEvent = parseCsTimerEvent(
      typeof scrType === "string" ? scrType : undefined,
    );
    if (mappedEvent) {
      eventBySessionKey[`session${sessionNumber}`] = mappedEvent;
    }
  }

  return eventBySessionKey;
}

function getCsTimerSessions(parsed: any): Array<[string, any[]]> {
  return Object.entries(parsed)
    .filter(
      ([key, value]) =>
        CSTIMER_SESSION_KEY_REGEX.test(key) && Array.isArray(value),
    )
    .sort((a, b) => {
      const aMatch = a[0].match(CSTIMER_SESSION_KEY_REGEX);
      const bMatch = b[0].match(CSTIMER_SESSION_KEY_REGEX);
      const aNumber = aMatch ? Number(aMatch[1]) : 0;
      const bNumber = bMatch ? Number(bMatch[1]) : 0;
      return aNumber - bNumber;
    }) as Array<[string, any[]]>;
}

function looksLikeCubeTimeCsv(data: string): {
  matches: boolean;
  solveCount: number;
} {
  const lines = data
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { matches: false, solveCount: 0 };
  }

  const headers = parseDelimitedLine(lines[0], ",").map((field) =>
    field.trim().toLowerCase(),
  );
  const hasRequiredColumns =
    headers.includes("time") &&
    headers.includes("scramble") &&
    headers.includes("date");

  if (!hasRequiredColumns) {
    return { matches: false, solveCount: 0 };
  }

  let solveCount = 0;
  for (let i = 1; i < lines.length; i++) {
    const columns = parseDelimitedLine(lines[i], ",");
    if (columns.length > 0 && columns[0].trim()) {
      solveCount++;
    }
  }

  return { matches: true, solveCount };
}

function looksLikeTwistyTimerText(data: string): {
  matches: boolean;
  solveCount: number;
} {
  const lines = data
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { matches: false, solveCount: 0 };
  }

  let solveCount = 0;
  for (const line of lines) {
    const columns = parseDelimitedLine(line, ";");
    if (columns.length < 3 || columns.length > 4) {
      continue;
    }

    try {
      parseTimeToMs(columns[0]);
      solveCount++;
    } catch {
      continue;
    }
  }

  return {
    matches: solveCount > 0,
    solveCount,
  };
}

export default function ImportModal({
  isOpen,
  onClose,
  onImport,
}: ImportModalProps) {
  const [importData, setImportData] = useState("");
  const [validationStatus, setValidationStatus] = useState<{
    isValid: boolean;
    message: string;
    solveCount?: number;
  } | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<"paste" | "file">("paste");
  const [isDragOver, setIsDragOver] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const successTimer = useRef<number | null>(null);

  // The modal stays mounted when closed, so anything typed survives a cancel
  // unless we clear it ourselves.
  const reset = useCallback(() => {
    setImportData("");
    setValidationStatus(null);
    setImportResult(null);
    setImportProgress(null);
    setIsDragOver(false);
    setActiveTab("paste");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleClose = useCallback(() => {
    if (isImporting) return;
    if (successTimer.current !== null) {
      window.clearTimeout(successTimer.current);
      successTimer.current = null;
    }
    reset();
    onClose();
  }, [isImporting, onClose, reset]);

  useEffect(
    () => () => {
      if (successTimer.current !== null) window.clearTimeout(successTimer.current);
    },
    [],
  );

  // Validate import data format
  const validateImportData = (data: string) => {
    if (!data.trim()) {
      return { isValid: false, message: "Please paste your timer data" };
    }

    try {
      // Try to parse JSON
      const parsed = JSON.parse(data);

      // Check for csTimer/CubeTime csTimer-export format
      const csTimerSessions = getCsTimerSessions(parsed);
      if (csTimerSessions.length > 0) {
        const solveCount = csTimerSessions.reduce(
          (count, [, solves]) => count + solves.length,
          0,
        );
        return {
          isValid: true,
          message: `Found ${solveCount} solves from csTimer/CubeTime JSON format`,
          solveCount,
        };
      }

      // Check for cubedesk format
      if (parsed.sessions && parsed.solves && Array.isArray(parsed.solves)) {
        return {
          isValid: true,
          message: `Found ${parsed.solves.length} solves from cubedesk format`,
          solveCount: parsed.solves.length,
        };
      }

      // Check for CubeDev format (array of TimerRecord)
      if (Array.isArray(parsed)) {
        return {
          isValid: true,
          message: `Found ${parsed.length} solves from CubeDev format`,
          solveCount: parsed.length,
        };
      }

      // Check for CubeDev export format
      if (parsed.solves && Array.isArray(parsed.solves)) {
        return {
          isValid: true,
          message: `Found ${parsed.solves.length} solves from CubeDev export format`,
          solveCount: parsed.solves.length,
        };
      }

      return { isValid: false, message: "Unrecognized data format" };
    } catch {
      const cubeTimeCsv = looksLikeCubeTimeCsv(data);
      if (cubeTimeCsv.matches) {
        return {
          isValid: true,
          message: `Found ${cubeTimeCsv.solveCount} solves from CubeTime CSV format`,
          solveCount: cubeTimeCsv.solveCount,
        };
      }

      const twistyTimerText = looksLikeTwistyTimerText(data);
      if (twistyTimerText.matches) {
        return {
          isValid: true,
          message: `Found ${twistyTimerText.solveCount} solves from Twisty Timer text format`,
          solveCount: twistyTimerText.solveCount,
        };
      }

      return {
        isValid: false,
        message: "Invalid JSON, CSV, or Twisty text format",
      };
    }
  };

  // Convert imported data to TimerRecord format
  // Every format records raw facts only; final times, legacy event ids and
  // JSON's null-for-Infinity are all handled once, by reviveSolve.
  const convertToTimerRecords = (data: string): TimerRecord[] =>
    parseImportedSolves(data).map((solve) => reviveSolve(solve));

  const parseImportedSolves = (data: string): ImportedSolve[] => {
    const now = new Date();
    let parsed: any = null;

    try {
      parsed = JSON.parse(data);
    } catch {
      parsed = null;
    }

    // csTimer/CubeTime JSON format
    if (parsed) {
      const csTimerSessions = getCsTimerSessions(parsed);
      if (csTimerSessions.length > 0) {
        const eventBySessionKey = parseCsTimerSessionData(parsed);
        const allSolves = csTimerSessions.flatMap(([sessionKey, solves]) =>
          solves.map((solve: any) => ({ solve, sessionKey })),
        );

        return allSolves.map(({ solve, sessionKey }, index) => {
          const penaltyAndTime = Array.isArray(solve?.[0]) ? solve[0] : [0, 0];
          const penalties = Number(penaltyAndTime[0] ?? 0);
          const time = Number(penaltyAndTime[1] ?? 0);
          const scramble = solve?.[1] || "";

          const sourceTimestamp = solve?.[3];
          const timestampDate = parseDateValue(String(sourceTimestamp ?? ""));
          const timestamp =
            timestampDate ||
            new Date(now.getTime() - (allSolves.length - index) * 60000);

          const { penalty, inspectionPenalty } = csTimerPenalty(penalties);

          return {
            id: `imported-${Date.now()}-${index}`,
            time,
            timestamp,
            scramble,
            penalty,
            inspectionPenalty,
            event: eventBySessionKey[sessionKey] || "",
            sessionId: "default",
            notes: solve?.[2] || undefined,
          };
        });
      }
    }

    // cubedesk format
    if (parsed?.sessions && parsed?.solves && Array.isArray(parsed.solves)) {
      return parsed.solves.map((solve: any, index: number) => {
        const time = solve.time * 1000; // cubedesk stores in seconds
        const penalty: Penalty = solve.dnf
          ? "DNF"
          : solve.plus_two
            ? "+2"
            : "none";

        return {
          id: solve.id || `imported-${Date.now()}-${index}`,
          time,
          timestamp: new Date(
            solve.created_at ||
              solve.started_at ||
              now.getTime() - (parsed.solves.length - index) * 60000,
          ),
          scramble: solve.scramble || "",
          penalty,
          event: solve.cube_type || "",
          sessionId: solve.session_id || "default",
        };
      });
    }

    // CubeDev export format
    if (parsed?.solves && Array.isArray(parsed.solves)) {
      return parsed.solves.map((solve: any, index: number) => ({
        id: solve.id || `imported-${Date.now()}-${index}`,
        time: solve.time || 0,
        timestamp: new Date(
          solve.timestamp ||
            now.getTime() - (parsed.solves.length - index) * 60000,
        ),
        scramble: solve.scramble || "",
        penalty: solve.penalty || "none",
        inspectionPenalty: solve.inspectionPenalty,
        mbld: solve.mbld,
        event: solve.event || "",
        sessionId: solve.sessionId || "default",
        notes: solve.notes,
        tags: solve.tags,
      }));
    }

    // CubeDev format (array of TimerRecord)
    if (Array.isArray(parsed)) {
      return parsed.map((solve: any, index: number) => ({
        id: solve.id || `imported-${Date.now()}-${index}`,
        time: solve.time || 0,
        timestamp: new Date(
          solve.timestamp || now.getTime() - (parsed.length - index) * 60000,
        ),
        scramble: solve.scramble || "",
        penalty: solve.penalty || "none",
        inspectionPenalty: solve.inspectionPenalty,
        mbld: solve.mbld,
        event: solve.event || "",
        sessionId: solve.sessionId || "default",
        notes: solve.notes,
        tags: solve.tags,
      }));
    }

    // CubeTime CSV format
    const csvLines = data
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const csvDetection = looksLikeCubeTimeCsv(data);
    if (csvDetection.matches && csvLines.length > 1) {
      const headers = parseDelimitedLine(csvLines[0], ",").map((field) =>
        field.trim().toLowerCase(),
      );
      const timeIdx = headers.indexOf("time");
      const commentIdx = headers.indexOf("comment");
      const scrambleIdx = headers.indexOf("scramble");
      const dateIdx = headers.indexOf("date");

      const solves = csvLines.slice(1);
      const mappedSolves: Array<ImportedSolve | null> = solves.map(
        (line, index): ImportedSolve | null => {
          const fields = parseDelimitedLine(line, ",");
          const timeValue = fields[timeIdx] || "";
          if (!timeValue) return null;

          let parsedTime: ReturnType<typeof parseTimeToMs>;
          try {
            parsedTime = parseTimeToMs(timeValue);
          } catch {
            return null;
          }

          const dateValue = dateIdx >= 0 ? fields[dateIdx] || "" : "";
          const timestampDate = parseDateValue(dateValue);
          const timestamp =
            timestampDate ||
            new Date(now.getTime() - (solves.length - index) * 60000);

          const notes = commentIdx >= 0 ? fields[commentIdx] || "" : "";

          return {
            id: `imported-${Date.now()}-${index}`,
            time: parsedTime.time,
            timestamp,
            scramble: scrambleIdx >= 0 ? fields[scrambleIdx] || "" : "",
            penalty: parsedTime.penalty,
            inspectionPenalty: parsedTime.inspectionPenalty,
            event: "",
            sessionId: "default",
            ...(notes ? { notes } : {}),
          };
        },
      );

      return mappedSolves.filter(
        (solve): solve is ImportedSolve => solve !== null,
      );
    }

    // Twisty Timer external text format
    const twistyDetection = looksLikeTwistyTimerText(data);
    if (twistyDetection.matches) {
      const lines = data
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const mappedSolves: Array<ImportedSolve | null> = lines.map(
        (line, index): ImportedSolve | null => {
          const fields = parseDelimitedLine(line, ";");
          if (fields.length < 3 || fields.length > 4) return null;

          let parsedTime: ReturnType<typeof parseTimeToMs>;
          try {
            parsedTime = parseTimeToMs(fields[0]);
          } catch {
            return null;
          }

          const explicitPenaltyField = (fields[3] || "").trim().toUpperCase();
          let penalty = parsedTime.penalty;
          if (explicitPenaltyField === "DNF") {
            penalty = "DNF";
          } else if (
            explicitPenaltyField === "+2" ||
            explicitPenaltyField === "2"
          ) {
            penalty = "+2";
          }

          const timestampDate = parseDateValue(fields[2] || "");
          const timestamp =
            timestampDate ||
            new Date(now.getTime() - (lines.length - index) * 60000);

          return {
            id: `imported-${Date.now()}-${index}`,
            time: parsedTime.time,
            timestamp,
            scramble: fields[1] || "",
            penalty,
            inspectionPenalty: parsedTime.inspectionPenalty,
            event: "",
            sessionId: "default",
          };
        },
      );

      return mappedSolves.filter(
        (solve): solve is ImportedSolve => solve !== null,
      );
    }

    return [];
  };

  const handleImport = async () => {
    if (!validationStatus?.isValid || !importData) return;

    setIsImporting(true);
    setImportResult(null);
    setImportProgress(null);

    try {
      const solves = convertToTimerRecords(importData);
      console.log(`Converting ${solves.length} solves for import...`);

      setImportProgress({ current: 0, total: solves.length });

      // Call the optimized import function
      await onImport(solves);

      setImportResult({
        success: true,
        message: `Successfully imported ${solves.length} solves!`,
      });

      // Let the success message sit for a moment, then clear and close.
      successTimer.current = window.setTimeout(() => {
        successTimer.current = null;
        reset();
        onClose();
      }, 2000);
    } catch (error) {
      console.error("Import error:", error);
      setImportResult({
        success: false,
        message: "Error importing data. Please check the format and try again.",
      });
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const handleDataChange = (value: string) => {
    setImportData(value);
    if (value.trim()) {
      const status = validateImportData(value);
      setValidationStatus(status);
    } else {
      setValidationStatus(null);
    }
  };

  // Handle file upload
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      readFileContent(file);
    }
  };

  // Read file content
  const readFileContent = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      if (content) {
        handleDataChange(content); // sets importData and validates in one go
        setActiveTab("paste"); // Switch to paste tab to show content
      }
    };
    reader.readAsText(file);
  };

  // Handle drag and drop
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const files = Array.from(e.dataTransfer.files);
    const importFile = files.find(
      (file) =>
        file.name.endsWith(".txt") ||
        file.name.endsWith(".json") ||
        file.name.endsWith(".csv") ||
        file.type === "text/plain" ||
        file.type === "application/json" ||
        file.type === "text/csv" ||
        file.type === "application/vnd.ms-excel",
    );

    if (importFile) {
      readFileContent(importFile);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      size="xl"
      mobile="fullscreen"
      dismissible={!isImporting}
      closeOnBackdrop={false}
    >
      <Modal.Header
        title="Import Timer Data"
        description="csTimer, CubeDesk, Twisty Timer, CubeTime and CubeDev exports are supported."
      />
      <Modal.Body className="space-y-4">
        <Tabs
          aria-label="Import method"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            { value: "paste", label: "Paste data", icon: <ClipboardPaste /> },
            { value: "file", label: "Upload file", icon: <File /> },
          ]}
        />

        {activeTab === "paste" ? (
          <Field label="Timer data" hideLabel>
            <Textarea
              value={importData}
              onChange={(e) => handleDataChange(e.target.value)}
              placeholder="Paste your timer data here…"
              rows={8}
              className="type-time text-sm! resize-none"
            />
          </Field>
        ) : (
          <>
            <div
              className={`relative border-2 border-dashed rounded-(--radius-panel) p-8 text-center transition-colors ${
                isDragOver
                  ? "border-(--primary) bg-(--primary)/5"
                  : "border-(--border) hover:border-(--primary)/50"
              }`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.json,.csv,text/csv"
                onChange={handleFileUpload}
                aria-label="Choose a timer export file"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <div className="space-y-4 pointer-events-none">
                <CardIcon className="mx-auto w-12 h-12 [&_svg]:w-6 [&_svg]:h-6">
                  <File />
                </CardIcon>
                <div>
                  <p className="type-label mb-1">
                    {isDragOver ? "Drop your file here" : "Choose a file or drag it here"}
                  </p>
                  <p className="type-caption">Supports .txt, .json, and .csv files</p>
                </div>
                <span className="btn btn-subtle btn-md">
                  <FolderOpen className="w-4 h-4" aria-hidden />
                  Browse files
                </span>
              </div>
            </div>

            {importData && (
              <div className="space-y-1.5">
                <p className="type-label">File preview</p>
                <pre className="max-h-32 overflow-y-auto p-3 bg-(--background-subtle) border border-(--border) rounded-(--radius-control) text-xs type-time text-(--text-secondary) whitespace-pre-wrap break-all">
                  {importData.slice(0, 500)}
                  {importData.length > 500 && "…"}
                </pre>
              </div>
            )}
          </>
        )}

        {importProgress && (
          <div className="space-y-2" role="status">
            <div className="flex justify-between text-sm font-inter">
              <span className="text-(--text-secondary)">Importing solves…</span>
              <span className="type-time text-(--text-primary)">
                {importProgress.current} / {importProgress.total}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={importProgress.total}
              aria-valuenow={importProgress.current}
              className="w-full bg-(--surface-elevated) rounded-full h-2"
            >
              <div
                className="bg-(--primary) h-2 rounded-full transition-all duration-300"
                style={{
                  width: `${(importProgress.current / importProgress.total) * 100}%`,
                }}
              />
            </div>
          </div>
        )}

        {importResult && (
          <Alert tone={importResult.success ? "success" : "error"}>
            {importResult.message}
          </Alert>
        )}

        {validationStatus && !importResult && (
          <Alert tone={validationStatus.isValid ? "success" : "error"}>
            {validationStatus.message}
          </Alert>
        )}

        <section className="rounded-(--radius-panel) bg-(--surface-elevated) border border-(--border) p-3">
          <h3 className="type-overline mb-2">Supported formats</h3>
          <ul className="space-y-1 text-sm text-(--text-secondary) font-inter list-disc pl-4">
            <li><strong className="text-(--text-primary)">csTimer:</strong> standard csTimer export</li>
            <li><strong className="text-(--text-primary)">CubeDesk:</strong> CubeDesk txt export</li>
            <li><strong className="text-(--text-primary)">Twisty Timer:</strong> external text export</li>
            <li><strong className="text-(--text-primary)">CubeTime:</strong> csTimer JSON and CSV exports</li>
            <li><strong className="text-(--text-primary)">CubeDev:</strong> native CubeDev format</li>
          </ul>
        </section>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={handleClose} disabled={isImporting}>
          {importResult?.success ? "Close" : "Cancel"}
        </Button>
        <Button
          onClick={handleImport}
          disabled={!validationStatus?.isValid || importResult?.success}
          loading={isImporting}
          loadingText="Importing…"
          iconLeft={<Upload className="w-4 h-4" />}
        >
          {importResult?.success ? "Import complete" : "Import data"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
