"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, Flame, Target, TrendingUp } from "lucide-react";
import {
  ACTIVITY_PERIODS,
  buildActivityGrid,
  formatActivityDate,
  type ActivityDay,
  type ActivityPeriod,
  type ActivityPoint,
} from "@/lib/activity-grid";
import { cx } from "@/lib/cx";
import { CollapsibleCard, useCollapsed } from "./Card";
import { SegmentedControl } from "./SegmentedControl";
import { StatTile } from "./StatTile";

const LEVEL_CLASS = [
  "bg-(--surface) border-(--border)",
  "bg-(--primary)/20 border-(--primary)/25",
  "bg-(--primary)/40 border-(--primary)/45",
  "bg-(--primary)/60 border-(--primary)/65",
  "bg-(--primary)/80 border-(--primary)/85",
  "bg-(--primary) border-(--primary)",
];

const LEVEL_LABEL = [
  "No activity",
  "Low activity",
  "Moderate activity",
  "Good activity",
  "High activity",
  "Intense activity",
];

const WEEKDAY_LABELS = ["", "M", "", "W", "", "F", ""];
const PERIODS = Object.keys(ACTIVITY_PERIODS) as ActivityPeriod[];

const days = (n: number) => (n === 1 ? "day" : "days");

export interface ActivityHeatmapProps {
  title: string;
  data: ActivityPoint[];
  /** The viewer's current calendar date, YYYY-MM-DD. */
  today: string;
  /** What is being counted, e.g. `{ one: "solve", many: "solves" }`. */
  unit: { one: string; many: string };
  /** localStorage key that remembers whether the card is open. */
  storageKey: string;
}

/**
 * Activity per day over up to a year: totals, streaks and a week-by-week grid.
 * The only heatmap in the app, so practice of any kind reads the same way.
 */
export function ActivityHeatmap({ title, data, today, unit, storageKey }: ActivityHeatmapProps) {
  const { open, onOpenChange } = useCollapsed(storageKey, true);
  const [period, setPeriod] = useState<ActivityPeriod>("1 year");
  const [hovered, setHovered] = useState<ActivityDay | null>(null);
  const [pinned, setPinned] = useState<ActivityDay | null>(null);
  const [anchor, setAnchor] = useState({ x: 0, y: 0 });
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useMemo(() => buildActivityGrid(data, today, period), [data, today, period]);
  const active = hovered ?? pinned;

  // The latest weeks matter most, and on a phone they start off-screen.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [period, open]);

  useEffect(() => {
    if (!pinned) return;
    const close = (event: MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest("[data-heatmap-cell]")) {
        setPinned(null);
      }
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [pinned]);

  const placeTooltip = (cell: HTMLElement) => {
    if (!panel.current) return;
    const box = panel.current.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    // Keeps the centred tooltip inside the panel at either end of the year.
    const margin = Math.min(104, box.width / 2);
    const x = rect.left - box.left + rect.width / 2;
    setAnchor({
      x: Math.min(box.width - margin, Math.max(margin, x)),
      y: rect.top - box.top - 8,
    });
  };

  return (
    <CollapsibleCard
      title={title}
      open={open}
      onOpenChange={onOpenChange}
      variant="static"
      stackActions
      actions={
        open ? (
          <SegmentedControl
            aria-label="Activity period"
            size="sm"
            fullWidth="mobile"
            value={period}
            onChange={setPeriod}
            options={PERIODS.map((value) => ({ value, label: value }))}
          />
        ) : undefined
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          <StatTile
            mobileLayout="row"
            label={`Total ${unit.many}`}
            icon={<Target />}
            mono={false}
            value={grid.total.toLocaleString()}
          />
          <StatTile
            mobileLayout="row"
            label="Active Days"
            icon={<Calendar />}
            mono={false}
            value={
              <>
                {grid.activeDays}
                <span className="text-sm text-(--text-muted) font-normal">
                  {" "}
                  / {grid.periodDays}
                </span>
              </>
            }
          />
          <StatTile
            mobileLayout="row"
            label="Current Streak"
            icon={<Flame />}
            mono={false}
            value={
              <>
                {grid.currentStreak}
                <span className="text-sm text-(--text-muted) font-normal">
                  {" "}
                  {days(grid.currentStreak)}
                </span>
              </>
            }
          />
          <StatTile
            mobileLayout="row"
            label="Daily Average"
            icon={<TrendingUp />}
            mono={false}
            value={grid.averagePerDay.toFixed(1)}
          />
        </div>

        <div
          ref={panel}
          className="relative bg-(--surface-elevated) rounded-(--radius-panel) p-3 sm:p-6 border border-(--border)"
        >
          <div
            ref={scroller}
            className="overflow-x-auto"
            onScroll={() => {
              setHovered(null);
              setPinned(null);
            }}
          >
            <div
              role="img"
              aria-label={`${title}: ${grid.total} ${grid.total === 1 ? unit.one : unit.many} on ${grid.activeDays} ${days(grid.activeDays)} in the last ${period}`}
              className="inline-flex gap-1 p-1"
            >
              <div className="flex flex-col gap-1 mr-2 pt-6" aria-hidden>
                {WEEKDAY_LABELS.map((label, index) => (
                  <span
                    key={index}
                    className="w-4 h-3 flex items-center justify-center text-xs font-medium text-(--text-muted)"
                  >
                    {label}
                  </span>
                ))}
              </div>
              {grid.weeks.map((week) => (
                <div key={week.key} className="flex flex-col gap-1">
                  <span className="w-3 h-5 text-xs font-medium text-(--text-muted) whitespace-nowrap">
                    {week.monthStart && formatActivityDate(week.key, { month: "short" })}
                  </span>
                  {week.days.map((day, index) =>
                    day ? (
                      <div
                        key={day.date}
                        data-heatmap-cell
                        onMouseEnter={(event) => {
                          setHovered(day);
                          placeTooltip(event.currentTarget);
                        }}
                        onMouseLeave={() => setHovered(null)}
                        onClick={(event) => {
                          setPinned(pinned?.date === day.date ? null : day);
                          placeTooltip(event.currentTarget);
                        }}
                        className={cx(
                          "relative w-3 h-3 rounded-(--radius-badge) border cursor-pointer transition-transform duration-(--duration-fast)",
                          LEVEL_CLASS[day.level],
                          active?.date === day.date &&
                            "ring-2 ring-(--primary)/50 scale-110 z-10",
                        )}
                      >
                        {day.date === today && (
                          <span className="absolute -inset-0.5 rounded-(--radius-badge) border-2 border-(--text-primary)" />
                        )}
                      </div>
                    ) : (
                      <div key={index} className="w-3 h-3" />
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mt-4 pt-3 sm:pt-4 border-t border-(--border) gap-3">
            <div className="flex items-center gap-2 text-xs text-(--text-muted)" aria-hidden>
              <span>Less</span>
              <div className="flex items-center gap-1">
                {LEVEL_CLASS.map((className) => (
                  <div
                    key={className}
                    className={cx("w-3 h-3 rounded-(--radius-badge) border", className)}
                  />
                ))}
              </div>
              <span>More</span>
            </div>
            <div className="text-xs text-(--text-muted)">
              Longest streak:{" "}
              <span className="font-medium text-(--text-primary)">
                {grid.longestStreak} {days(grid.longestStreak)}
              </span>
            </div>
          </div>

          {active && (
            <div
              role="tooltip"
              className="absolute popover-panel p-3 z-(--z-dropdown) pointer-events-none w-52 font-inter -translate-x-1/2 -translate-y-full"
              style={{ left: anchor.x, top: anchor.y }}
            >
              <div className="text-sm font-medium text-(--text-primary)">
                {formatActivityDate(active.date, {
                  weekday: "long",
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </div>
              <div className="text-xs text-(--text-secondary) mt-1">
                {active.count} {active.count === 1 ? unit.one : unit.many} •{" "}
                {LEVEL_LABEL[active.level]}
              </div>
              {pinned && <div className="text-xs text-(--text-muted) mt-1">Tap to close</div>}
            </div>
          )}
        </div>
      </div>
    </CollapsibleCard>
  );
}
