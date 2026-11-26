import { useState } from "react";
import { CableDetectPage, CollectionPage, NetworkUtilityPage, TransceiverPage } from "./DiagnosisPages";

// Diagnosis tab: Network Utility, Transceiver Information, One-click Collection, Cable Detect.
const ITEMS = [
  { key: "network", label: "Network Utility" },
  { key: "transceiver", label: "Transceiver Information" },
  { key: "collect", label: "One-click Collection" },
  { key: "cable", label: "Cable Detect" },
];

const DiagnosisTab = ({ deviceId }: { deviceId?: string }) => {
  const [active, setActive] = useState("network");
  const label = ITEMS.find((i) => i.key === active)?.label ?? "";
  const content = () => {
    if (active === "network") return <NetworkUtilityPage deviceId={deviceId} />;
    if (active === "transceiver") return <TransceiverPage deviceId={deviceId} />;
    if (active === "collect") return <CollectionPage deviceId={deviceId} />;
    if (active === "cable") return <CableDetectPage deviceId={deviceId} />;
    return (
      <div className="flex items-center justify-center h-48">
        <p className="text-gray-400 dark:text-gray-500 text-sm">{label} — Coming soon</p>
      </div>
    );
  };
  return (
    <div className="flex flex-col md:flex-row rounded-2xl border border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden">
      <div className="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700 py-2">
        {ITEMS.map((i) => (
          <button
            key={i.key}
            onClick={() => setActive(i.key)}
            className={`w-full text-left px-4 py-2.5 text-sm border-l-2 transition-colors ${
              active === i.key
                ? "border-blue-600 text-blue-600 bg-blue-50 dark:border-blue-400 dark:text-blue-400 dark:bg-blue-900/20 font-medium"
                : "border-transparent text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/50"
            }`}
          >
            {i.label}
          </button>
        ))}
      </div>
      <div className="flex-1 p-5 min-w-0">{content()}</div>
    </div>
  );
};

export default DiagnosisTab;
