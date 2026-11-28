// Parsers for the port-configuration views of the Monitor feature (read-only "show" output).
//
// Written against raw output captured over MQTT from a real TR-MS2910-P:
//   tests/fixtures/monitor/interface_brief.txt  ("show interface brief": port-channel and VLAN tables)
//   tests/fixtures/monitor/port_channel.txt     ("show port-channel")
//   tests/fixtures/monitor/vlan_all.txt         ("show vlan all")
// Values are returned as the switch prints them. Nothing is derived: tagged membership does not
// make a port a trunk, and a VLAN interface does not make any physical port layer 3.

const lines = (text: string): string[] => text.replace(/\r/g, "").split("\n");
const nul = (v: string | undefined): string | null => (v === undefined || v === "--" || v === "-" || v === "" ? null : v);

// ── "show interface brief": Port-channel table ───────────────────────────────────────────
export interface PortChannelBriefRow {
  name: string; // "po1"
  type: string | null; // "AGG"
  pvid: string | null;
  mode: string | null; // switchport mode of the port-channel itself, e.g. "access"
  status: string | null;
  reason: string | null;
  speed: string | null;
}

export const parsePortChannelBrief = (text: string): PortChannelBriefRow[] => {
  const rows: PortChannelBriefRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    if (!/^po\d+$/.test(c[0] ?? "") || c.length < 7) continue;
    rows.push({
      name: c[0]!, type: nul(c[1]), pvid: nul(c[2]), mode: nul(c[3]),
      status: nul(c[4]), reason: nul(c[5]), speed: nul(c[6]),
    });
  }
  return rows;
};

// ── "show interface brief": VLAN interface (SVI) table ───────────────────────────────────
export interface VlanInterfaceRow {
  name: string; // "vlan1"
  status: string | null;
  reason: string | null;
}

export const parseVlanInterfaces = (text: string): VlanInterfaceRow[] => {
  const rows: VlanInterfaceRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    if (!/^vlan\d+$/.test(c[0] ?? "") || c.length !== 3) continue;
    rows.push({ name: c[0]!, status: nul(c[1]), reason: nul(c[2]) });
  }
  return rows;
};

// ── "show port-channel" ──────────────────────────────────────────────────────────────────
export interface PortChannelMember {
  name: string; // "gigabitEthernet0/1"
  link: string | null; // "up" | "down" as printed after "link"
  memberState: string | null; // last column as printed (e.g. "Disable"); its meaning is not documented
}

export interface PortChannelGroup {
  name: string; // "po1"
  groupId: string; // "1"
  type: string | null; // "LACP" | "static"
  members: PortChannelMember[];
}

export interface PortChannelData {
  recognized: boolean; // false = output did not look like the verified format
  loadBalance: string | null;
  groups: PortChannelGroup[];
}

export const parseShowPortChannel = (text: string): PortChannelData => {
  const data: PortChannelData = { recognized: false, loadBalance: null, groups: [] };
  let group: PortChannelGroup | null = null;
  for (const line of lines(text)) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^Load balance:\s*(.+?)\s*$/))) {
      data.loadBalance = m[1]!;
      data.recognized = true;
    } else if ((m = line.match(/^Interface\s+(po(\d+))\s*$/))) {
      group = { name: m[1]!, groupId: m[2]!, type: null, members: [] };
      data.groups.push(group);
      data.recognized = true;
    } else if (group && (m = line.match(/^\s+Type:\s*(\S+)/))) {
      group.type = m[1]!;
    } else if (group && (m = line.match(/^\s+(\S*[Ee]thernet\d+\/\d+)\s+link\s+(\S+)(?:\s+(\S.*?))?\s*$/))) {
      group.members.push({ name: m[1]!, link: nul(m[2]), memberState: nul(m[3]) });
    }
  }
  return data;
};

// ── "show vlan all" ──────────────────────────────────────────────────────────────────────
export interface VlanRow {
  vlanId: number;
  name: string;
  state: string;
  hwStatus: string;
  untagged: string[]; // interface names as printed, including port-channels
  tagged: string[];
}

export interface VlanData {
  recognized: boolean;
  vlans: VlanRow[];
}

export const parseShowVlanAll = (text: string): VlanData => {
  const data: VlanData = { recognized: /^VLAN ID\s+Name\s+State/m.test(text.replace(/\r/g, "")), vlans: [] };
  if (!data.recognized) return data;
  let vlan: VlanRow | null = null;
  const addMembers = (row: VlanRow, part: string) => {
    for (const m of part.matchAll(/([A-Za-z][A-Za-z-]*\d+(?:\/\d+)*)\((u|t)\)/g))
      (m[2] === "t" ? row.tagged : row.untagged).push(m[1]!);
  };
  for (const line of lines(text)) {
    const start = line.match(/^(\d+)\s+(\S+)\s+(\S+)\s+(\S+)(.*)$/);
    if (start) {
      vlan = { vlanId: Number(start[1]), name: start[2]!, state: start[3]!, hwStatus: start[4]!, untagged: [], tagged: [] };
      data.vlans.push(vlan);
      addMembers(vlan, start[5] ?? "");
    } else if (vlan && /^\s/.test(line)) {
      addMembers(vlan, line); // continuation line of the member list
    }
  }
  return data;
};
