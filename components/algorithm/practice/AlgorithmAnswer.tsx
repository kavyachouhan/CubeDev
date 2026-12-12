import type { PracticeItem } from "./usePracticeSession";

/** Name, algorithm and how to spot the case: the answer side of a card. */
export default function AlgorithmAnswer({ item }: { item: PracticeItem }) {
  return (
    <div className="space-y-4">
      <div className="text-center">
        <p className="type-overline">{item.setName}</p>
        <h2 className="type-section-title wrap-break-word">{item.name}</h2>
      </div>
      <p className="type-time text-base sm:text-lg text-center wrap-break-word rounded-(--radius-panel) bg-(--surface-elevated) border border-(--border) p-4">
        {item.notation}
      </p>
      {item.hints.length > 0 && (
        <div>
          <h3 className="type-label">How to recognise it</h3>
          <ul className="type-body mt-1 list-disc pl-5 space-y-0.5">
            {item.hints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        </div>
      )}
      {item.notes && (
        <div>
          <h3 className="type-label">Notes</h3>
          <p className="type-body mt-1 wrap-break-word">{item.notes}</p>
        </div>
      )}
    </div>
  );
}
