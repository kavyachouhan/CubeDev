import type { FunctionReturnType } from "convex/server";
import { Layers, Pencil, Trash2 } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { Badge, Button, Card, IconButton, StatTile } from "@/components/ui";

interface AlgorithmSetCardProps {
  set: FunctionReturnType<typeof api.adminAlgorithms.listSets>[number];
  onEdit: () => void;
  onDelete: () => void;
  onViewCases: () => void;
}

export function AlgorithmSetCard({ set, onEdit, onDelete, onViewCases }: AlgorithmSetCardProps) {
  return (
    <Card variant="nested" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="type-card-title truncate">{set.name}</h3>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            <Badge>{set.category}</Badge>
            <Badge>
              <span className="capitalize">{set.difficulty}</span>
            </Badge>
            {set.puzzleType && set.puzzleType !== "3x3x3" && <Badge>{set.puzzleType}</Badge>}
          </div>
        </div>
        <Badge tone={set.isPublished ? "success" : "warning"}>
          {set.isPublished ? "Published" : "Draft"}
        </Badge>
      </div>
      {set.description && <p className="type-caption line-clamp-2">{set.description}</p>}
      <div className="grid grid-cols-2 gap-2 mt-auto">
        <StatTile size="sm" mono={false} label="Cases" value={set.actualCaseCount} />
        <StatTile
          size="sm"
          mono={false}
          label="Learners"
          value={set.learners}
          hint={`${set.started} started, ${set.mastered} mastered`}
        />
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="subtle"
          className="flex-1"
          onClick={onViewCases}
          iconLeft={<Layers aria-hidden className="w-4 h-4" />}
        >
          View cases
        </Button>
        <IconButton size="sm" aria-label={`Edit ${set.name}`} onClick={onEdit} icon={<Pencil />} />
        <IconButton
          size="sm"
          aria-label={`Delete ${set.name}`}
          onClick={onDelete}
          icon={<Trash2 />}
        />
      </div>
    </Card>
  );
}
