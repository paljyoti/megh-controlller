export type WidgetType =
  | "deviceSummary"
  | "alarmSummary"
  | "recentAlarms"
  | "networkTraffic"
  | "deviceHealth"
  | "recentEvents"
  | "hostStatistics";

export interface WidgetInstance {
  id: string;
  type: WidgetType;
  deviceId?: string;
  layout: { x: number; y: number; w: number; h: number };
}

export interface CatalogEntry {
  type: WidgetType;
  label: string;
  defaultSize: { w: number; h: number };
  needsDevice?: boolean;
}

export const WIDGET_CATALOG: CatalogEntry[] = [
  { type: "deviceSummary", label: "Device Summary", defaultSize: { w: 3, h: 2 } },
  { type: "alarmSummary", label: "Alarm Summary", defaultSize: { w: 3, h: 2 } },
  { type: "deviceHealth", label: "Device Health", defaultSize: { w: 4, h: 4 } },
  { type: "networkTraffic", label: "Network Traffic", defaultSize: { w: 8, h: 4 } },
  { type: "recentAlarms", label: "Recent Alarms (Host Problems)", defaultSize: { w: 6, h: 5 } },
  { type: "recentEvents", label: "Recent Events", defaultSize: { w: 6, h: 5 }, needsDevice: true },
  { type: "hostStatistics", label: "Host Statistics", defaultSize: { w: 4, h: 3 }, needsDevice: true },
];

export const catalogLabel = (type: WidgetType) =>
  WIDGET_CATALOG.find((c) => c.type === type)?.label ?? type;
