import { FeaturePage } from "./advancedShared";
import type { CardDef, FieldDef } from "./advancedShared";

// Advanced > Layer 3 (ARP/Neighbor) and Advanced > Security (ACL, QoS, DoS, ARP Spoofing).
// Commands from the TR-S2528D-2AC guide. DHCP Relay is not here: its CLI is not documented.

const sw = (feature: string, title: string, action: string, onLabel = "Enable", offLabel = "Disable", hint?: string): CardDef => ({
  title, hint, feature, fields: [],
  actions: [{ label: onLabel, action, fixed: { enabled: true } }, { label: offLabel, action, fixed: { enabled: false }, danger: true }],
});

export const ArpPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="arp"
    shows={[{ key: "arp", title: "ARP table" }, { key: "neighbors", title: "IPv6 neighbors" }]}
    cards={[
      {
        title: "Static ARP Entry", hint: "MAC like 0001.0001.0001.", feature: "arp",
        fields: [{ name: "ip", label: "IP", kind: "text", placeholder: "192.168.1.10" }, { name: "mac", label: "MAC", kind: "text", placeholder: "0001.0001.0001", optional: true }],
        actions: [
          { label: "Add", action: "static.add", only: ["ip", "mac"] },
          { label: "Remove", action: "static.remove", only: ["ip"], danger: true, confirm: "Remove this static ARP entry?" },
        ],
      },
      {
        title: "ARP Cache", feature: "arp", fields: [],
        actions: [{ label: "Clear ARP cache", action: "clear", danger: true, confirm: "Clear the ARP cache?" }],
      },
      {
        title: "Static IPv6 Neighbor", hint: "Interface: a port (gigabitEthernet0/1) or an SVI (vlan1).", feature: "arp",
        fields: [
          { name: "ip", label: "IPv6", kind: "text", placeholder: "fe80::1" },
          { name: "interface", label: "Interface", kind: "text", placeholder: "vlan1" },
          { name: "mac", label: "MAC", kind: "text", optional: true },
        ],
        actions: [
          { label: "Add", action: "neighbor.add" },
          { label: "Remove", action: "neighbor.remove", only: ["ip", "interface"], danger: true },
        ],
      },
    ]}
  />
);

const ACL_TYPE: FieldDef = { name: "type", label: "ACL type", kind: "select", options: ["standard", "extended", "mac", "ipv6"] };
const ACL_NAME: FieldDef = { name: "name", label: "ACL number / name", kind: "text", placeholder: "1, 100, 200 or MYACL" };
const DIRECTION: FieldDef = { name: "direction", label: "Direction", kind: "select", options: ["in", "out"] };

export const AclPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="acl"
    queryFields={[{ name: "name", label: "ACL number / name", kind: "text", placeholder: "1" }]}
    shows={[{ key: "acl", title: "ACL rules (enter an ACL name above, then Show)" }]}
    cards={[
      {
        title: "ACL", hint: "Numbers: standard 1-99/1300-1999, extended 100-199/2000-2699, MAC 200-699. Named ACLs must start with a letter. Default end of every ACL is deny any.",
        feature: "acl", fields: [ACL_TYPE, ACL_NAME],
        actions: [
          { label: "Create", action: "create" },
          { label: "Delete", action: "delete", danger: true, confirm: "Delete this ACL?" },
          { label: "Counter on", action: "counter", fixed: { enabled: true } },
          { label: "Counter off", action: "counter", fixed: { enabled: false } },
          { label: "Clear counter", action: "clearCounter" },
        ],
      },
      {
        title: "Add Rule", feature: "acl",
        hint: "Address = any | host <addr> | <addr> <wildcard-mask> (IPv6: any | host <addr> | prefix/len). Ports and 'protocol' apply to extended/IPv6 only; ethertype/cos to MAC only. Rules cannot be changed while the ACL is applied to a port or QoS class.",
        fields: [
          ACL_TYPE, ACL_NAME,
          { name: "action", label: "Action", kind: "select", options: ["permit", "deny"] },
          { name: "sn", label: "Seq no. (optional)", kind: "number", optional: true },
          { name: "protocol", label: "Protocol", kind: "text", optional: true, placeholder: "tcp, udp, icmp, ip, any" },
          { name: "src", label: "Source", kind: "text", placeholder: "any / host 192.168.1.2 / 192.168.1.0 0.0.0.255" },
          { name: "sport", label: "Src port (eq)", kind: "text", optional: true },
          { name: "dst", label: "Destination", kind: "text", optional: true, placeholder: "any" },
          { name: "dport", label: "Dst port (eq)", kind: "text", optional: true },
          { name: "ethertype", label: "Ethertype (MAC)", kind: "text", optional: true, placeholder: "0x0806" },
          { name: "cos", label: "CoS (MAC)", kind: "number", optional: true, min: 0, max: 7 },
        ],
        actions: [{ label: "Add rule", action: "rule.add" }],
      },
      {
        title: "Remove Rule", feature: "acl", fields: [ACL_TYPE, ACL_NAME, { name: "sn", label: "Seq no.", kind: "number" }],
        actions: [{ label: "Remove rule", action: "rule.remove", danger: true, confirm: "Remove this rule?" }],
      },
      {
        title: "Description & Resequence", feature: "acl",
        fields: [
          ACL_TYPE, ACL_NAME,
          { name: "text", label: "Description (max 64)", kind: "text", optional: true },
          { name: "start", label: "Start", kind: "number", optional: true }, { name: "step", label: "Step", kind: "number", optional: true },
        ],
        actions: [
          { label: "Set description", action: "description", only: ["type", "name", "text"] },
          { label: "Remove description", action: "description", only: ["type", "name"], danger: true },
          { label: "Resequence", action: "resequence", only: ["type", "name", "start", "step"] },
        ],
      },
      {
        title: "Apply to Port", feature: "acl", fields: [ACL_TYPE, ACL_NAME, DIRECTION, { name: "port", label: "Port", kind: "target" }],
        hint: "Warning: an ACL that ends in deny-any can block management traffic. Do not apply to the uplink port.",
        actions: [
          { label: "Apply", action: "apply.port", fixed: { enabled: true } },
          { label: "Unapply", action: "apply.port", fixed: { enabled: false }, danger: true },
        ],
      },
      {
        title: "Apply to VLAN", feature: "acl", fields: [ACL_TYPE, ACL_NAME, DIRECTION, { name: "vlan", label: "VLAN", kind: "number", min: 1, max: 4094 }],
        actions: [
          { label: "Apply", action: "apply.vlan", fixed: { enabled: true } },
          { label: "Unapply", action: "apply.vlan", fixed: { enabled: false }, danger: true },
        ],
      },
    ]}
  />
);

const NUM = (name: string, label: string, min: number, max: number, optional = false): FieldDef => ({ name, label, kind: "number", min, max, optional });

export const QosPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="qos"
    shows={[
      { key: "algorithm", title: "Scheduling" }, { key: "interfaces", title: "Port trust / CoS" }, { key: "cosMaps", title: "CoS maps" },
      { key: "dscpMaps", title: "DSCP maps" }, { key: "classMap", title: "Class maps" }, { key: "policyMap", title: "Policy maps" }, { key: "rateLimit", title: "Rate limit" },
    ]}
    cards={[
      sw("qos", "QoS Global", "global", "Enable QoS", "Disable QoS", "Disabled by default."),
      {
        title: "Scheduling", feature: "qos", hint: "WRR weight 0 puts that queue in strict-priority mode.",
        fields: [{ name: "algorithm", label: "Algorithm", kind: "select", options: ["sp", "wrr"] }, NUM("queue", "Queue (0-7)", 0, 7, true), NUM("weight", "Weight (0-32)", 0, 32, true)],
        actions: [
          { label: "Set algorithm", action: "algorithm", only: ["algorithm"] },
          { label: "Set queue weight", action: "weight", only: ["queue", "weight"] },
        ],
      },
      {
        title: "Port Trust & Default CoS", feature: "qos",
        fields: [{ name: "port", label: "Port", kind: "target" }, { name: "mode", label: "Trust", kind: "select", options: ["cos", "dscp"], optional: true }, NUM("cos", "Default CoS (0-7)", 0, 7, true)],
        actions: [
          { label: "Set trust", action: "port.trust", only: ["port", "mode"] },
          { label: "No trust", action: "port.trust", only: ["port"], danger: true },
          { label: "Set CoS", action: "port.cos", only: ["port", "cos"] },
          { label: "Reset CoS", action: "port.cos", only: ["port"], danger: true },
        ],
      },
      {
        title: "Mappings", hint: "Pick a map, then From/To. DSCP-to-CoS and DSCP-to-DSCP reset the whole table. CoS-to-DSCP below.", feature: "qos",
        fields: [{ name: "map", label: "Map", kind: "select", options: ["cosQueue", "dscpCos", "dscpQueue", "dscpMutation"] }, NUM("from", "From", 0, 63, true), NUM("to", "To", 0, 63, true)],
        actions: [
          { label: "Set", action: "map.set" },
          { label: "Reset", action: "map.reset", only: ["map", "from"], danger: true, confirm: "Reset this mapping to default?" },
        ],
      },
      {
        title: "Class Map", feature: "qos",
        fields: [{ name: "name", label: "Class name", kind: "text" }],
        actions: [{ label: "Create", action: "class.create" }, { label: "Delete", action: "class.delete", danger: true, confirm: "Delete this class-map?" }],
      },
      {
        title: "Class Match Rule", hint: "Fill the value for the chosen kind: acl -> ACL; dscp/cos/ethertype/vlan -> Value; vlanRange -> Value to To; layer4 -> proto, side, Value (port).", feature: "qos",
        fields: [
          { name: "name", label: "Class name", kind: "text" },
          { name: "kind", label: "Match kind", kind: "select", options: ["acl", "dscp", "cos", "ethertype", "vlan", "vlanRange", "layer4"] },
          { name: "acl", label: "ACL (kind acl)", kind: "text", optional: true },
          { name: "value", label: "Value", kind: "text", optional: true },
          NUM("to", "To (vlanRange)", 1, 4094, true),
          { name: "proto", label: "Proto (layer4)", kind: "select", options: ["tcp", "udp"], optional: true },
          { name: "side", label: "Side (layer4)", kind: "select", options: ["source-port", "destination-port"], optional: true },
        ],
        actions: [
          { label: "Add match", action: "class.match" },
          { label: "Remove match", action: "class.match", fixed: { remove: true }, danger: true },
        ],
      },
      {
        title: "Policy Map", feature: "qos",
        fields: [{ name: "name", label: "Policy name", kind: "text" }],
        actions: [{ label: "Create", action: "policy.create" }, { label: "Delete", action: "policy.delete", danger: true, confirm: "Delete this policy-map?" }],
      },
      {
        title: "Attach Class to Policy", hint: "Up to 8 classes per policy.", feature: "qos",
        fields: [{ name: "name", label: "Policy name", kind: "text" }, { name: "cname", label: "Class name", kind: "text" }],
        actions: [{ label: "Attach", action: "policy.class", fixed: { enabled: true } }, { label: "Detach", action: "policy.class", fixed: { enabled: false }, danger: true }],
      },
      {
        title: "Class Action (inside policy)", hint: "cos/dscp/vlan/nest use Value; police uses CIR (kbps, 32-1000000) and CBS (KB, 4-31250), exceed-action drop.", feature: "qos",
        fields: [
          { name: "name", label: "Policy name", kind: "text" }, { name: "cname", label: "Class name", kind: "text" },
          { name: "type", label: "Action", kind: "select", options: ["cos", "dscp", "vlan", "nest", "police"] },
          NUM("value", "Value", 0, 4094, true), NUM("cir", "CIR", 32, 1000000, true), NUM("cbs", "CBS", 4, 31250, true),
        ],
        actions: [{ label: "Set action", action: "policy.action" }, { label: "Remove action", action: "policy.action", fixed: { remove: true }, danger: true }],
      },
      {
        title: "Apply Policy to Port (input)", feature: "qos",
        fields: [{ name: "port", label: "Port", kind: "target" }, { name: "name", label: "Policy name", kind: "text" }],
        actions: [{ label: "Apply", action: "port.policy", fixed: { enabled: true } }, { label: "Remove", action: "port.policy", fixed: { enabled: false }, danger: true }],
      },
    ]}
  />
);

export const DosPage = ({ deviceId }: { deviceId?: string }) => {
  const kind: FieldDef = { name: "kind", label: "Flood type", kind: "select", options: ["syn", "arp", "icmp"] };
  return (
    <FeaturePage
      deviceId={deviceId}
      section="dos"
      shows={[{ key: "config", title: "DoS configuration" }, { key: "syn", title: "SYN-flood counter" }, { key: "arp", title: "ARP-flood counter" }, { key: "icmp", title: "ICMP-flood counter" }]}
      cards={[
        {
          title: "Flood Protection (global)", hint: "Rate limit 0-10000 (0 = drop all attack packets). Empty + Remove disables it.", feature: "dos",
          fields: [kind, NUM("limit", "Rate limit", 0, 10000, true)],
          actions: [{ label: "Set", action: "flood" }, { label: "Remove", action: "flood", only: ["kind"], danger: true }],
        },
        {
          title: "Flood Protection (per port)", feature: "dos",
          fields: [kind, { name: "port", label: "Port", kind: "target" }, NUM("limit", "Rate limit", 0, 10000, true)],
          actions: [{ label: "Set", action: "flood.port" }, { label: "Remove", action: "flood.port", only: ["kind", "port"], danger: true }],
        },
        {
          title: "Flood Counters", feature: "dos", fields: [kind],
          actions: [{ label: "Enable counter", action: "counter", fixed: { enabled: true } }, { label: "Disable counter", action: "counter", fixed: { enabled: false } }],
        },
        {
          title: "Attack-Packet Deny", feature: "dos",
          fields: [{ name: "kind", label: "Type", kind: "select", options: ["null-scan", "syn-fin", "syn-sportl1024", "fin-noack"] }],
          actions: [{ label: "Enable deny", action: "deny", fixed: { enabled: true } }, { label: "Disable deny", action: "deny", fixed: { enabled: false }, danger: true }],
        },
      ]}
    />
  );
};

export const ArpSpoofingPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="arpcheck"
    shows={[{ key: "rules", title: "IP source guard rules" }]}
    cards={[
      {
        title: "ARP Check (per port)", feature: "arpcheck",
        hint: "Drops ARP packets whose IP/MAC do not match a binding. Needs IP Source Guard enabled on the port and static bindings (Configuration > IP Source Guard) — without bindings, valid ARP is dropped. Do not enable on the uplink.",
        fields: [{ name: "port", label: "Port", kind: "target" }],
        actions: [{ label: "Enable", action: "port", fixed: { enabled: true } }, { label: "Disable", action: "port", fixed: { enabled: false }, danger: true }],
      },
    ]}
  />
);

const ONOFF = (feature: string, title: string, action: string, hint?: string): CardDef => ({
  title, hint, feature, fields: [],
  actions: [{ label: "Enable", action, fixed: { enabled: true } }, { label: "Disable", action, fixed: { enabled: false }, danger: true }],
});

// DHCP Relay. Commands confirmed on the switch with "?" (they are not in the guide).
export const DhcpRelayPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="relay"
    shows={[{ key: "status", title: "DHCP relay (live from switch)" }]}
    extra={(d) =>
      d?.relay ? (
        <div className="mb-4 text-sm text-gray-700 dark:text-gray-200">
          <p>DHCP relay: <strong>{d.relay.relay ?? "-"}</strong> &nbsp;·&nbsp; Verify MAC: <strong>{d.relay.verifyMac ?? "-"}</strong> &nbsp;·&nbsp; Option 82: <strong>{d.relay.option82 ?? "-"}</strong></p>
        </div>
      ) : null
    }
    cards={[
      ONOFF("relay", "DHCP Relay", "global", "Turns relaying on. Add the DHCP server below so requests are forwarded to it."),
      ONOFF("relay", "Verify MAC Address", "verify"),
      ONOFF("relay", "Option 82 (relay agent information)", "option82"),
      {
        title: "DHCP Server (helper address)", feature: "relay",
        fields: [{ name: "ip", label: "Server IP", kind: "text", placeholder: "192.168.1.1" }],
        actions: [
          { label: "Add", action: "helper.add" },
          { label: "Remove", action: "helper.remove", danger: true, confirm: "Remove this DHCP server address?" },
        ],
      },
      {
        title: "Port Option-82 Strategy", feature: "relay",
        hint: "What the port does with a DHCP packet that already carries option 82: drop it, keep the existing option, or replace it.",
        fields: [{ name: "port", label: "Port", kind: "target" }, { name: "strategy", label: "Strategy", kind: "select", options: ["drop", "keep", "replace"], optional: true }],
        actions: [
          { label: "Set", action: "port.strategy", only: ["port", "strategy"] },
          { label: "Remove", action: "port.strategy", only: ["port"], danger: true },
        ],
      },
      {
        title: "Port Suppression", feature: "relay",
        hint: "Per-port setting. The switch refuses it unless DHCP relay is enabled.",
        fields: [{ name: "port", label: "Port", kind: "target" }],
        actions: [
          { label: "Enable", action: "port.suppression", fixed: { enabled: true } },
          { label: "Disable", action: "port.suppression", fixed: { enabled: false }, danger: true },
        ],
      },
    ]}
  />
);
