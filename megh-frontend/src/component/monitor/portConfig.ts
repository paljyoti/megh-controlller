// Joins the "portconfig" Monitor data (show port-channel, show vlan all) onto a port by its
// interface name. Pure functions; nothing is inferred beyond what those outputs list.
import type { LacpData, PortConfigData } from "../../services/monitorApi";
import type { DetailState } from "./detailStore";

export type PortConfigSource = PortConfigData | "loading" | null; // null = could not be read

export const NOT_REPORTED = "Not reported";
export const UNAVAILABLE = "Unavailable";

// "GiE0/1", "gigabitEthernet0/1" are one port; the switch also varies the capitals
// ("tengigabitEthernet" in one command, "tenGigabitEthernet" elsewhere).
export const portKey = (name: string) =>
  name.trim().toLowerCase().replace(/^gie(?=\d)/, "gigabitethernet").replace(/^tee(?=\d)/, "tengigabitethernet");

export const findMembership = (source: PortConfigSource, name: string) => {
  if (!source || source === "loading" || !source.portChannel?.recognized) return null;
  for (const group of source.portChannel.groups) {
    const member = group.members.find((m) => portKey(m.name) === portKey(name));
    if (member) return { group, member };
  }
  return null;
};

export const vlanMembership = (source: PortConfigSource, name: string) => {
  if (!source || source === "loading" || !source.vlan?.recognized) return null;
  const ids = (field: "untagged" | "tagged") =>
    source.vlan!.vlans.filter((v) => v[field].some((n) => portKey(n) === portKey(name))).map((v) => v.vlanId);
  return { untagged: ids("untagged"), tagged: ids("tagged") };
};

export const isNonLacpType = (type: string | null | undefined) => !!type && type.toLowerCase() !== "lacp";

// Partner status of the whole port channel, from "Check LACP" (show lacp <group>). It says nothing
// about any single member. Only the captured all-zero-partner output is interpreted.
export const aggregateLacpStatus = (
  channel: string, // "po1"
  type: string | null | undefined,
  check: DetailState<LacpData> | undefined,
): string => {
  if (isNonLacpType(type)) return "Not applicable (not an LACP group)";
  if (!check) return "Not checked";
  if (check.status === "loading") return "Checking...";
  if (check.status === "error") return `${UNAVAILABLE} (check failed)`;
  const lacp = check.data.lacp;
  if (!lacp) return `${UNAVAILABLE} (check failed)`;
  return lacp.aggregator === channel && lacp.partner === "none"
    ? "No partner reported (not negotiated)"
    : `${UNAVAILABLE} (see switch output)`;
};

export const aggregateLacpLabel = (group: string) => `po${group} LACP partner (whole port channel)`;
export const MEMBER_LACP_LABEL = "LACP negotiation (this member port)";

// briefGroup is the group number from the "Port Ch #" column of "show interface brief".
export const describePortConfig = (name: string, briefGroup: string | null, source: PortConfigSource) => {
  const missing = source === "loading" ? "Loading..." : UNAVAILABLE;
  const found = findMembership(source, name);
  const agGroup = briefGroup ?? found?.group.groupId ?? null;
  const rows: [string, string][] = [["AG membership (configured)", agGroup ? `Group ${agGroup} (po${agGroup})` : "Not a member"]];

  if (agGroup) {
    const type = found?.group.type ?? null;
    rows.push(
      ["Aggregator type", type ?? missing],
      ["Member link (port-channel)", found?.member.link ?? missing],
      ["Member state (as the switch prints it)", found ? (found.member.memberState ?? NOT_REPORTED) : missing],
      // Configured membership, the channel's partner status and a member's own negotiation are
      // three different things. The panel updates the channel row after "Check LACP". No output
      // reports negotiation per member, so that row never takes the channel's status.
      [aggregateLacpLabel(agGroup), aggregateLacpStatus(`po${agGroup}`, type, undefined)],
      [MEMBER_LACP_LABEL, isNonLacpType(type) ? "Not applicable (not an LACP group)" : UNAVAILABLE],
    );
  }

  const vlans = vlanMembership(source, name);
  const list = (ids: number[]) => (ids.length ? ids.join(", ") : "None listed");
  rows.push(
    ["Untagged VLANs", vlans ? list(vlans.untagged) : missing],
    ["Tagged VLANs", vlans ? list(vlans.tagged) : missing],
    // Placeholders: the panel replaces these with the "Load interface details" result (see
    // portDetail.ts). VLAN tagging alone does not tell the port mode, so nothing is derived here.
    ["Port mode", NOT_REPORTED],
    ["Default VLAN", NOT_REPORTED],
    ["Trunk configuration", NOT_REPORTED],
    ["L3 configuration", NOT_REPORTED],
  );
  return { agGroup, rows };
};
