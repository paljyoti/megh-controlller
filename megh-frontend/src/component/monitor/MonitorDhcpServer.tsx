import { Panel, KeyValueGrid, RawOutput } from "./MonitorShared";
import { text, useMonitor } from "./monitorHelpers";

// Live DHCP server state from "show ip dhcp-server status" and "show ip dhcp-server leases".
// Lease rows have not been seen with real data (0 leases), so they are shown raw.
const MonitorDhcpServer = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "dhcpserver");

  return (
    <Panel title="DHCP Server" hook={hook}>
      {(d) => (
        <>
          <KeyValueGrid
            items={[
              ["Server state", text(d.status.stateLine?.replace(/^DHCP Server:\s*/i, ""))],
              ["Dynamic leases", text(d.leases.totalDynamicLeases)],
            ]}
          />
          <RawOutput title="Leases" lines={d.leases.rows} empty="The switch reports no DHCP leases" />
          <RawOutput title="Server status output" lines={d.status.output.split("\n")} empty="" />
        </>
      )}
    </Panel>
  );
};

export default MonitorDhcpServer;
