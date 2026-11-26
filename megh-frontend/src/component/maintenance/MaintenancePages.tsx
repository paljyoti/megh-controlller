import { FeaturePage } from "../advanced/advancedShared";
import type { CardDef, FieldDef } from "../advanced/advancedShared";
import { RawOutput } from "../config/configExtraShared";

// Maintenance: Syslog Server, SNMP, User Management, File Management (TR-S2528D-2AC guide).
// Firmware upgrade, configuration import/restore and factory reset are intentionally NOT offered.

const NUM = (name: string, label: string, min: number, max: number, optional = false): FieldDef => ({ name, label, kind: "number", min, max, optional });
const LEVEL = ["noAuthNoPriv", "authNoPriv", "authPriv"];

export const SyslogPage = ({ deviceId }: { deviceId?: string }) => {
  const slot: FieldDef = { name: "slot", label: "Server slot", kind: "select", options: ["1", "2", "3"] };
  const cards: CardDef[] = [
    {
      title: "Remote Syslog Server", hint: "Up to 3 servers. UDP port defaults to 514.", feature: "syslog",
      fields: [slot, { name: "ip", label: "Server IP", kind: "text", optional: true, placeholder: "192.168.1.33" }, NUM("port", "UDP port", 1, 65535, true)],
      actions: [
        { label: "Set server", action: "server.set", only: ["slot", "ip", "port"] },
        { label: "Remove server", action: "server.remove", only: ["slot"], danger: true, confirm: "Remove this syslog server?" },
      ],
    },
    {
      title: "Level Sent to Server", hint: "0-7 (default 6). Remove = send no logs to the server.", feature: "syslog",
      fields: [NUM("level", "Level", 0, 7, true)],
      actions: [{ label: "Set", action: "level" }, { label: "Remove", action: "level", only: [], danger: true }],
    },
    {
      title: "Send Rate Limit", hint: "Max `burst` logs per `interval` seconds (default 60 per 6 s).", feature: "syslog",
      fields: [NUM("interval", "Interval (1-30 s)", 1, 30, true), NUM("burst", "Burst (1-1000)", 1, 1000, true)],
      actions: [{ label: "Set", action: "rateLimit" }, { label: "Remove", action: "rateLimit", only: [], danger: true }],
    },
    {
      title: "Log Buffer", hint: "Entries kept on the device (64-4096, default 1024).", feature: "syslog",
      fields: [NUM("size", "Entries", 64, 4096, true)],
      actions: [
        { label: "Set", action: "buffer" },
        { label: "Default", action: "buffer", only: [], danger: true },
        { label: "Clear logs", action: "clear", only: [], danger: true, confirm: "Clear all logs stored on the switch?" },
      ],
    },
  ];
  return (
    <FeaturePage
      deviceId={deviceId}
      section="syslog"
      cards={cards}
      queryFields={[{ name: "last", label: "Show last N logs (1-500)", kind: "text", placeholder: "50" }]}
      shows={[{ key: "summary", title: "Logging summary" }, { key: "last", title: "Recent logs (enter N above, then Show)" }]}
    />
  );
};

export const SnmpPage = ({ deviceId }: { deviceId?: string }) => {
  const name = (label = "Name"): FieldDef => ({ name: "name", label, kind: "text" });
  const cards: CardDef[] = [
    {
      title: "Community", hint: "Read-write unless 'read-only' is ticked.", feature: "snmp",
      fields: [name("Community"), { name: "readOnly", label: "Read-only", kind: "checkbox" }],
      actions: [{ label: "Add", action: "community.add" }, { label: "Remove", action: "community.remove", only: ["name"], danger: true, confirm: "Remove this community?" }],
    },
    {
      title: "SNMPv3 View", feature: "snmp",
      fields: [name("View name"), { name: "mode", label: "Rule", kind: "select", options: ["include", "exclude"], optional: true }, { name: "oid", label: "OID", kind: "text", optional: true, placeholder: "1.3.6.1.2.1" }],
      actions: [{ label: "Add rule", action: "view.add", only: ["name", "mode", "oid"] }, { label: "Remove view", action: "view.remove", only: ["name"], danger: true, confirm: "Remove this view?" }],
    },
    {
      title: "Group", hint: "Level applies to v3 only. The built-in views 'all' and 'none' always exist.", feature: "snmp",
      fields: [
        name("Group name"), { name: "version", label: "Version", kind: "select", options: ["v1", "v2c", "v3"], optional: true },
        { name: "level", label: "Level (v3)", kind: "select", options: LEVEL, optional: true },
        { name: "read", label: "Read view", kind: "text", optional: true, placeholder: "all" }, { name: "write", label: "Write view", kind: "text", optional: true, placeholder: "all" },
      ],
      actions: [{ label: "Set group", action: "group.set" }, { label: "Remove group", action: "group.remove", only: ["name"], danger: true, confirm: "Remove this group?" }],
    },
    {
      title: "SNMPv3 User", hint: "Passwords are sent to the switch and not kept in the platform's command log.", feature: "snmp",
      fields: [
        name("User name"), { name: "group", label: "Group", kind: "text", optional: true },
        { name: "auth", label: "Auth", kind: "select", options: ["md5", "sha"], optional: true }, { name: "authPass", label: "Auth password", kind: "text", optional: true },
        { name: "priv", label: "Privacy", kind: "select", options: ["aes", "des"], optional: true }, { name: "privPass", label: "Privacy password", kind: "text", optional: true },
      ],
      actions: [{ label: "Add user", action: "user.add" }, { label: "Remove user", action: "user.remove", only: ["name"], danger: true, confirm: "Remove this SNMP user?" }],
    },
    {
      title: "Notification Host (trap/inform)", hint: "v1/v2c need Community; v3 needs Level and User.", feature: "snmp",
      fields: [
        { name: "ip", label: "Host IP", kind: "text" }, { name: "kind", label: "Type", kind: "select", options: ["traps", "informs"], optional: true },
        { name: "version", label: "Version", kind: "select", options: ["v1", "v2c", "v3"], optional: true },
        { name: "community", label: "Community (v1/v2c)", kind: "text", optional: true },
        { name: "level", label: "Level (v3)", kind: "select", options: LEVEL, optional: true }, { name: "user", label: "User (v3)", kind: "text", optional: true },
      ],
      actions: [{ label: "Add host", action: "host.add" }, { label: "Remove host", action: "host.remove", only: ["ip"], danger: true, confirm: "Remove this host?" }],
    },
  ];
  return (
    <FeaturePage
      deviceId={deviceId}
      section="snmp"
      cards={cards}
      shows={[]}
      extra={(d) => (
        <div className="mb-2">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">Configured SNMP settings (from the switch's saved config)</p>
          <RawOutput text={d?.lines?.join("\n")} />
        </div>
      )}
    />
  );
};

export const UsersPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="users"
    shows={[{ key: "online", title: "Logged-in sessions" }]}
    cards={[
      {
        title: "Add / Modify User", feature: "users",
        hint: "Creates the user, or changes the password/privilege if it exists. Privilege 0-15 (default 15; 0-1 cannot configure). The 'admin' user must stay at privilege 15. Password: 1-32 characters, no spaces. Remember the new password: you can lose access to the switch.",
        fields: [
          { name: "name", label: "User name", kind: "text" },
          { name: "password", label: "Password", kind: "text", optional: true },
          NUM("privilege", "Privilege (0-15)", 0, 15, true),
        ],
        actions: [{ label: "Apply", action: "set", confirm: "Create / change this user?" }],
      },
      {
        title: "Delete User", feature: "users",
        hint: "The 'admin' user cannot be deleted, and a user that is logged in must be disconnected first.",
        fields: [{ name: "name", label: "User name", kind: "text" }],
        actions: [{ label: "Delete", action: "delete", danger: true, confirm: "Delete this user?" }],
      },
    ]}
    extra={(d) => (
      <div className="mb-4">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">Users (from the switch's saved config)</p>
        {d?.users?.length ? (
          <table className="text-sm">
            <thead><tr className="text-left text-gray-500 dark:text-gray-400"><th className="pr-6 py-1">User</th><th>Privilege</th></tr></thead>
            <tbody>{d.users.map((u) => <tr key={u.name} className="text-gray-700 dark:text-gray-200"><td className="pr-6 py-1">{u.name}</td><td>{u.privilege ?? "15 (default)"}</td></tr>)}</tbody>
          </table>
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No user lines found in the saved config.</p>
        )}
      </div>
    )}
  />
);

export const FilesPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="files"
    shows={[{ key: "version", title: "System version" }]}
    cards={[
      {
        title: "Export Configuration", feature: "file",
        hint: "Copies the switch's saved (startup) config to a TFTP/FTP server. The server must be reachable from the switch. Configuration import, firmware upgrade and factory reset are not offered here on purpose.",
        fields: [
          { name: "protocol", label: "Protocol", kind: "select", options: ["tftp", "ftp"] },
          { name: "ip", label: "Server IP", kind: "text", placeholder: "192.168.64.1" },
          { name: "file", label: "File name", kind: "text", placeholder: "startup.conf" },
        ],
        actions: [{ label: "Export", action: "exportConfig", confirm: "Send the switch configuration to this server?" }],
      },
    ]}
  />
);
