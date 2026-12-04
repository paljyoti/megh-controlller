import { Panel, RawOutput } from "./MonitorShared";
import { useMonitor } from "./monitorHelpers";

// "show users": the lab switch returned only its header row, so the row format is unverified and
// lines are shown raw. The command lists sessions (type, line, user, privilege, idle, host); it
// does not return passwords, and none are requested or displayed here.
const MonitorUsers = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "users");

  return (
    <Panel title="User Information" hook={hook}>
      {(d) => <RawOutput title="Logged-in users" lines={d.lines} empty="The switch reports no logged-in CLI users" />}
    </Panel>
  );
};

export default MonitorUsers;
