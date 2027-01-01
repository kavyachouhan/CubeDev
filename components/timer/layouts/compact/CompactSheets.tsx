"use client";

import ScramblePreview from "../../ScramblePreview";
import BottomSheet from "@/components/ui/BottomSheet";
import ImportExportButtons from "../../ImportExportButtons";
import TimerHistory from "../../TimerHistory";
import { InsetPanelShell, StaticPanelShell } from "../../TimerShell";
import { useTimerActions, useTimerData } from "../../TimerPageProvider";


/**
 * Secondary panels, reached from the toolbar and the stats strip.
 *
 * Sheets rather than inline panels so nothing competes with the timer for
 * space or for taps. `Modal` only attaches its swipe-to-dismiss handlers to the
 * grabber and header, so dragging inside these does not close them.
 */
export function ScramblePreviewSheet({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { activeScramble, currentScramble, partialScramble, selectedEvent } =
    useTimerData();

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Scramble Preview">
      {isOpen && (
        <ScramblePreview
          // Inset like every other preview: controls float over the cube.
          shell={InsetPanelShell}
          heightClassName="h-60"
          autoLoad
          scramble={activeScramble || currentScramble}
          event={selectedEvent}
          partialScramble={
            partialScramble || activeScramble || currentScramble
          }
        />
      )}
    </BottomSheet>
  );
}

export function RecentTimesSheet({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { sessionSolves, selectedEvent } = useTimerData();
  const {
    handleClearHistory,
    handleApplyPenalty,
    handleDeleteSolve,
    handleUpdateSolve,
    handleEditTime,
  } = useTimerActions();

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Recent Times">
      <TimerHistory
        shell={StaticPanelShell}
        scrollClassName="max-h-[60vh]"
        history={sessionSolves}
        selectedEvent={selectedEvent}
        onClearHistory={handleClearHistory}
        onApplyPenalty={handleApplyPenalty}
        onDeleteSolve={handleDeleteSolve}
        onUpdateSolve={handleUpdateSolve}
        onEditTime={handleEditTime}
      />
    </BottomSheet>
  );
}

export function DataSheet({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { sessionSolves, sessions, isImportModalOpen, isOffline } = useTimerData();
  const { handleImportSolves, setIsImportModalOpen } = useTimerActions();

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Data Management">
      <ImportExportButtons
        shell={StaticPanelShell}
        history={sessionSolves}
        sessions={sessions}
        onImport={handleImportSolves}
        isImportModalOpen={isImportModalOpen}
        onImportModalOpenChange={setIsImportModalOpen}
        importDisabledReason={
          isOffline ? "Import is available when you're online. Export works any time." : undefined
        }
      />
    </BottomSheet>
  );
}
