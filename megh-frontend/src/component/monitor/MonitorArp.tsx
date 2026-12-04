import { Panel, DataTable, RawOutput } from "./MonitorShared";
import { useMonitor } from "./monitorHelpers";

// Live ARP table ("show arp") and IPv6 neighbours ("show ipv6 neighbors"). IPv6 rows have never
// been seen with real data, so they are shown raw rather than parsed into guessed columns.
const MonitorArp = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "arp");

  return (
    <Panel title="ARP/Neighbor" hook={hook}>
      {(d) => (
        <>
          <DataTable
            headers={["IP address", "MAC address", "Interface", "Type"]}
            rows={d.arp.map((e) => [e.ip, e.mac, e.interface, e.type])}
            empty="The ARP table is empty"
          />
          <RawOutput title="IPv6 neighbors" lines={d.ipv6Lines} empty="The IPv6 neighbor table is empty" />
        </>
      )}
    </Panel>
  );
};

export default MonitorArp;
