import MacAddressTableTab from "../MacAddressTableTab";

// MAC Table reuses the existing component unchanged.
const MonitorMacTable = ({ deviceId }: { deviceId?: string }) => <MacAddressTableTab deviceId={deviceId} />;

export default MonitorMacTable;
