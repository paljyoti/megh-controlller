import { Panel, DataTable, RawOutput } from "./MonitorShared";
import { text, useMonitor } from "./monitorHelpers";

// Live LLDP neighbours from "show lldp neighbors" (same command and parser the topology poller uses).
const MonitorLldpState = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "lldp");

  return (
    <Panel title="LLDP State" hook={hook}>
      {(d) => (
        <>
          <DataTable
            headers={["Local port", "Neighbor chassis", "System name", "Neighbor port", "Mgmt IP", "TTL (s)", "Description"]}
            rows={d.neighbors.map((n) => [
              n.localPort, text(n.remoteChassisId), text(n.remoteSystemName), text(n.remotePort),
              text(n.remoteMgmtIp), text(n.ttlSeconds), text(n.remoteDescription),
            ])}
            empty={d.unrecognizedOutput ? "Device output could not be parsed (see below)" : "The switch reports no LLDP neighbors"}
          />
          {d.unrecognizedOutput && (
            <RawOutput title="LLDP output" lines={d.unrecognizedOutput.split("\n")} empty="" />
          )}
        </>
      )}
    </Panel>
  );
};

export default MonitorLldpState;
