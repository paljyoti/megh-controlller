import { Panel, DataTable, KeyValueGrid } from "./MonitorShared";
import { onOff, text, useMonitor } from "./monitorHelpers";

// Loop Protection = STP (live, "show spanning-tree") and ERPS. ERPS is kept separate from STP and
// from LoopDetect. It cannot be read: "show erps ring <id>" needs a ring id and no documented
// command lists the configured rings.
const MonitorLoopProtection = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "loopprotection");

  return (
    <div className="space-y-6">
      <Panel title="Loop Protection - STP" hook={hook}>
        {(d) => (
          <>
            <KeyValueGrid
              items={[
                ["Spanning tree", onOff(d.global.enabled)],
                ["Bridge state", text(d.global.bridgeState)],
                ["Bridge priority", text(d.global.bridgePriority)],
                ["Bridge ID", text(d.global.bridgeId)],
                ["Root ID", text(d.global.rootId)],
                ["Root path cost", text(d.global.rootPathCost)],
                ["Root port", text(d.global.rootPort)],
                ["Topology changes", text(d.global.topologyChanges)],
                ["Hello time (s)", text(d.global.helloTime)],
                ["Forward delay (s)", text(d.global.forwardDelay)],
                ["Max age (s)", text(d.global.maxAge)],
                ["Tx hold count", text(d.global.txHoldCount)],
              ]}
            />
            <DataTable
              headers={["Port", "Role", "State", "Port ID", "Priority", "Path cost", "Forward transitions"]}
              rows={d.ports.map((p) => [p.name, text(p.role), text(p.state), text(p.portId), text(p.priority), text(p.pathCost), text(p.forwardTransitions)])}
              empty="The switch reported no spanning-tree ports"
            />
          </>
        )}
      </Panel>

      <section className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-4 text-sm text-gray-600 dark:text-gray-300">
        <div className="font-medium text-amber-600 dark:text-amber-400">ERPS - Blocked</div>
        <p className="mt-1 text-xs">
          Documented command: <span className="font-mono">show erps ring &lt;id&gt;</span> / <span className="font-mono">show erps instance &lt;id&gt;</span>.
          These require a ring/instance id and no documented command lists the configured rings, so ERPS state cannot be
          read without guessing ids.
        </p>
      </section>
    </div>
  );
};

export default MonitorLoopProtection;
