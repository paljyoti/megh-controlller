import { Building2, MapPin, Server, Wifi, WifiOff, HelpCircle, Database, type LucideIcon } from "lucide-react";
import { neighborKpiLabel, type KpiScope } from "./hierarchyModel";

// The seven numbers at the top of the Topology page, for the organization / location that is
// currently selected (or the whole visible network).

const Tile = ({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  hint?: string;
  tone: string;
  testId: string;
}) => (
  <div
    data-kpi={testId}
    className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 flex items-start gap-3"
  >
    <div className={`p-2 rounded-lg ${tone}`}>
      <Icon size={18} />
    </div>
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide leading-tight text-gray-500 dark:text-gray-400">{label}</p>
      <p className="text-2xl font-semibold text-gray-800 dark:text-gray-100 leading-tight" data-value>
        {value.toLocaleString()}
      </p>
      {hint && <p className="text-[11px] leading-tight text-gray-400 dark:text-gray-500">{hint}</p>}
    </div>
  </div>
);

const TopologyKpis = ({ scope, role, compact = false, lldpLinks = null }: { scope: KpiScope; role: string; compact?: boolean; lldpLinks?: number | null }) => {
  const c = scope.counts;
  // One line of numbers, for the topology page where the graph needs the room.
  if (compact) {
    const dot = (c: string) => <span className={`w-2 h-2 rounded-full ${c}`} />;
    const items: [string, string, number | null, React.ReactNode][] = [
      ["switches", "Switches", c.switches, dot("bg-blue-500")],
      ["online", "Online", c.online, dot("bg-green-500")],
      ["offline", "Offline", c.offline, dot("bg-red-500")],
      ["links", "LLDP links", lldpLinks, <span className="w-3 h-0.5 bg-blue-500" />],
      ["macs", "Learned MAC entries", c.learnedMacEntries, dot("bg-slate-400")],
      ["neighbors", neighborKpiLabel(role), c.unknownNeighbors, dot("bg-amber-500")],
    ];
    return (
      <div className="flex flex-wrap items-center gap-2" data-kpi-strip title={`Showing: ${scope.label}`}>
        {items.map(([id, label, value, mark]) => (
          <span key={id} data-kpi={id} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-gray-500 dark:text-gray-400">
            {mark}
            {label}
            <span className="font-semibold text-sm text-gray-800 dark:text-gray-100" data-value>
              {value === null ? "—" : value.toLocaleString()}
            </span>
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Showing: <span className="font-medium text-gray-700 dark:text-gray-200">{scope.label}</span>
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 2xl:grid-cols-7 gap-3">
        <Tile testId="organizations" icon={Building2} label="Organizations" value={scope.organizations} tone="bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400" />
        <Tile testId="locations" icon={MapPin} label="Locations" value={scope.locations} hint="grouped by PIN code" tone="bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400" />
        <Tile testId="switches" icon={Server} label="Switches" value={c.switches} hint={c.unknownStatus > 0 ? `${c.unknownStatus} with unknown status` : undefined} tone="bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400" />
        <Tile testId="online" icon={Wifi} label="Online" value={c.online} tone="bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400" />
        <Tile testId="offline" icon={WifiOff} label="Offline" value={c.offline} tone="bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400" />
        <Tile testId="neighbors" icon={HelpCircle} label={neighborKpiLabel(role)} value={c.unknownNeighbors} hint="seen over LLDP" tone="bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400" />
        <Tile testId="macs" icon={Database} label="Learned MAC entries" value={c.learnedMacEntries} hint="counted per switch" tone="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300" />
      </div>
    </div>
  );
};

export default TopologyKpis;
