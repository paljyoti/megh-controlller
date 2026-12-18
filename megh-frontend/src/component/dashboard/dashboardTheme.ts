// One colour per meaning, shared by every dashboard widget (cards, charts, map, pies).
// Blue is the app's primary colour (sidebar highlight, buttons) and is used for devices.
export const DASH_COLORS = {
  primary: "#3b82f6", // devices / organization bars
  online: "#22c55e",
  offline: "#ef4444",
  unknown: "#6b7280",
  alarmActive: "#f59e0b",
  alarmInactive: "#94a3b8",
} as const;

export const chartTooltipStyle = (isDark: boolean) => ({
  fontSize: 12,
  borderRadius: 8,
  background: isDark ? "#1e293b" : "#ffffff",
  border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`,
  color: isDark ? "#e2e8f0" : "#334155",
});
