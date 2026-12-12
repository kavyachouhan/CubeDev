/** Theme tokens for recharts axes and tooltips. Spread onto the component. */
export const CHART_AXIS = {
  stroke: "var(--border)",
  tick: { fill: "var(--text-muted)", fontSize: 12 },
  tickLine: false,
} as const;

export const CHART_TOOLTIP = {
  contentStyle: {
    background: "var(--surface-elevated)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-control)",
    color: "var(--text-primary)",
    fontSize: 12,
  },
  itemStyle: { color: "var(--text-primary)" },
  labelStyle: { color: "var(--text-secondary)" },
  isAnimationActive: false,
} as const;
