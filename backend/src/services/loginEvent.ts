import { isIP } from "node:net";
import type { LoginEventStatus, Role } from "@prisma/client";
import type { Request } from "express";
import prisma from "../db/client.js";

type LoginIdentity = {
  id: string;
  name: string;
  email: string;
  role: Role;
  orgs: { id: string; name: string } | null;
};

const browsers = [
  { name: "Edge", pattern: /\bEdg(?:A|iOS)?\//i },
  { name: "Opera", pattern: /\b(?:OPR|Opera)\//i },
  { name: "Samsung Internet", pattern: /\bSamsungBrowser\//i },
  { name: "Firefox", pattern: /\b(?:Firefox|FxiOS)\//i },
  { name: "Chrome", pattern: /\b(?:Chrome|CriOS|Chromium)\//i },
  { name: "Safari", pattern: /\bSafari\//i },
];
const platforms = [
  { name: "Android", pattern: /\bAndroid\b/i },
  { name: "iOS / iPadOS", pattern: /\b(?:iPhone|iPad|iPod)\b/i },
  { name: "Windows", pattern: /\bWindows\b/i },
  { name: "macOS", pattern: /\bMacintosh\b/i },
  { name: "ChromeOS", pattern: /\bCrOS\b/i },
  { name: "Linux", pattern: /\bLinux\b/i },
];

const describeClient = (userAgent: string) => [
  browsers.find(({ pattern }) => pattern.test(userAgent))?.name,
  platforms.find(({ pattern }) => pattern.test(userAgent))?.name,
].filter(Boolean).join(" / ") || null;

// Audit writes run independently of the login response. Unknown accounts get no identity
// snapshot, and the submitted identifier, raw headers and credentials never enter the audit row.
export const recordLoginEvent = async (req: Request, status: LoginEventStatus, user: LoginIdentity | null) => {
  try {
    const ip = req.ip;
    await prisma.loginEvent.create({
      data: {
        occurredAt: new Date(),
        status,
        userId: user?.id ?? null,
        userName: user?.name ?? null,
        email: user?.email ?? null,
        role: user?.role ?? null,
        organizationId: user?.orgs?.id ?? null,
        organizationName: user?.orgs?.name ?? null,
        ipAddress: ip && ip.length <= 45 && isIP(ip) ? ip : null,
        clientInfo: describeClient(req.get("User-Agent") ?? ""),
      },
    });
  } catch {
    console.error("[login history] Failed to persist a login event");
  }
};
