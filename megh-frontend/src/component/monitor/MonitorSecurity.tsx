import { Panel, DataTable, KeyValueGrid, RawOutput } from "./MonitorShared";
import { NA, onOff, text, useMonitor } from "./monitorHelpers";

// Live security state: port security ("show port-security brief"), 802.1X / MAC authentication
// ("show dot1x all") and IP source guard ("show ip source binding", raw: row format unverified).
const MonitorSecurity = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "security");

  return (
    <Panel title="Security" hook={hook}>
      {(d) => (
        <>
          <section className="space-y-2">
            <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Port Security</h4>
            <DataTable
              headers={["Port", "Max MAC", "MAC count", "Violations", "Violation action"]}
              rows={d.portSecurity.map((p) => [p.port, p.maxMac, p.macCount, p.violationCount, p.violationAction])}
              empty="The switch reported no port-security ports"
            />
          </section>

          <section className="space-y-2">
            <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">802.1X / MAC Authentication</h4>
            <KeyValueGrid
              items={[
                ["802.1X", onOff(d.dot1x.dot1xEnabled)],
                ["MAC authentication", onOff(d.dot1x.macAuthEnabled)],
                ["Current users", text(d.dot1x.currentUsers)],
                ["Max users", text(d.dot1x.maxUsers)],
                ["Accepted users", text(d.dot1x.acceptUsers)],
                ["Rejected users", text(d.dot1x.rejectUsers)],
                ["RADIUS client", d.dot1x.radiusClient ?? NA],
              ]}
            />
          </section>

          <section className="space-y-2">
            <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">IP Source Guard</h4>
            <RawOutput title="IP source binding" lines={d.ipsgLines} empty="The switch reports no IP source binding entries" />
          </section>
        </>
      )}
    </Panel>
  );
};

export default MonitorSecurity;
