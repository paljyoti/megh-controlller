import { Panel, RawOutput } from "./MonitorShared";
import { useMonitor } from "./monitorHelpers";

// "show igmp snooping groups" / "show igmp snooping mrouter vlan1". Row format with real data has
// not been seen (both printed nothing on the lab switch), so output is shown raw. These commands
// do not report whether IGMP snooping is enabled, and mrouter is only queried for VLAN 1.
const MonitorIgmp = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "igmp");

  return (
    <Panel
      title="IGMP Snooping"
      hook={hook}
      note="Empty output means the switch reports no multicast groups / router ports. It does not show whether IGMP snooping is enabled, and router ports are queried for VLAN 1 only."
    >
      {(d) => (
        <>
          <RawOutput title="Multicast groups" lines={d.groupLines} empty="The switch reports no IGMP snooping groups" />
          <RawOutput title="Multicast router ports (VLAN 1)" lines={d.mrouterLines} empty="The switch reports no multicast router ports on VLAN 1" />
        </>
      )}
    </Panel>
  );
};

export default MonitorIgmp;
