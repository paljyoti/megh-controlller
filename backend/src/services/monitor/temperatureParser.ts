// Parser for the read-only "show temperature" command (TR models). Real output:
//
//   Temperature: 65.0 C
//   Status: Normal
//   Warning trigger level: 120.0 C
//   Warning clear level: 115.0 C
//   System shutdown level: 125.0 C
//
// Every number is parsed strictly. A missing, non-numeric or implausible value becomes null,
// never 0 and never a guess, so the UI can simply leave that line out.

export interface TemperatureInfo {
  current: number | null;
  status: string | null;
  warningTrigger: number | null;
  warningClear: number | null;
  shutdown: number | null;
}

// Plausible range for a switch sensor / threshold in degrees Celsius.
const MIN_C = -100;
const MAX_C = 300;

const toCelsius = (raw: string | undefined): number | null => {
  if (raw === undefined) return null;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(?:°\s*)?C?\s*$/i.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= MIN_C && n <= MAX_C ? n : null;
};

export const parseTemperature = (text: string): TemperatureInfo => {
  const kv: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    kv[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  const status = kv["status"];
  return {
    current: toCelsius(kv["temperature"]),
    status: status ? status : null,
    warningTrigger: toCelsius(kv["warning trigger level"]),
    warningClear: toCelsius(kv["warning clear level"]),
    shutdown: toCelsius(kv["system shutdown level"]),
  };
};
