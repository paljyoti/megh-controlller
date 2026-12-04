import { Panel, DataTable, KeyValueGrid } from "./MonitorShared";
import { onOff, text, useMonitor } from "./monitorHelpers";

// Live PoE state from "show poe powersupply" and "show poe interfaces".
const MonitorPoeState = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "poe");

  return (
    <Panel title="PoE State" hook={hook}>
      {(d) => (
        <>
          <KeyValueGrid
            items={[
              ["Power supply", text(d.supply.powerSupply)],
              ["Power available", text(d.supply.powerAvailable)],
              ["Power consumed", text(d.supply.powerConsume)],
              ["Power reserved", text(d.supply.powerReserved)],
              ["Power management", text(d.supply.powerManagement)],
              ["PoE temperature", text(d.supply.temperature)],
              ["Powered ports", text(d.supply.poweredPorts)],
              ["Power alarm", d.supply.powerAlarm === null ? "Not set" : d.supply.powerAlarm],
            ]}
          />
          <DataTable
            headers={["Port", "Type", "PoE", "Status", "Reason", "Class", "Icut (mA)", "Power (W)"]}
            rows={d.ports.map((p) => [
              p.port, text(p.type), onOff(p.enabled, "Enabled", "Disabled"), text(p.status),
              text(p.reason), text(p.poeClass), text(p.icutMa), text(p.powerW),
            ])}
            empty="The switch reported no PoE ports"
          />
        </>
      )}
    </Panel>
  );
};

export default MonitorPoeState;
