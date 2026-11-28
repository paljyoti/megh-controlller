// On-demand Monitor sections that take ONE parameter (a port, a channel group or a VLAN id).
// They run only when the user presses the matching button. The parameter is user input that
// becomes part of a CLI command, so it is accepted only if it matches a strict format; the
// command text is then rebuilt from the matched parts, never from the raw input.
import {
  parseShowInterface, parseShowSwitchport, parseSviInterface, parseShowLacp, rawLacpCounter,
} from "./portDetailParsers.js";

export interface DetailSectionDef {
  commands: Record<string, string>;
  build: (out: Record<string, string>) => unknown;
}

export type DetailResolution = { ok: true; def: DetailSectionDef } | { ok: false; message: string };

const PORT = /^(gigabitEthernet|tenGigabitEthernet|tengigabitEthernet)(0|[1-9]\d?)\/([1-9]\d{0,2})$/;

const integerIn = (value: string, max: number): number | null =>
  /^[1-9]\d{0,4}$/.test(value) && Number(value) <= max ? Number(value) : null;

const part = <T>(output: string | undefined, parse: (text: string) => T): T | null =>
  output === undefined ? null : parse(output); // null = that command failed or was not run

const portDetail = (value: string): DetailResolution => {
  const m = PORT.exec(value);
  if (!m) return { ok: false, message: "port must look like gigabitEthernet0/1 or tenGigabitEthernet0/9" };
  const tenGigabit = m[1] !== "gigabitEthernet";
  // Forms run on the switch: "show interface gigabitEthernet 0/1" and
  // "show interface tengigabitEthernet 0/9" (space before the number, lower-case "tengigabit").
  const cliPort = `${tenGigabit ? "tengigabitEthernet" : "gigabitEthernet"} ${m[2]}/${m[3]}`;
  const commands: Record<string, string> = { interface: `show interface ${cliPort}` };
  // "show interface switchport" has only been verified for gigabitEthernet (and po).
  if (!tenGigabit) commands.switchport = `show interface switchport ${cliPort}`;
  return {
    ok: true,
    def: {
      commands,
      build: (o) => ({
        port: value,
        interface: part(o.interface, parseShowInterface),
        switchport: part(o.switchport, parseShowSwitchport),
        switchportSupported: !tenGigabit,
      }),
    },
  };
};

const lacp = (value: string): DetailResolution => {
  const group = integerIn(value, 65535);
  if (group === null) return { ok: false, message: "group must be a channel-group number (1-65535)" };
  return {
    ok: true,
    def: {
      commands: { lacp: `show lacp ${group}`, counter: `show lacp counter ${group}` },
      build: (o) => ({ group, lacp: part(o.lacp, parseShowLacp), counterRaw: part(o.counter, rawLacpCounter) }),
    },
  };
};

const svi = (value: string): DetailResolution => {
  const vlan = integerIn(value, 4094);
  if (vlan === null) return { ok: false, message: "vlan must be a VLAN id (1-4094)" };
  return {
    ok: true,
    def: {
      commands: { svi: `show interface vlan ${vlan}` },
      build: (o) => ({ vlan, svi: part(o.svi, parseSviInterface) }),
    },
  };
};

const DETAIL_SECTIONS = {
  portdetail: { param: "port", resolve: portDetail },
  lacp: { param: "group", resolve: lacp },
  svi: { param: "vlan", resolve: svi },
} as const;

export type DetailSectionKey = keyof typeof DETAIL_SECTIONS;

export const isDetailSection = (s: string): s is DetailSectionKey => Object.hasOwn(DETAIL_SECTIONS, s);

export const resolveDetailSection = (section: DetailSectionKey, query: Record<string, unknown>): DetailResolution => {
  const { param, resolve } = DETAIL_SECTIONS[section];
  const value = query[param];
  // Arrays/objects (?port=a&port=b) are rejected, not coerced to a string.
  if (typeof value !== "string") return { ok: false, message: `${param} is required` };
  return resolve(value);
};
