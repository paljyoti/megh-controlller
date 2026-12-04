import { Panel, KeyValueGrid, RawOutput } from "./MonitorShared";
import { onOff, text, useMonitor } from "./monitorHelpers";

// Live DHCP snooping state from "show ip dhcp snooping". The per-interface trust table had no rows
// on the lab switch, so it is shown raw.
const MonitorDhcpSnooping = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "dhcpsnooping");

  return (
    <Panel title="DHCP Snooping" hook={hook}>
      {(d) => (
        <>
          <KeyValueGrid
            items={[
              ["DHCP snooping", onOff(d.global.enabled)],
              ["Snooping disabled on VLANs", d.global.vlanDisabledList ?? "None"],
              ["Verify MAC address", onOff(d.global.verifyMac)],
              ["Verify giaddr", onOff(d.global.verifyGiaddr)],
              ["Option 82", text(d.global.option82)],
              ["Database write delay", text(d.global.databaseWriteDelay)],
            ]}
          />
          <RawOutput title="Interface trust table" lines={d.interfaceLines} empty="The switch reports no interface entries" />
        </>
      )}
    </Panel>
  );
};

export default MonitorDhcpSnooping;
