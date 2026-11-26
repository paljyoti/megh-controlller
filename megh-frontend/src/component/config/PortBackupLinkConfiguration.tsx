import { FeaturePage } from "../advanced/advancedShared";
import type { CardDef, FieldDef } from "../advanced/advancedShared";

// Port BackupLink. Commands were confirmed on the switch with "?" (they are not in the guide):
//   backup-link-group <1-8>                         create the group
//   backup-link-group <1-8> preemption-mode forced [delay <1-60>]  the active port takes over again
//   backup-link-group <N> active|backup             inside the port: make it the active / backup port
// The result table of "show backup-link-group" has not been seen yet, so it is shown as printed.
const GROUP: FieldDef = { name: "group", label: "Group ID (1-8)", kind: "number", min: 1, max: 8 };

const PortBackupLinkConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const cards: CardDef[] = [
    {
      title: "Backup Link Group", feature: "backuplink",
      hint: "Create the group first, then add one active and one backup port.",
      fields: [GROUP],
      actions: [
        { label: "Create", action: "group.create" },
        { label: "Delete", action: "group.delete", danger: true, confirm: "Delete this backup link group?" },
      ],
    },
    {
      title: "Preemption Mode", feature: "backuplink",
      hint: "Forced: the active port is used again after it comes back (after the delay, if given). Without it the backup port keeps carrying traffic (no preempt).",
      fields: [GROUP, { name: "delay", label: "Delay (1-60, optional)", kind: "number", min: 1, max: 60, optional: true }],
      actions: [
        { label: "Forced", action: "preemption", fixed: { forced: true }, only: ["group", "delay"] },
        { label: "No preempt", action: "preemption", fixed: { forced: false }, only: ["group"] },
      ],
    },
    {
      title: "Active / Backup Port", feature: "backuplink",
      hint: "Use free ports. Do not use the uplink: the backup port is blocked while the active port is up.",
      fields: [GROUP, { name: "port", label: "Port", kind: "port" }, { name: "role", label: "Role", kind: "select", options: ["active", "backup"] }],
      actions: [
        { label: "Set port", action: "port", fixed: { enabled: true } },
        { label: "Remove port", action: "port", fixed: { enabled: false }, danger: true, confirm: "Remove this port from the group?" },
      ],
    },
  ];
  return (
    <FeaturePage
      deviceId={deviceId}
      section="backuplink"
      cards={cards}
      queryFields={[{ name: "group", label: "Group (all if empty)", kind: "text", placeholder: "1" }]}
      shows={[{ key: "out", title: "Backup link groups (live from switch)" }]}
    />
  );
};

export default PortBackupLinkConfiguration;
