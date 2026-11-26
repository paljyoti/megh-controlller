import { useState } from "react";
import SystemConfiguration from "../config/SystemConfiguration";
import L3Interface from "../config/L3Interface";
import { FilesPage, SnmpPage, SyslogPage, UsersPage } from "./MaintenancePages";

// Maintenance tab. System Configuration, Time Management and IP Management reuse the existing
// System page (split by section) and the existing L3 Interface page.
const ITEMS = [
  { key: "system", label: "System Configuration" },
  { key: "ip", label: "IP Management" },
  { key: "file", label: "File Management" },
  { key: "user", label: "User Management" },
  { key: "time", label: "Time Management" },
  { key: "snmp", label: "SNMP" },
  { key: "syslog", label: "Syslog Server" },
];

const MaintenanceTab = ({ deviceId }: { deviceId?: string }) => {
  const [active, setActive] = useState("system");
  const content = () => {
    switch (active) {
      // The existing System page, shown in three parts so each feature appears once.
      case "system": return <SystemConfiguration deviceId={deviceId} sections={["identity", "access", "reboot"]} />;
      case "time": return <SystemConfiguration deviceId={deviceId} sections={["time"]} />;
      case "ip":
        return (
          <div className="space-y-8">
            <SystemConfiguration deviceId={deviceId} sections={["mgmtIp"]} />
            <L3Interface deviceId={deviceId} />
          </div>
        );
      case "file": return <FilesPage deviceId={deviceId} />;
      case "user": return <UsersPage deviceId={deviceId} />;
      case "snmp": return <SnmpPage deviceId={deviceId} />;
      default: return <SyslogPage deviceId={deviceId} />;
    }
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

export default MaintenanceTab;
