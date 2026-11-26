import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { TelemetryData } from "../../types/device";
import VlanConfiguration from "./VlanConfiguration";
import PortSecurityConfiguration from "./PortSecurityConfiguration";
import LinkAggregationConfiguration from "./LinkAggregationConfiguration";
import PoEConfiguration from "./PoEConfiguration";
import LoopDetectionConfiguration from "./LoopDetectionConfiguration";
import STPConfiguration from "./STPConfiguration";
import PortMirroringConfiguration from "./PortMirroringConfiguration";
import ERPSConfiguration from "./ERPSConfiguration";
import IpSourceGuardConfiguration from "./IpSourceGuardConfiguration";
import Dot1xConfiguration from "./Dot1xConfiguration";
import MacAuthConfiguration from "./MacAuthConfiguration";
import RadiusConfiguration from "./RadiusConfiguration";
import PortExtensionConfiguration from "./PortExtensionConfiguration";
import PortViolationConfiguration from "./PortViolationConfiguration";
import DnsConfiguration from "./DnsConfiguration";
import PortBackupLinkConfiguration from "./PortBackupLinkConfiguration";
import TimeRangeConfiguration from "./TimeRangeConfiguration";
import PortInfoTab from "../PortInfoTab";

// Configuration menu, same order and grouping as the switch's own web UI:
//   VLAN · Port (6) · Spanning Tree · ERPS · PoE · LoopDetect · DNS · Security (5) · Time Range
// DHCP, Route Config, L3 Interface and System are not listed here any more: they live under
// Advanced (Static Route, DHCP Server) and Maintenance (System / IP / Time), so no feature shows twice.
type Item = { key: string; label: string };
type Entry = Item | { group: string; label: string; items: Item[] };

const ENTRIES: Entry[] = [
  { key: "vlan", label: "VLAN" },
  {
    group: "port", label: "Port",
    items: [
      { key: "portConfig", label: "Port Configuration" },
      { key: "portExtension", label: "Port Extension" },
      { key: "portMirroring", label: "Port Mirroring" },
      { key: "portAggregation", label: "Port Aggregation" },
      { key: "portViolation", label: "Port Violation" },
      { key: "portBackupLink", label: "Port BackupLink" },
    ],
  },
  { key: "stp", label: "Spanning Tree" },
  { key: "erps", label: "ERPS" },
  { key: "poe", label: "PoE" },
  { key: "loopDetect", label: "LoopDetect" },
  { key: "dns", label: "DNS" },
  {
    group: "security", label: "Security",
    items: [
      { key: "portSecurity", label: "Port Security" },
      { key: "ipSourceGuard", label: "IP Source Guard" },
      { key: "dot1x", label: "Dot1X" },
      { key: "macAuth", label: "MAC Auth" },
      { key: "radius", label: "RADIUS" },
    ],
  },
  { key: "timeRange", label: "Time Range" },
];

const ALL_ITEMS: Item[] = ENTRIES.flatMap((e) => ("group" in e ? e.items : [e]));
const activeCls = "border-blue-600 text-blue-600 bg-blue-50 dark:border-blue-400 dark:text-blue-400 dark:bg-blue-900/20 font-medium";
const idleCls = "border-transparent text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/50";

const ConfigurationTab = ({ deviceId, telemetry }: { deviceId?: string; telemetry?: TelemetryData | null }) => {
  const [active, setActive] = useState("vlan");
  // Only one group is open at a time (accordion), like the switch's own menu.
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const content = () => {
    switch (active) {
      case "vlan": return <VlanConfiguration deviceId={deviceId} />;
      case "portConfig": return <PortInfoTab telemetry={telemetry ?? null} deviceId={deviceId} />;
      case "portExtension": return <PortExtensionConfiguration deviceId={deviceId} />;
      case "portMirroring": return <PortMirroringConfiguration deviceId={deviceId} />;
      case "portAggregation": return <LinkAggregationConfiguration deviceId={deviceId} />;
      case "portViolation": return <PortViolationConfiguration deviceId={deviceId} />;
      case "portBackupLink": return <PortBackupLinkConfiguration deviceId={deviceId} />;
      case "timeRange": return <TimeRangeConfiguration deviceId={deviceId} />;
      case "stp": return <STPConfiguration deviceId={deviceId} />;
      case "erps": return <ERPSConfiguration deviceId={deviceId} />;
      case "poe": return <PoEConfiguration deviceId={deviceId} />;
      case "loopDetect": return <LoopDetectionConfiguration deviceId={deviceId} />;
      case "dns": return <DnsConfiguration deviceId={deviceId} />;
      case "portSecurity": return <PortSecurityConfiguration deviceId={deviceId} />;
      case "ipSourceGuard": return <IpSourceGuardConfiguration deviceId={deviceId} />;
      case "dot1x": return <Dot1xConfiguration deviceId={deviceId} />;
      case "macAuth": return <MacAuthConfiguration deviceId={deviceId} />;
      case "radius": return <RadiusConfiguration deviceId={deviceId} />;
      default:
        // Time Range: its CLI is not fully known yet.
        return (
          <div className="flex items-center justify-center h-48">
            <p className="text-gray-400 dark:text-gray-500 text-sm">
              {ALL_ITEMS.find((i) => i.key === active)?.label} — Coming soon
            </p>
          </div>
        );
    }
  };

  return (
    <div className="flex flex-col md:flex-row rounded-2xl border border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden">
      <div className="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700 py-2">
        {ENTRIES.map((e) =>
          "group" in e ? (
            <div key={e.group}>
              <button
                onClick={() => setOpenGroup((g) => (g === e.group ? null : e.group))}
                className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/50"
              >
                {e.label}
                {openGroup === e.group ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              {openGroup === e.group &&
                e.items.map((i) => (
                  <button
                    key={i.key}
                    onClick={() => setActive(i.key)}
                    className={`w-full text-left pl-8 pr-4 py-2 text-sm border-l-2 transition-colors ${active === i.key ? activeCls : idleCls}`}
                  >
                    {i.label}
                  </button>
                ))}
            </div>
          ) : (
            <button
              key={e.key}
              onClick={() => { setActive(e.key); setOpenGroup(null); }}
              className={`w-full text-left px-4 py-2.5 text-sm border-l-2 transition-colors ${active === e.key ? activeCls : idleCls}`}
            >
              {e.label}
            </button>
          )
        )}
      </div>
      <div className="flex-1 p-5 min-w-0">{content()}</div>
    </div>
  );
};

export default ConfigurationTab;
