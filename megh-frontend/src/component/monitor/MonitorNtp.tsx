import { Panel, DataTable, KeyValueGrid } from "./MonitorShared";
import { text, useMonitor } from "./monitorHelpers";

const TALLY: Record<string, string> = { "*": "Selected (synced)", "+": "Candidate", "#": "Selected (distant)", o: "PPS peer", x: "Falseticker", ".": "Excess" };

// Live NTP state from "show ntp status" (peer table) and "show clock".
const MonitorNtp = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "ntp");

  return (
    <Panel title="NTP State" hook={hook}>
      {(d) => (
        <>
          <KeyValueGrid items={[["Device clock", text(d.clock)]]} />
          <DataTable
            headers={["Server", "State", "Ref ID", "Stratum", "Type", "When (s)", "Poll (s)", "Reach", "Delay (ms)", "Offset (ms)", "Jitter (ms)"]}
            rows={d.peers.map((p) => [
              p.remote, p.tally ? (TALLY[p.tally] ?? p.tally) : "Not selected", p.refId, p.stratum, p.type,
              p.whenSec, p.pollSec, p.reach, p.delayMs, p.offsetMs, p.jitterMs,
            ])}
            empty="The switch reports no NTP servers"
          />
        </>
      )}
    </Panel>
  );
};

export default MonitorNtp;
