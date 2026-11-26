import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import RouteConfigConfiguration from "../config/RouteConfigConfiguration";
import DHCPConfiguration from "../config/DHCPConfiguration";
import { AclPage, ArpPage, ArpSpoofingPage, DhcpRelayPage, DosPage, QosPage } from "./Layer3SecPages";
import { DhcpSnoopingPage, IgmpPage, LldpPage, MacPage, QinqPage, VoiceVlanPage } from "./Layer2Pages";

// Advanced tab: Layer 2 / Layer 3 / Security groups, each with its feature pages.
// Static Route and DHCP Server reuse the pages that already exist under Configuration.
type Item = { key: string; label: string };
const GROUPS: { key: string; label: string; items: Item[] }[] = [
  {
    key: "l2", label: "Layer 2",
    items: [
      { key: "voiceVlan", label: "Voice VLAN" }, { key: "lldp", label: "LLDP Configuration" },
      { key: "igmp", label: "IGMP Snooping" }, { key: "mac", label: "MAC Configuration" },
      { key: "dhcpSnooping", label: "DHCP Snooping" }, { key: "qinq", label: "QinQ Configuration" },
    ],
  },
  {
    key: "l3", label: "Layer 3",
    items: [
      { key: "arp", label: "ARP/Neighbor" }, { key: "staticRoute", label: "Static Route" },
      { key: "dhcpRelay", label: "DHCP Relay" }, { key: "dhcpServer", label: "DHCP Server" },
    ],
  },
  {
    key: "sec", label: "Security",
    items: [
      { key: "acl", label: "ACL Configuration" }, { key: "qos", label: "QoS Configuration" },
      { key: "dos", label: "DoS Configuration" }, { key: "arpSpoofing", label: "ARP Spoofing" },
    ],
  },
];

const AdvancedTab = ({ deviceId }: { deviceId?: string }) => {
  const [open, setOpen] = useState<Record<string, boolean>>({ l2: true });
  const [active, setActive] = useState("lldp");
  const label = GROUPS.flatMap((g) => g.items).find((i) => i.key === active)?.label ?? "";

  const content = () => {
    switch (active) {
      case "voiceVlan": return <VoiceVlanPage deviceId={deviceId} />;
      case "lldp": return <LldpPage deviceId={deviceId} />;
      case "igmp": return <IgmpPage deviceId={deviceId} />;
      case "mac": return <MacPage deviceId={deviceId} />;
      case "dhcpSnooping": return <DhcpSnoopingPage deviceId={deviceId} />;
      case "qinq": return <QinqPage deviceId={deviceId} />;
      case "arp": return <ArpPage deviceId={deviceId} />;
      case "dhcpRelay": return <DhcpRelayPage deviceId={deviceId} />;
      case "acl": return <AclPage deviceId={deviceId} />;
      case "qos": return <QosPage deviceId={deviceId} />;
      case "dos": return <DosPage deviceId={deviceId} />;
      case "arpSpoofing": return <ArpSpoofingPage deviceId={deviceId} />;
      case "staticRoute": return <RouteConfigConfiguration deviceId={deviceId} />;
      case "dhcpServer": return <DHCPConfiguration deviceId={deviceId} />;
      default:
        return (
          <div className="flex items-center justify-center h-48">
            <p className="text-gray-400 dark:text-gray-500 text-sm">{label} — Coming soon</p>
          </div>
        );
    }
  };

  return (
    <div className="flex flex-col md:flex-row rounded-2xl border border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden">
      <div className="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700 py-2">
        {GROUPS.map((g) => (
          <div key={g.key}>
            <button
              onClick={() => setOpen((c) => ({ ...c, [g.key]: !c[g.key] }))}
              className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700/50"
            >
              {g.label}
              {open[g.key] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {open[g.key] &&
              g.items.map((i) => (
                <button
                  key={i.key}
                  onClick={() => setActive(i.key)}
                  className={`w-full text-left pl-8 pr-4 py-2 text-sm border-l-2 transition-colors ${
                    active === i.key
                      ? "border-blue-600 text-blue-600 bg-blue-50 dark:border-blue-400 dark:text-blue-400 dark:bg-blue-900/20 font-medium"
                      : "border-transparent text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/50"
                  }`}
                >
                  {i.label}
                </button>
              ))}
          </div>
        ))}
      </div>
      <div className="flex-1 p-5 min-w-0">{content()}</div>
    </div>
  );
};

export default AdvancedTab;
