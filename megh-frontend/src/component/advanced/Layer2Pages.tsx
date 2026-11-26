import { FeaturePage } from "./advancedShared";
import type { CardDef } from "./advancedShared";

// Advanced > Layer 2. Every field/command below maps to the TR-S2528D-2AC configuration guide.
// Voice VLAN commands were confirmed on the switch (they are not in the guide).

const ON_OFF = (feature: string, title: string, action: string, onLabel: string, offLabel: string, hint?: string): CardDef => ({
  title, hint, feature, fields: [],
  actions: [
    { label: onLabel, action, fixed: { enabled: true } },
    { label: offLabel, action, fixed: { enabled: false }, danger: true },
  ],
});
const EN_DIS = (feature: string, action: string, extraFields: CardDef["fields"], title: string, hint?: string): CardDef => ({
  title, hint, feature, fields: extraFields,
  actions: [
    { label: "Enable", action, fixed: { enabled: true } },
    { label: "Disable", action, fixed: { enabled: false }, danger: true },
  ],
});

export const LldpPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="lldp"
    queryFields={[{ name: "port", label: "Port details", kind: "port" }]}
    shows={[{ key: "neighbors", title: "Neighbors" }, { key: "interface", title: "Port details" }]}
    cards={[
      ON_OFF("lldp", "Global", "global", "Enable LLDP", "Disable LLDP", "Warning: Topology discovery in this app uses LLDP. Disabling it globally stops neighbor discovery."),
      {
        title: "System Name", feature: "lldp",
        fields: [{ name: "name", label: "Name", kind: "text", optional: true, placeholder: "SWITCH-1" }],
        actions: [{ label: "Set", action: "systemName" }, { label: "Remove", action: "systemName", fixed: { name: null }, only: [], danger: true }],
      },
      {
        title: "Port Mode", hint: "Enters the port's lldp-agent mode.", feature: "lldp",
        fields: [
          { name: "port", label: "Port", kind: "port" },
          { name: "mode", label: "Mode", kind: "select", options: ["txrx", "rxonly", "txonly", "disable"] },
        ],
        actions: [{ label: "Apply", action: "port.mode" }],
      },
      {
        title: "Port Timers", hint: "Only filled fields are sent.", feature: "lldp",
        fields: [
          { name: "port", label: "Port", kind: "port" },
          { name: "msgTxInterval", label: "Tx interval (5-3600 s)", kind: "number", optional: true },
          { name: "msgTxHold", label: "Tx hold (1-100)", kind: "number", optional: true },
          { name: "reinitDelay", label: "Reinit delay (1-10 s)", kind: "number", optional: true },
          { name: "txFastInit", label: "Tx fast init (1-8)", kind: "number", optional: true },
          { name: "msgFastTx", label: "Fast tx (1-3600 s)", kind: "number", optional: true },
        ],
        actions: [{ label: "Apply", action: "port.timers" }],
      },
    ]}
  />
);

export const IgmpPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="igmp"
    queryFields={[{ name: "vlan", label: "VLAN (for details)", kind: "text", placeholder: "1" }]}
    shows={[
      { key: "groups", title: "Multicast groups" }, { key: "interface", title: "VLAN interface" },
      { key: "mrouter", title: "Router ports" }, { key: "statistics", title: "Statistics" },
    ]}
    cards={[
      ON_OFF("igmp", "Global", "global", "Enable IGMP Snooping", "Disable IGMP Snooping"),
      EN_DIS("igmp", "vlan.fastLeave", [{ name: "vlan", label: "VLAN", kind: "number", min: 1, max: 4094 }], "Fast Leave (per VLAN)", "Given in the VLAN's interface (SVI) mode."),
      EN_DIS("igmp", "vlan.mrouter", [{ name: "vlan", label: "VLAN", kind: "number", min: 1, max: 4094 }, { name: "port", label: "Router port", kind: "port" }], "Static Router Port"),
      EN_DIS("igmp", "vlan.staticGroup", [
        { name: "vlan", label: "VLAN", kind: "number", min: 1, max: 4094 },
        { name: "group", label: "Group IP", kind: "text", placeholder: "225.0.0.1" },
        { name: "source", label: "Source IP", kind: "text", placeholder: "3.3.3.10" },
        { name: "port", label: "Port", kind: "port" },
      ], "Static Group"),
    ]}
  />
);

export const MacPage = ({ deviceId }: { deviceId?: string }) => {
  const FWD = ["forward", "drop"];
  return (
    <FeaturePage
      deviceId={deviceId}
      section="mac"
      shows={[
        { key: "count", title: "Entry count" }, { key: "learning", title: "Learning" },
        { key: "limit", title: "Limits" }, { key: "flapping", title: "Flapping" },
      ]}
      cards={[
        {
          title: "Aging Time", hint: "0-600 s (default 300). Remove restores the default.", feature: "mac",
          fields: [{ name: "seconds", label: "Seconds", kind: "number", min: 0, max: 600, optional: true }],
          actions: [{ label: "Set", action: "aging" }, { label: "Default", action: "aging", only: [], danger: true }],
        },
        {
          title: "Static Entry", hint: "MAC format 0001.0001.0001", feature: "mac",
          fields: [
            { name: "mac", label: "MAC", kind: "text", placeholder: "0001.0001.0001" },
            { name: "vlan", label: "VLAN", kind: "number", min: 1, max: 4094 },
            { name: "port", label: "Port", kind: "port" },
          ],
          actions: [
            { label: "Add", action: "static.add" },
            { label: "Remove", action: "static.remove", danger: true, confirm: "Remove this static MAC entry?" },
          ],
        },
        {
          title: "Filter Entry (drop traffic from MAC)", feature: "mac",
          fields: [
            { name: "mac", label: "MAC", kind: "text", placeholder: "0001.0001.0001" },
            { name: "vlan", label: "VLAN", kind: "number", min: 1, max: 4094 },
          ],
          actions: [{ label: "Add", action: "filter.add" }, { label: "Remove", action: "filter.remove", danger: true }],
        },
        {
          title: "Clear Dynamic Entries", hint: "Leave both empty to clear all, or fill only one.", feature: "mac",
          fields: [
            { name: "vlan", label: "VLAN", kind: "number", optional: true, min: 1, max: 4094 },
            { name: "port", label: "Port", kind: "port", optional: true },
          ],
          actions: [{ label: "Clear", action: "clear", danger: true, confirm: "Clear dynamic MAC entries?" }],
        },
        {
          title: "Port Learning", feature: "mac",
          fields: [{ name: "port", label: "Port", kind: "target" }, { name: "action", label: "Action when disabled", kind: "select", options: FWD }],
          actions: [
            { label: "Disable learning", action: "port.learning", fixed: { disabled: true }, danger: true },
            { label: "Enable learning", action: "port.learning", fixed: { disabled: false }, only: ["port"] },
          ],
        },
        {
          title: "Port MAC Limit", feature: "mac",
          fields: [
            { name: "port", label: "Port", kind: "target" },
            { name: "maximum", label: "Max (1-32767)", kind: "number", min: 1, max: 32767, optional: true },
            { name: "action", label: "Action", kind: "select", options: FWD, optional: true },
          ],
          actions: [
            { label: "Set limit", action: "port.limit", only: ["port", "maximum", "action"] },
            { label: "Remove limit", action: "port.limit", only: ["port"], danger: true },
          ],
        },
        {
          title: "VLAN Learning", feature: "mac",
          fields: [{ name: "vlans", label: "VLANs (e.g. 10-20)", kind: "text" }, { name: "action", label: "Action when disabled", kind: "select", options: FWD }],
          actions: [
            { label: "Disable learning", action: "vlan.learning", fixed: { disabled: true }, danger: true },
            { label: "Enable learning", action: "vlan.learning", fixed: { disabled: false }, only: ["vlans"] },
          ],
        },
        {
          title: "MAC Flapping Detection", feature: "mac",
          fields: [
            { name: "times", label: "Migrations (1-50)", kind: "number", min: 1, max: 50, optional: true },
            { name: "shutdown", label: "Shut port on flapping", kind: "checkbox" },
          ],
          actions: [
            { label: "Enable", action: "flapping", fixed: { enabled: true } },
            { label: "Disable", action: "flapping", fixed: { enabled: false }, only: [], danger: true },
            { label: "Clear records", action: "flapping.clear", only: [] },
          ],
        },
      ]}
    />
  );
};

export const DhcpSnoopingPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="dhcpsnoop"
    shows={[{ key: "status", title: "DHCP Snooping" }]}
    cards={[
      ON_OFF("dhcpsnoop", "Global", "global", "Enable", "Disable"),
      EN_DIS("dhcpsnoop", "vlan", [{ name: "vlans", label: "VLANs (e.g. 3-10)", kind: "text" }], "VLANs"),
      ON_OFF("dhcpsnoop", "MAC Address Verification", "verifyMac", "Enable", "Disable"),
      EN_DIS("dhcpsnoop", "port.trust", [{ name: "port", label: "Port", kind: "target" }], "Trusted Ports", "All ports are untrusted by default; set the port facing the DHCP server as trusted."),
      {
        title: "Rate Limit (packets/s)", feature: "dhcpsnoop",
        fields: [{ name: "port", label: "Port", kind: "target" }, { name: "pps", label: "PPS (0-128)", kind: "number", min: 0, max: 128, optional: true }],
        actions: [{ label: "Set", action: "port.rateLimit" }, { label: "Remove", action: "port.rateLimit", only: ["port"], danger: true }],
      },
      {
        title: "Option 82", feature: "dhcpsnoop",
        fields: [{ name: "extendFormat", label: "Extend format", kind: "checkbox" }],
        actions: [{ label: "Enable", action: "option82", fixed: { enabled: true } }, { label: "Disable", action: "option82", fixed: { enabled: false }, only: [], danger: true }],
      },
      {
        title: "Option 82 IDs (per port)", hint: "Circuit-ID 3-63 chars, Remote-ID 1-63 chars. Empty = removed.", feature: "dhcpsnoop",
        fields: [
          { name: "port", label: "Port", kind: "target" },
          { name: "circuitId", label: "Circuit-ID", kind: "text", optional: true },
          { name: "remoteId", label: "Remote-ID", kind: "text", optional: true },
        ],
        actions: [{ label: "Apply", action: "port.option82Ids", nullIfEmpty: ["circuitId", "remoteId"] }],
      },
      {
        title: "Database", hint: "Write-delay 600-86400 s.", feature: "dhcpsnoop",
        fields: [{ name: "seconds", label: "Write delay (s)", kind: "number", min: 600, max: 86400, optional: true }],
        actions: [
          { label: "Set delay", action: "db.writeDelay" },
          { label: "Reset delay", action: "db.writeDelay", only: [] },
          { label: "Write to flash", action: "db.writeFlash", only: [] },
          { label: "Renew from flash", action: "db.renew", only: [], confirm: "Reload the snooping database from flash?" },
        ],
      },
      {
        title: "Clear Database", feature: "dhcpsnoop",
        fields: [
          { name: "by", label: "Clear by", kind: "select", options: ["vlan", "interface", "mac", "ip", "flash"] },
          { name: "vlan", label: "VLAN", kind: "number", optional: true },
          { name: "port", label: "Port", kind: "port", optional: true },
          { name: "mac", label: "MAC", kind: "text", optional: true },
          { name: "ip", label: "IP", kind: "text", optional: true },
        ],
        actions: [{ label: "Clear", action: "db.clear", danger: true, confirm: "Clear DHCP snooping database entries?" }],
      },
    ]}
  />
);

export const QinqPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="qinq"
    queryFields={[{ name: "name", label: "VPN name (optional)", kind: "text" }]}
    shows={[{ key: "vpn", title: "VLAN VPN" }]}
    cards={[
      {
        title: "VLAN VPN", feature: "qinq",
        fields: [{ name: "name", label: "VPN name", kind: "text" }],
        actions: [
          { label: "Create", action: "vpn.create" },
          { label: "Delete", action: "vpn.delete", danger: true, confirm: "Delete this VPN?" },
        ],
      },
      {
        title: "VPN Mapping (CVLAN to SVLAN)", feature: "qinq",
        fields: [
          { name: "name", label: "VPN name", kind: "text" },
          { name: "cvlans", label: "CVLANs (e.g. 10-20)", kind: "text", optional: true },
          { name: "svlan", label: "SVLAN", kind: "number", min: 1, max: 4094, optional: true },
        ],
        actions: [
          { label: "Add mapping", action: "vpn.map", only: ["name", "cvlans", "svlan"] },
          { label: "Remove mapping", action: "vpn.unmap", only: ["name", "cvlans"], danger: true, confirm: "Remove this mapping? (All mappings of the VPN if CVLANs is empty)" },
        ],
      },
      EN_DIS("qinq", "port.basic", [{ name: "port", label: "Port", kind: "target" }], "Port-based QinQ"),
      {
        title: "Port Flexible QinQ (CVLAN to SVLAN on port)", feature: "qinq",
        fields: [
          { name: "port", label: "Port", kind: "target" },
          { name: "cvlans", label: "CVLANs", kind: "text", optional: true },
          { name: "svlan", label: "SVLAN", kind: "number", min: 1, max: 4094, optional: true },
        ],
        actions: [
          { label: "Add mapping", action: "port.map", only: ["port", "cvlans", "svlan"] },
          { label: "Remove mapping", action: "port.unmap", only: ["port", "cvlans"], danger: true, confirm: "Remove this mapping? (All QinQ mappings of the port if CVLANs is empty)" },
        ],
      },
      {
        title: "Attach VPN / VLAN-mapping VPN to Port", feature: "qinq",
        fields: [{ name: "port", label: "Port", kind: "target" }, { name: "name", label: "VPN name", kind: "text", optional: true }],
        actions: [
          { label: "Attach QinQ VPN", action: "port.vpn", only: ["port", "name"] },
          { label: "Detach QinQ VPN", action: "port.vpn", only: ["port"] },
          { label: "Attach mapping VPN", action: "port.vlanMappingVpn", only: ["port", "name"] },
          { label: "Detach mapping VPN", action: "port.vlanMappingVpn", only: ["port"] },
        ],
      },
      {
        title: "Clear all QinQ on Port", feature: "qinq",
        fields: [{ name: "port", label: "Port", kind: "target" }],
        actions: [{ label: "Clear", action: "port.clear", danger: true, confirm: "Remove all QinQ config on this port?" }],
      },
    ]}
  />
);

export const VoiceVlanPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="voice"
    shows={[{ key: "status", title: "Voice VLAN (aging, DSCP, ports)" }, { key: "oui", title: "OUI list" }]}
    cards={[
      {
        title: "Global Settings", feature: "voice",
        hint: "Only filled fields are sent. 'Remove' resets the field to the switch default.",
        fields: [
          { name: "aging", label: "Aging time (5-10000 min)", kind: "number", min: 5, max: 10000, optional: true },
          { name: "cos", label: "CoS (0-7)", kind: "number", min: 0, max: 7, optional: true },
          { name: "dscp", label: "DSCP (0-63)", kind: "number", min: 0, max: 63, optional: true },
        ],
        actions: [
          { label: "Set", action: "global" },
          { label: "Remove aging", action: "global", fixed: { aging: null }, only: [], danger: true },
          { label: "Remove CoS", action: "global", fixed: { cos: null }, only: [], danger: true },
          { label: "Remove DSCP", action: "global", fixed: { dscp: null }, only: [], danger: true },
        ],
      },
      {
        title: "OUI List (voice device MAC prefixes)", feature: "voice",
        hint: "MAC and mask in HHHH.HHHH.HHHH form, e.g. 0001.0001.0000 with mask ffff.ffff.0000. The switch stores the MAC with the mask applied, so to Remove an entry type the MAC exactly as shown in the OUI list below.",
        fields: [
          { name: "mac", label: "MAC", kind: "text", placeholder: "0001.0001.0001" },
          { name: "mask", label: "Mask (needed for Add)", kind: "text", placeholder: "ffff.ffff.0000", optional: true },
          { name: "description", label: "Description (no spaces)", kind: "text", optional: true },
        ],
        actions: [
          { label: "Add", action: "oui.add", only: ["mac", "mask", "description"] },
          { label: "Remove", action: "oui.remove", only: ["mac"], danger: true, confirm: "Remove the OUI entry with this MAC?" },
        ],
      },
      {
        title: "Port Voice VLAN", feature: "voice",
        hint: "Use a free port (not the uplink). This changes how the port treats voice traffic.",
        fields: [
          { name: "port", label: "Port", kind: "target" },
          { name: "vlan", label: "Voice VLAN (2-4094)", kind: "number", min: 2, max: 4094, optional: true },
          { name: "includeAll", label: "Forward tagged and untagged packets (include-all)", kind: "checkbox" },
        ],
        actions: [
          { label: "Set", action: "port.vlan", only: ["port", "vlan", "includeAll"] },
          { label: "Remove voice VLAN", action: "port.vlan", only: ["port"], danger: true, confirm: "Remove the voice VLAN from this port?" },
        ],
      },
      {
        title: "Port Security", feature: "voice",
        hint: "The port must have a voice VLAN set first (see Port Voice VLAN above); the switch refuses it otherwise.",
        fields: [{ name: "port", label: "Port", kind: "target" }],
        actions: [
          { label: "Enable", action: "port.security", fixed: { enabled: true } },
          { label: "Disable", action: "port.security", fixed: { enabled: false }, danger: true },
        ],
      },
      {
        title: "Port Working Mode", feature: "voice",
        fields: [{ name: "port", label: "Port", kind: "target" }, { name: "mode", label: "Mode", kind: "select", options: ["mac-address", "vlan"], optional: true }],
        actions: [
          { label: "Set mode", action: "port.mode", only: ["port", "mode"] },
          { label: "Remove mode", action: "port.mode", only: ["port"], danger: true },
        ],
      },
    ]}
  />
);
