import { Panel, DataTable } from "./MonitorShared";
import { bytes, count, bitsPerSec, text, useMonitor } from "./monitorHelpers";

// Live per-port statistics from the switch's own CLI ("show interface brief", "show interface
// counters", "show interface counters rate"), parsed by the backend.
const MonitorPortStatistics = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "ports");

  return (
    <Panel title="Port Statistics" hook={hook}>
      {(d) => (
        <>
          <DataTable
            headers={[
              "Port", "Link", "Speed", "Duplex", "RX Bytes", "TX Bytes", "RX Packets", "TX Packets",
              "Error Packets", "RX Load", "TX Load", "RX pps", "TX pps",
            ]}
            rows={d.ports.map((p) => [
              p.port,
              text(p.status),
              text(p.speed),
              text(p.duplex),
              bytes(p.counters?.octetsRx),
              bytes(p.counters?.octetsTx),
              count(p.counters?.packetsRx),
              count(p.counters?.packetsTx),
              count(p.counters?.packetsErr),
              bitsPerSec(p.rate?.inBitsPerSec),
              bitsPerSec(p.rate?.outBitsPerSec),
              count(p.rate?.inPacketsPerSec),
              count(p.rate?.outPacketsPerSec),
            ])}
            empty="The switch reported no physical ports"
          />
          <div className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-4 text-xs text-gray-500 dark:text-gray-400">
            <div className="font-medium text-amber-600 dark:text-amber-400">Not available from this switch</div>
            <p className="mt-1">
              CRC errors, oversize/undersize packets, collisions and late collisions are not shown: the documented
              per-port counter commands are rejected by this firmware, and the aggregate counters above do not break
              errors down. "Speed" and "Duplex" are N/A while a link is down. "Error Packets" is the switch's total
              error-packet counter. Load is the switch's current rate in bits per second.
            </p>
          </div>
        </>
      )}
    </Panel>
  );
};

export default MonitorPortStatistics;
