import { useState } from "react";
import { FeaturePage } from "../advanced/advancedShared";
import type { CardDef, FieldDef } from "../advanced/advancedShared";
import { Card, Field, RawOutput } from "../config/configExtraShared";
import { btnCls, errMsg, inputCls } from "../config/configExtraHelpers";
import { api } from "../../services/api";

// Diagnosis: Network Utility (ping / traceroute) and Transceiver Information (optical module DDM).
// Commands from the TR-S2528D-2AC guide, chapter 34. Cable Detect and One-click Collection have no
// documented CLI yet.

export const NetworkUtilityPage = ({ deviceId }: { deviceId?: string }) => {
  const [tool, setTool] = useState<"ping" | "traceroute">("ping");
  const [ipv6, setIpv6] = useState(false);
  const [address, setAddress] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [output, setOutput] = useState("");

  const run = async () => {
    if (!deviceId) return;
    setRunning(true);
    setError("");
    setOutput("");
    try {
      const res = await api.runConfigExtra(deviceId, "diag", tool, { address: address.trim(), ipv6 });
      const out = (res.data.data.outputs as string[] | undefined)?.join("\n") ?? "";
      setOutput(out || "(the switch returned no output)");
    } catch (err) {
      setError(errMsg(err, `${tool} failed`));
    } finally {
      setRunning(false);
    }
  };

  if (!deviceId) return <p className="text-gray-400 dark:text-gray-500 text-sm">No device selected</p>;
  return (
    <div>
      <Card title="Network Utility">
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
          Runs ping / traceroute from the switch itself, to a host it can reach. It can take up to 45 seconds; do not close the page meanwhile.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Tool">
            <select value={tool} onChange={(e) => setTool(e.target.value as "ping" | "traceroute")} className={inputCls}>
              <option value="ping">Ping</option>
              <option value="traceroute">Traceroute</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 pb-2">
            <input type="checkbox" checked={ipv6} onChange={(e) => setIpv6(e.target.checked)} /> IPv6
          </label>
          <Field label="Address">
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={ipv6 ? "fe80::1" : "8.8.8.8"} className={inputCls} />
          </Field>
          <button disabled={running || !address.trim()} onClick={run} className={btnCls}>{running ? "Running..." : "Run"}</button>
        </div>
      </Card>
      {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
      {output && <RawOutput text={output} />}
    </div>
  );
};

const NUM = (name: string, label: string, optional = true): FieldDef => ({ name, label, kind: "number", optional });

export const TransceiverPage = ({ deviceId }: { deviceId?: string }) => {
  const cards: CardDef[] = [
    {
      title: "Monitor on Port", hint: "Periodically checks the optical module. Disabled by default.", feature: "transceiver",
      fields: [{ name: "port", label: "Port", kind: "target" }],
      actions: [{ label: "Enable", action: "monitor", fixed: { enabled: true } }, { label: "Disable", action: "monitor", fixed: { enabled: false }, danger: true }],
    },
    {
      title: "Monitor Interval", hint: "1-1440 minutes (default 15).", feature: "transceiver",
      fields: [{ name: "minutes", label: "Minutes", kind: "number", min: 1, max: 1440, optional: true }],
      actions: [{ label: "Set", action: "interval" }, { label: "Default", action: "interval", only: [], danger: true }],
    },
    {
      title: "Alarm Thresholds (advanced)", feature: "transceiver",
      hint: "The module's own defaults are normally correct, so changing them is not recommended. Ranges: temperature -255..255 C, voltage 0..5 V, bias 0..500 mA, RX/TX power -40..10 dBm. High alarm >= high warn, low warn >= low alarm. Remove restores the module default.",
      fields: [
        { name: "port", label: "Port", kind: "target" },
        { name: "kind", label: "Measure", kind: "select", options: ["temperature", "voltage", "bias", "rxPower", "txPower"] },
        NUM("highAlarm", "High alarm"), NUM("highWarn", "High warn"), NUM("lowWarn", "Low warn"), NUM("lowAlarm", "Low alarm"),
      ],
      actions: [
        { label: "Set thresholds", action: "threshold" },
        { label: "Remove", action: "threshold", fixed: { remove: true }, only: ["port", "kind"], danger: true, confirm: "Restore the module's default thresholds for this port?" },
      ],
    },
  ];
  return (
    <FeaturePage
      deviceId={deviceId}
      section="transceiver"
      cards={cards}
      queryFields={[
        { name: "port", label: "Port (all if empty)", kind: "port" },
        { name: "view", label: "View", kind: "select", options: ["ddm", "info", "threshold"] },
      ]}
      shows={[{ key: "out", title: "Optical module (ddm = live readings, info = full module details, threshold = alarm limits)" }]}
    />
  );
};

// Cable Detect: "cable-detect" on an interface, then "show cable-detect interface <name>" (or
// "interfaces" for all). The result format has not been captured yet, so it is shown as the switch prints it.
export const CableDetectPage = ({ deviceId }: { deviceId?: string }) => (
  <FeaturePage
    deviceId={deviceId}
    section="cable"
    cards={[
      {
        title: "Detect Cable", feature: "cable",
        hint: "Starts a cable check on the port. The link on that port may drop for a few seconds, so do not run it on the uplink or on a port in use. Then choose the port under Status and press Show to read the result.",
        fields: [{ name: "port", label: "Port", kind: "port" }],
        actions: [{ label: "Detect", action: "detect", confirm: "Run cable detection on this port? Its link may drop briefly." }],
      },
    ]}
    queryFields={[{ name: "port", label: "Port (all ports if empty)", kind: "port" }]}
    shows={[{ key: "out", title: "Raw output from the switch" }]}
    extra={(d) =>
      d?.cable && d.cable.length > 0 ? (
        <div className="mb-4 space-y-3">
          {d.cable.map((c) => (
            <div key={c.interface}>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">{c.interface}</p>
              <table className="text-sm">
                <thead><tr className="text-left text-gray-500 dark:text-gray-400"><th className="pr-6 py-1">Pair</th><th className="pr-6">Length (m)</th><th>State</th></tr></thead>
                <tbody>
                  {c.pairs.map((p) => (
                    <tr key={p.pair} className="text-gray-700 dark:text-gray-200"><td className="pr-6 py-1">{p.pair}</td><td className="pr-6">{p.length}</td><td>{p.state === "--" ? "-- (no result yet)" : p.state}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : null
    }
  />
);

// One-click Collection: runs a fixed set of read-only show commands on the switch (see the backend
// list) and saves everything into one text file. Passwords, keys and communities are masked.
// The switch has no single "collect" command, so this is built by the platform.
export const CollectionPage = ({ deviceId }: { deviceId?: string }) => {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ ok: number; failed: { command: string; message: string }[]; file: string } | null>(null);

  const collect = async () => {
    if (!deviceId) return;
    setRunning(true);
    setError("");
    setResult(null);
    try {
      const res = await api.getConfigExtra(deviceId, "collect");
      const d = res.data.data as { supported?: boolean; outputs?: Record<string, string>; errors?: { command: string; message: string }[] };
      if (d.supported === false) throw new Error("not-supported");
      const outputs = d.outputs ?? {};
      const failed = d.errors ?? [];
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const parts = [`Switch diagnostic collection`, `Collected: ${new Date().toISOString()}`, `Device: ${deviceId}`, `Secrets (passwords, keys, communities) are masked.`, ""];
      for (const [key, text] of Object.entries(outputs)) parts.push(`===== ${key} =====`, text.trim() || "(empty)", "");
      if (failed.length) {
        parts.push("===== commands that failed =====");
        for (const f of failed) parts.push(`${f.command}: ${f.message}`);
      }
      const blob = new Blob([parts.join("\n")], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `switch-diagnostics-${stamp}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      setResult({ ok: Object.keys(outputs).length, failed, file: a.download });
    } catch (err) {
      setError((err as Error).message === "not-supported" ? "This feature is not supported on this device model." : errMsg(err, "Collection failed"));
    } finally {
      setRunning(false);
    }
  };

  if (!deviceId) return <p className="text-gray-400 dark:text-gray-500 text-sm">No device selected</p>;
  return (
    <div>
      <Card title="One-click Collection">
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
          Runs read-only show commands (version, interfaces, errdisable, logging, LLDP, MAC count, STP, PoE, ARP, users, DNS, saved config) and downloads
          one text file for support. Nothing on the switch is changed. It can take up to a minute.
        </p>
        <button disabled={running} onClick={collect} className={btnCls}>{running ? "Collecting..." : "Collect and download"}</button>
      </Card>
      {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
      {result && (
        <div className="text-sm text-gray-700 dark:text-gray-200">
          <p className="text-green-600 dark:text-green-400 mb-1">Downloaded {result.file}: {result.ok} outputs collected{result.failed.length ? `, ${result.failed.length} commands failed` : ""}.</p>
          {result.failed.length > 0 && (
            <ul className="text-xs text-amber-600 dark:text-amber-400 list-disc pl-5">
              {result.failed.map((f) => <li key={f.command}>{f.command}: {f.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
