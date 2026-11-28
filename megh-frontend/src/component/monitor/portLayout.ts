// Pure data mapping and layout for the Monitor → Overview port panel.
//
// The switch does not report where a port sits on the front panel. Ports are shown in one row,
// ordered by slot and PORT NUMBER taken from the interface name (not by the order of the list):
// copper first, then fiber. Every property stays attached to its interface name.

export type PortState = "up" | "down" | "shutdown" | "error-down" | "unknown";
export type PortMedia = "copper" | "fiber" | null;

export interface PanelPort {
  name: string; // interface name exactly as the source reports it (long form)
  media: PortMedia; // null = the source does not report it
  state: PortState;
  agGroup: string | null; // aggregation group id; null = not a member OR not reported
  trunk: boolean | null; // null = no source reports it
  l3: boolean | null; // null = no source reports it
  details: [string, string][];
}

export const STATE_LABEL: Record<PortState, string> = {
  up: "Up",
  down: "Link down",
  shutdown: "Shutdown",
  "error-down": "Error-down",
  unknown: "State unknown",
};

// A plain "down" is only Down. Shutdown and Error-down need the switch's own reason code
// (legend of "show interface brief": AD = Admin Down, ED = ErrDisabled).
export const stateFrom = (status: string | null, reason: string | null): PortState => {
  const code = reason?.trim().toUpperCase();
  if (code === "AD") return "shutdown";
  if (code === "ED") return "error-down";
  const s = status?.trim().toLowerCase();
  return s === "up" || s === "down" ? s : "unknown";
};

export const mediaFrom = (type: string | null): PortMedia => {
  const t = type?.trim().toLowerCase();
  return t === "copper" || t === "fiber" ? t : null;
};

// "Port Ch #" column of "show interface brief": "(P)1" → group "1", "--" (null) → none.
export const agGroupFrom = (portChannel: string | null): string | null => portChannel?.trim().match(/(\d+)$/)?.[1] ?? null;

export interface ParsedName {
  type: string; // "gigabitEthernet"
  slot: string; // "0" in gigabitEthernet0/7, "1/0" in x1/0/7, "" if there is none
  port: number;
}

export const parsePortName = (name: string): ParsedName | null => {
  const m = name.trim().match(/^(.*?[^\d/])\s?((?:\d+\/)*)(\d+)$/);
  return m ? { type: m[1]!, slot: m[2]!.replace(/\/$/, ""), port: Number(m[3]) } : null;
};

export const PORTS_PER_GROUP = 4; // small gap after every four ports

// Returns the copper, fiber and "media not reported" blocks (empty ones left out), each split
// into groups of four.
export const buildLayout = (ports: PanelPort[]): PanelPort[][][] => {
  const order = (a: PanelPort, b: PanelPort) => {
    const x = parsePortName(a.name);
    const y = parsePortName(b.name);
    if (!x || !y) return x ? -1 : y ? 1 : a.name.localeCompare(b.name);
    return x.slot.localeCompare(y.slot, undefined, { numeric: true }) || x.port - y.port || x.type.localeCompare(y.type);
  };
  return (["copper", "fiber", null] as PortMedia[])
    .map((media) => ports.filter((p) => p.media === media).sort(order))
    .filter((block) => block.length > 0)
    .map((block) =>
      Array.from({ length: Math.ceil(block.length / PORTS_PER_GROUP) }, (_, i) =>
        block.slice(i * PORTS_PER_GROUP, (i + 1) * PORTS_PER_GROUP),
      ),
    );
};

// The number printed on a port. If two ports end in the same number, slot/port is shown.
export const portLabels = (ports: PanelPort[]): Map<string, string> => {
  const parsed = ports.map((p) => ({ name: p.name, parsed: parsePortName(p.name) }));
  const seen = new Map<number, number>();
  parsed.forEach(({ parsed: x }) => x && seen.set(x.port, (seen.get(x.port) ?? 0) + 1));
  return new Map(
    parsed.map(({ name, parsed: x }) => [
      name,
      !x ? name : seen.get(x.port)! > 1 && x.slot ? `${x.slot}/${x.port}` : String(x.port),
    ]),
  );
};
