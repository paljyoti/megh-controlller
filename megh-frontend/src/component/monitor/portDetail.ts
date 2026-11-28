// Applies on-demand interface details to a port's rows and Trunk / L3 tags. Pure functions.
// A tag is set only when the switch itself reports that mode.
import type { PortDetailData } from "../../services/monitorApi";
import { UNAVAILABLE, portKey } from "./portConfig";

// Only these interface names have an on-demand detail command.
export const canLoadDetail = (name: string) => /^(gigabitEthernet|tenGigabitEthernet)\d{1,2}\/\d{1,3}$/i.test(name);

const NOT_LOADED = "Not loaded";

const usable = <T extends { recognized: boolean; name: string | null }>(part: T | null, port: string): T | null =>
  // The output must be in the verified format AND be about the port that was asked for.
  part && part.recognized && part.name !== null && portKey(part.name) === portKey(port) ? part : null;

export const describePortDetail = (port: string, data: PortDetailData | null) => {
  if (!data)
    return {
      trunk: null as boolean | null,
      l3: null as boolean | null,
      rows: ["Port mode", "Default VLAN", "Configured VLANs", "Trunk configuration", "L3 configuration"].map(
        (k): [string, string] => [k, NOT_LOADED],
      ),
      adminStatus: null as string | null,
      raw: [] as { title: string; text: string }[],
    };

  const iface = usable(data.interface, port);
  const sw = usable(data.switchport, port);
  const modes = [iface?.portMode, sw?.mode].filter((m): m is string => !!m);
  const distinct = [...new Set(modes.map((m) => m.toLowerCase()))];
  // If the two commands disagree, both are shown and no tag is set.
  const mode = distinct.length === 1 ? distinct[0]! : null;
  const portMode =
    distinct.length > 1 ? `show interface: ${iface!.portMode} / switchport: ${sw!.mode}` : (modes[0] ?? UNAVAILABLE);

  const vlan = (value: string | null | undefined) =>
    data.switchportSupported ? (value ?? UNAVAILABLE) : `${UNAVAILABLE} (command not verified for ten-gigabit ports)`;
  const trunkText =
    mode === "trunk" ? "Port mode is trunk" : mode === "access" || mode === "router" ? `Not a trunk (mode: ${modes[0]})` : UNAVAILABLE;
  const l3Text =
    mode === "router" ? "Port mode is Router" : mode === "access" || mode === "trunk" ? `Not a routed port (mode: ${modes[0]})` : UNAVAILABLE;

  const raw: { title: string; text: string }[] = [];
  const keepRaw = (title: string, part: { raw: string | null } | null, ok: unknown) => {
    if (part && !ok) raw.push({ title, text: part.raw ?? "Output is for a different interface than the one requested." });
  };
  keepRaw("show interface", data.interface, iface);
  keepRaw("show interface switchport", data.switchport, sw);

  return {
    trunk: mode === "trunk" ? true : null,
    l3: mode === "router" ? true : null,
    rows: [
      ["Port mode", portMode],
      ["Default VLAN", vlan(sw?.defaultVlan)],
      ["Configured VLANs", vlan(sw?.configuredVlans)],
      ["Trunk configuration", trunkText],
      ["L3 configuration", l3Text],
    ] as [string, string][],
    adminStatus: iface?.adminStatus ?? null,
    raw,
  };
};
