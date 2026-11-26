import type { CommandSpec } from "../types.js";
import { bool, cfg, fail, int, ipv4, optInt, secret } from "./tr.js";
import type { ActionBuilder, Body, SecretSpec } from "./tr.js";

// Maintenance: Syslog Server, SNMP, User Management, File Management (TR-S2528D-2AC guide: ch.7
// logging, ch.28 SNMP, ch.1.6 local users, ch.1.3 config export).
// System Configuration, IP Management and Time Management reuse the existing System / L3 pages.
// Deliberately NOT here (risky, per the project owner): firmware upgrade, configuration
// import/restore, factory reset. Same rules as tr.ts: strict validation, no guessed commands.

const exec = (command: string): CommandSpec => ({ command, mode: "exec" });
const oneOf = <T extends string>(b: Body, key: string, allowed: readonly T[]): T => {
  if (typeof b[key] !== "string" || !allowed.includes(b[key] as T)) return fail(`${key} must be one of ${allowed.join(", ")}`);
  return b[key] as T;
};
const word = (b: Body, key: string, max = 32): string => {
  const v = b[key];
  if (typeof v !== "string" || v.length > max || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(v)) return fail(`${key} must be letters, digits, . _ - (max ${max})`);
  return v;
};
const SLOTS = ["1", "2", "3"] as const;
const slotWord = (b: Body): string => {
  const s = oneOf(b, "slot", SLOTS);
  return s === "1" ? "" : s === "2" ? " second" : " third";
};
const OID = /^\.?\d+(\.\d+)*$/;
const oid = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !OID.test(v) || v.length > 128) return fail(`${key} must be a dotted OID such as 1.3.6.1.2.1`);
  return v;
};

export const MAINT_ACTIONS: Record<string, ActionBuilder> = {
  // ── Syslog — chapter 7 ─────────────────────────────────────────────────────────────────────
  "syslog.server.set": (b) => {
    const port = optInt(b, "port", 1, 65535);
    return [cfg(`logging server${slotWord(b)} ${ipv4(b, "ip")}${port !== undefined ? ` udp-port ${port}` : ""}`)];
  },
  "syslog.server.remove": (b) => [cfg(`no logging server${slotWord(b)}`)],
  "syslog.level": (b) => {
    const l = optInt(b, "level", 0, 7);
    return [cfg(l === undefined ? "no logging trap" : `logging trap ${l}`)];
  },
  "syslog.rateLimit": (b) =>
    b.interval === undefined && b.burst === undefined
      ? [cfg("no logging rate-limit")]
      : [cfg(`logging rate-limit interval ${int(b, "interval", 1, 30)} burst ${int(b, "burst", 1, 1000)}`)],
  "syslog.buffer": (b) => {
    const n = optInt(b, "size", 64, 4096);
    return [cfg(n === undefined ? "no logging buffer" : `logging buffer ${n}`)];
  },
  "syslog.clear": () => [exec("clear logging")],

  // ── SNMP — chapter 28 ──────────────────────────────────────────────────────────────────────
  "snmp.community.add": (b) => [cfg(`snmp-server community ${word(b, "name")}${b.readOnly === true ? " ro" : ""}`)],
  "snmp.community.remove": (b) => [cfg(`no snmp-server community ${word(b, "name")}`)],
  "snmp.view.add": (b) => [cfg(`snmp-server view ${word(b, "name")} ${oneOf(b, "mode", ["include", "exclude"] as const)} ${oid(b, "oid")}`)],
  "snmp.view.remove": (b) => [cfg(`no snmp-server view ${word(b, "name")}`)],
  "snmp.group.set": (b) => {
    const v = oneOf(b, "version", ["v1", "v2c", "v3"] as const);
    const level = v === "v3" ? ` ${oneOf(b, "level", ["noAuthNoPriv", "authNoPriv", "authPriv"] as const)}` : "";
    return [cfg(`snmp-server group ${word(b, "name")} ${v}${level} read ${word(b, "read")} write ${word(b, "write")}`)];
  },
  "snmp.group.remove": (b) => [cfg(`no snmp-server group ${word(b, "name")}`)],
  "snmp.user.add": (b) => {
    const base = `snmp-server user ${word(b, "name")} group ${word(b, "group")} auth ${oneOf(b, "auth", ["md5", "sha"] as const)}`;
    const tail = ` priv ${oneOf(b, "priv", ["aes", "des"] as const)}`;
    return [{ ...cfg(`${base} ${secret(b, "authPass")}${tail} ${secret(b, "privPass")}`), redacted: `${base} ****${tail} ****` }];
  },
  "snmp.user.remove": (b) => [cfg(`no snmp-server user ${word(b, "name")}`)],
  "snmp.host.add": (b) => {
    const ip = ipv4(b, "ip");
    const kind = oneOf(b, "kind", ["informs", "traps"] as const);
    const v = oneOf(b, "version", ["v1", "v2c", "v3"] as const);
    if (v === "v3") return [cfg(`snmp-server host ${ip} ${kind} v3 ${oneOf(b, "level", ["noAuthNoPriv", "authNoPriv", "authPriv"] as const)} user ${word(b, "user")}`)];
    return [{ ...cfg(`snmp-server host ${ip} ${kind} ${v} community ${word(b, "community")}`), redacted: `snmp-server host ${ip} ${kind} ${v} community ****` }];
  },
  "snmp.host.remove": (b) => [cfg(`no snmp-server host ${ipv4(b, "ip")}`)],

  // ── User Management — chapter 1.6 ──────────────────────────────────────────────────────────
  // `username NAME [privilege N] [password LINE]`: creates the user, or modifies it if it exists.
  // Guards: the built-in "admin" keeps privilege 15 (it cannot lock the platform out of config mode).
  "users.set": (b) => {
    const name = word(b, "name");
    const priv = optInt(b, "privilege", 0, 15);
    const hasPw = typeof b.password === "string" && b.password !== "";
    if (priv === undefined && !hasPw) return fail("provide a password and/or a privilege level");
    if (name === "admin" && priv !== undefined && priv !== 15) return fail("the admin user must keep privilege 15");
    const base = `username ${name}${priv !== undefined ? ` privilege ${priv}` : ""}`;
    if (!hasPw) return [cfg(base)];
    const pw = typeof b.password === "string" && /^[\x21-\x7E]{1,32}$/.test(b.password) ? b.password : fail("password must be 1-32 printable characters without spaces");
    return [{ ...cfg(`${base} password ${pw}`), redacted: `${base} password ******` }];
  },
  "users.delete": (b) => {
    const name = word(b, "name");
    if (name === "admin") return fail("the admin user cannot be deleted");
    return [cfg(`no username ${name}`)];
  },

  // ── File Management — chapter 1.3 (export only: non-destructive) ───────────────────────────
  "file.exportConfig": (b) => {
    const proto = oneOf(b, "protocol", ["tftp", "ftp"] as const);
    const file = b.file;
    if (typeof file !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(file) || file.includes("..")) return fail("file must be a plain file name (letters, digits, . _ -)");
    return [exec(`copy startup-config ${proto} ${proto}://${ipv4(b, "ip")}/${file}`)];
  },
};

type Query = Record<string, unknown>;
export const MAINT_SHOW: Record<string, (x: Query) => Record<string, string>> = {
  syslog: (x) => {
    const n = Number(x.last);
    return {
      summary: "show logging summary",
      ...(x.last !== undefined && x.last !== "" && Number.isInteger(n) && n >= 1 && n <= 500 ? { last: `show logging last ${n}` } : {}),
    };
  },
  // No documented "show snmp"/"show users" list for accounts: read the saved config and pick lines.
  snmp: () => ({ config: "show running-config" }),
  users: () => ({ config: "show running-config", online: "show users" }),
  files: () => ({ version: "show version" }),
};

// Lines from `show running-config` that start with a given keyword (snmp-server / username).
export const pickConfigLines = (text: string, keyword: string): string[] =>
  text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter((l) => l === keyword || l.startsWith(`${keyword} `));
// A username line may contain a password hash: show only the name and privilege.
export const parseUsers = (text: string): { name: string; privilege: string | null }[] =>
  pickConfigLines(text, "username").map((l) => {
    const c = l.split(/\s+/);
    const i = c.indexOf("privilege");
    return { name: c[1] ?? "", privilege: i >= 0 ? (c[i + 1] ?? null) : null };
  });
export type { SecretSpec };
