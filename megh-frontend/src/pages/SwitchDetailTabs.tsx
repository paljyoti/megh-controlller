import { useState } from "react";
import { Settings, FileBarChart, Activity, SlidersHorizontal, Wrench, Stethoscope } from "lucide-react";
import type { TelemetryData } from "../types/device";
import ConfigurationTab from "../component/config/ConfigurationTab";
import AdvancedTab from "../component/advanced/AdvancedTab";
import MaintenanceTab from "../component/maintenance/MaintenanceTab";
import DiagnosisTab from "../component/diagnosis/DiagnosisTab";
import ReportTab from "../component/ReportTab";
import MonitorTab from "../component/monitor/MonitorTab";

type DetailTabKey = "monitor" | "advanced" | "configuration" | "maintenance" | "diagnosis" | "report";

const DETAIL_TABS: { key: DetailTabKey; label: string }[] = [
  { key: "monitor", label: "Monitor" },
  { key: "configuration", label: "Configuration" },
  { key: "advanced", label: "Advanced" },
  { key: "maintenance", label: "Maintenance" },
  { key: "diagnosis", label: "Diagnosis" },
  { key: "report", label: "Report" },
];

const SwitchDetailTabs = ({
  telemetry,
  deviceId,
  uptimeSeconds: _uptimeSeconds,
}: {
  telemetry: TelemetryData | null;
  deviceId?: string;
  uptimeSeconds?: number;
}) => {
  const [activeTab, setActiveTab] = useState<DetailTabKey>("monitor");

  return (
    <div>
      <div className="flex items-center gap-6 border-b border-gray-200 dark:border-slate-700 overflow-x-auto">
        {DETAIL_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-1.5 whitespace-nowrap px-1 pb-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
              activeTab === tab.key
                ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                : "border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            }`}
          >
            {tab.key === "monitor" && <Activity size={15} />}
            {tab.key === "advanced" && <SlidersHorizontal size={15} />}
            {tab.key === "maintenance" && <Wrench size={15} />}
            {tab.key === "diagnosis" && <Stethoscope size={15} />}
            {tab.key === "configuration" && <Settings size={15} />}
            {tab.key === "report" && <FileBarChart size={15} />}
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {activeTab === "monitor" && <MonitorTab telemetry={telemetry} deviceId={deviceId} />}
        {activeTab === "advanced" && <AdvancedTab deviceId={deviceId} />}
        {activeTab === "maintenance" && <MaintenanceTab deviceId={deviceId} />}
        {activeTab === "diagnosis" && <DiagnosisTab deviceId={deviceId} />}
        {activeTab === "configuration" && <ConfigurationTab deviceId={deviceId} telemetry={telemetry} />}
        {activeTab === "report" && <ReportTab deviceId={deviceId} />}
      </div>
    </div>
  ); 
};

export default SwitchDetailTabs;
