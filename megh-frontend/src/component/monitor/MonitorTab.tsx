import { useState } from "react";
import type { TelemetryData } from "../../types/device";
import MonitorOverview from "./MonitorOverview";
import MonitorPortStatistics from "./MonitorPortStatistics";
import MonitorMacTable from "./MonitorMacTable";

// Monitor keeps only the views that have no page of their own elsewhere. The state of every other
// feature (PoE, LLDP, LoopDetect, IGMP, DHCP, QinQ, ARP, NTP, users, ...) is shown on that
// feature's own page under Configuration / Advanced / Maintenance, so nothing appears twice.
type MonitorSectionKey = "overview" | "portStats" | "macTable";

const MONITOR_SECTIONS: { key: MonitorSectionKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "portStats", label: "Port Statistics" },
  { key: "macTable", label: "MAC Table" },
];

// Monitor is read-only: its sections read live device data through
// GET /device/:id/monitor/:section (see monitorApi.ts), which runs only documented "show" commands.
const MonitorTab = ({ telemetry, deviceId }: { telemetry: TelemetryData | null; deviceId?: string }) => {
  const [section, setSection] = useState<MonitorSectionKey>("overview");

  const renderSection = () => {
    switch (section) {
      case "overview":
        return <MonitorOverview telemetry={telemetry} deviceId={deviceId} />;
      case "portStats":
        return <MonitorPortStatistics deviceId={deviceId} />;
      case "macTable":
        return <MonitorMacTable deviceId={deviceId} />;
    }
  };

  return (
    <div className="flex flex-col md:flex-row rounded-2xl border border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden">
      <div className="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700 py-2">
        {MONITOR_SECTIONS.map((s) => (
          <button
            key={s.key}
            onClick={() => setSection(s.key)}
            className={`w-full text-left px-4 py-2.5 text-sm border-l-2 transition-colors ${
              section === s.key
                ? "border-blue-600 text-blue-600 bg-blue-50 dark:border-blue-400 dark:text-blue-400 dark:bg-blue-900/20 font-medium"
                : "border-transparent text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/50"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="flex-1 p-5 min-w-0">{renderSection()}</div>
    </div>
  );
};

export default MonitorTab;
