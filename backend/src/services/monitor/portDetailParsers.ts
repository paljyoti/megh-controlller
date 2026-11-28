// Parsers for the on-demand Monitor detail views (read-only "show" output).
//
// Written against raw output from a real TR-MS2910-P (tests/fixtures/monitor/):
//   interface_gi0_1 / interface_gi0_7 / interface_te0_9  ("show interface <port>")
//   switchport_gi0_7 / switchport_po1                    ("show interface switchport <port>")
//   interface_vlan1                                      ("show interface vlan 1")
//   lacp_1 / lacp_counter_1                              ("show lacp 1", "show lacp counter 1")
// Values are returned as printed. When output does not look like the captured format,
// `recognized` is false and the raw text is returned so it can be shown unchanged.

const clean = (text: string): string => text.replace(/\r/g, "");
const first = (text: string, re: RegExp): string | null => text.match(re)?.[1]?.trim() || null;
const rawUnless = (recognized: boolean, text: string): string | null => (recognized ? null : clean(text).trimEnd());

// ── show interface <port> ────────────────────────────────────────────────────────────────
export interface InterfaceDetail {
  recognized: boolean;
  raw: string | null; // only when not recognized
  name: string | null; // as printed, so the caller can check it is the port it asked for
  portMode: string | null;
  medium: string | null;
  adminStatus: string | null; // as printed, e.g. "no shutdown"
  linkStatus: string | null;
  bandwidth: string | null;
  speed: string | null; // operating values; only printed while the link is up
  duplex: string | null;
}

export const parseShowInterface = (text: string): InterfaceDetail => {
  // Configured and operating values use the same labels, so the two parts are read separately.
  const [configured = "", status = ""] = clean(text).split(/^\s*Interface status:\s*$/m);
  const name = first(configured, /^Interface ((?:gigabitEthernet|tengigabitEthernet|tenGigabitEthernet)\d+\/\d+)\s*$/m);
  const portMode = first(configured, /^\s*Port Mode is (.+)$/m);
  const recognized = name !== null && portMode !== null;
  return {
    recognized,
    raw: rawUnless(recognized, text),
    name,
    portMode,
    medium: first(configured, /^\s*Medium:\s*(\S+)/m),
    adminStatus: first(configured, /^\s*Medium:.*?\sadmin status:\s*(.+)$/m),
    linkStatus: first(status, /^\s*Link status:\s*(\S+)/m),
    bandwidth: first(status, /^\s*Link status:.*?\sBandwidth:\s*(\S+)/m),
    speed: first(status, /^\s*Speed:\s*(\S+)/m),
    duplex: first(status, /^\s*Speed:.*?\sDuplex:\s*(\S+)/m),
  };
};

// ── show interface switchport <port> ─────────────────────────────────────────────────────
export interface SwitchportDetail {
  recognized: boolean;
  raw: string | null;
  name: string | null;
  mode: string | null;
  defaultVlan: string | null;
  configuredVlans: string | null; // kept as text: the multi-VLAN layout has not been seen
}

export const parseShowSwitchport = (text: string): SwitchportDetail => {
  const t = clean(text);
  const name = first(t, /^\s*Interface name\s*:\s*(\S+)/m);
  const mode = first(t, /^\s*Switchport mode\s*:\s*(.+)$/m);
  const recognized = name !== null && mode !== null;
  // Everything up to the closing ruler, so a wrapped VLAN list is not cut off.
  const vlans = t.match(/^\s*Configured Vlans\s*:([\s\S]*?)(?:^\s*-{5,}|(?![\s\S]))/m)?.[1]?.replace(/\s+/g, " ").trim();
  return {
    recognized,
    raw: rawUnless(recognized, text),
    name,
    mode,
    defaultVlan: first(t, /^\s*Default Vlan\s*:\s*(\S+)/m),
    configuredVlans: vlans || null,
  };
};

// ── show interface vlan <id> ─────────────────────────────────────────────────────────────
export interface SviDetail {
  recognized: boolean;
  raw: string | null;
  name: string | null; // "vlan1"
  portMode: string | null;
  linkStatus: string | null;
  noSwitchport: boolean | null; // true when the line is printed; its absence proves nothing
  addresses: { address: string; broadcast: string | null }[];
}

export const parseSviInterface = (text: string): SviDetail => {
  const t = clean(text);
  const name = first(t, /^Interface (vlan\d+)\s*$/m);
  const recognized = name !== null && /^\s*Hardware is SVI\b/m.test(t);
  const addresses = [...t.matchAll(/^\s*inet\s+(\d+\.\d+\.\d+\.\d+\/\d+)(?:\s+broadcast\s+(\S+))?/gm)].map((m) => ({
    address: m[1]!,
    broadcast: m[2] ?? null,
  }));
  return {
    recognized,
    // Also kept when no address line matched, so nothing the switch printed is hidden.
    raw: rawUnless(recognized && addresses.length > 0, text),
    name,
    portMode: first(t, /^\s*Port Mode is (.+)$/m),
    linkStatus: first(t, /^\s*Link status:\s*(\S+)/m),
    noSwitchport: /^\s*no switchport\s*$/m.test(t) ? true : null,
    addresses: recognized ? addresses : [],
  };
};

// ── show lacp <group> ────────────────────────────────────────────────────────────────────
export interface LacpDetail {
  recognized: boolean;
  aggregator: string | null; // "po1"
  adminKey: string | null;
  operKey: string | null;
  partnerLagId: string | null;
  partnerOperKey: string | null;
  // "none" only for the captured all-zero partner. A negotiated partner's output has not been
  // seen, so anything else is "unknown" and must be read from the raw text.
  partner: "none" | "unknown";
  raw: string;
}

const NO_PARTNER_ID = "0x0000,00-00-00-00-00-00,0x0000";

export const parseShowLacp = (text: string): LacpDetail => {
  const body = clean(text).split("\n").map((l) => l.trim()).filter(Boolean);
  const head = body[0]?.match(/^% Aggregator (po\d+) \d+ Admin Key: (\S+) - Oper Key (\S+)$/);
  const lagId = body[1]?.match(/^% Partner LAG ID: (\S+)$/)?.[1] ?? null;
  const partnerKey = body[2]?.match(/^% Partner Oper Key (\S+)$/)?.[1] ?? null;
  const recognized = !!head && lagId !== null && partnerKey !== null && body.length === 3;
  return {
    recognized,
    aggregator: head?.[1] ?? null,
    adminKey: head?.[2] ?? null,
    operKey: head?.[3] ?? null,
    partnerLagId: lagId,
    partnerOperKey: partnerKey,
    partner: recognized && lagId === NO_PARTNER_ID && partnerKey === "0000" ? "none" : "unknown",
    raw: clean(text).trimEnd(),
  };
};

// "show lacp counter <group>" is deliberately NOT parsed into per-port values. In the captured
// output the port name runs into the first counter ("gigabitEthernet0/10  0 0 ..." under seven
// more columns), so a row cannot be mapped to a port without guessing. It is returned verbatim.
export const rawLacpCounter = (text: string): string => clean(text).trimEnd();
