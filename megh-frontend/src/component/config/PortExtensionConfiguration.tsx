import type { ReactNode } from "react";
import { useState } from "react";
import { Card, Field, PageState, PortSelect, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, targetBody, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

const longName = (s: string) => s.replace(/^GiE/, "gigabitEthernet").replace(/^TeE/, "tenGigabitEthernet");

// Port Extension: Storm Control (TR guide ch.3) and Port Isolation (ch.2).
// Rate Limiting uses the QoS chapter's `rate-limit input|output <kbps> <burst KB>` (ch.21).
const PortExtensionConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "extend");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);

  const [port, setPort] = useState("");
  const [range, setRange] = useState("");
  const [type, setType] = useState("broadcast");
  const [level, setLevel] = useState("10");
  const [iPort, setIPort] = useState("");
  const [rPort, setRPort] = useState("");
  const [rRange, setRRange] = useState("");
  const [rDir, setRDir] = useState("input");
  const [rLimit, setRLimit] = useState("");
  const [rBurst, setRBurst] = useState("");
  const hasTarget = !!port || !!range;

  const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-slate-700">{head.map((h) => <th key={h} className="py-2 pr-4">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-gray-50 dark:border-slate-700/50 text-gray-700 dark:text-gray-200">{r.map((c, j) => <td key={j} className="py-2 pr-4">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Rate Limiting">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <Field label="Port"><PortSelect ports={ports} value={rPort} onChange={setRPort} /></Field>
          <Field label="or Port range"><input placeholder="gigabitEthernet0/1-4" value={rRange} onChange={(e) => setRRange(e.target.value)} className={inputCls} /></Field>
          <Field label="Direction">
            <select value={rDir} onChange={(e) => setRDir(e.target.value)} className={inputCls}><option value="input">In (ingress)</option><option value="output">Out (egress)</option></select>
          </Field>
          <Field label="Limit CIR (kbps, 64-1000000)"><input type="number" min={64} max={1000000} value={rLimit} onChange={(e) => setRLimit(e.target.value)} className={`${inputCls} w-36`} /></Field>
          <Field label="Burst CBS (KB, 32-16384)"><input type="number" min={32} max={16384} value={rBurst} onChange={(e) => setRBurst(e.target.value)} className={`${inputCls} w-36`} /></Field>
          <button disabled={busy || !(rPort || rRange) || !rLimit || !rBurst} onClick={() => run("ratelimit", "set", { ...targetBody(rPort, rRange), direction: rDir, limit: Number(rLimit), burst: Number(rBurst) }, "Rate limit set")} className={btnCls}>Apply</button>
          <button disabled={busy || !(rPort || rRange)} onClick={() => run("ratelimit", "clear", { ...targetBody(rPort, rRange), direction: rDir }, "Rate limit removed")} className={dangerBtnCls}>Remove</button>
        </div>
        {data?.rateLimit && data.rateLimit.length > 0 ? (
          <Table head={["Port", "In limit", "In burst", "Out limit", "Out burst"]} rows={data.rateLimit.map((r) => [r.port, r.inLimit, r.inBurst, r.outLimit, r.outBurst])} />
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No data.</p>
        )}
      </Card>

      <Card title="Storm Control">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <Field label="Port"><PortSelect ports={ports} value={port} onChange={setPort} /></Field>
          <Field label="or Port range"><input placeholder="gigabitEthernet0/1-4" value={range} onChange={(e) => setRange(e.target.value)} className={inputCls} /></Field>
          <Field label="Traffic type">
            <select value={type} onChange={(e) => setType(e.target.value)} className={inputCls}>
              {["broadcast", "multicast", "unicast", "all", "unicast-broadcast", "multicast-broadcast"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Level % (0-100)"><input type="number" min={0} max={100} step="0.01" value={level} onChange={(e) => setLevel(e.target.value)} className={`${inputCls} w-28`} /></Field>
          <button disabled={busy || !hasTarget || level === ""} onClick={() => run("storm", "set", { ...targetBody(port, range), type, level: Number(level) }, "Storm control set")} className={btnCls}>Apply</button>
          <button disabled={busy || !hasTarget} onClick={() => run("storm", "clear", targetBody(port, range), "Storm control cleared")} className={dangerBtnCls}>Clear</button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">100 = no limit, 0 = block that traffic. "Clear" removes all storm-control settings on the port.</p>
        {data?.storm && data.storm.length > 0 ? (
          <Table head={["Port", "Broadcast", "Multicast", "Unicast"]} rows={data.storm.map((r) => [r.port, r.broadcast, r.multicast, r.unicast])} />
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No data.</p>
        )}
      </Card>

      <Card title="Port Isolation">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <Field label="Port"><PortSelect ports={ports} value={iPort} onChange={setIPort} /></Field>
          <button disabled={busy || !iPort} onClick={() => run("isolate", "port", { port: iPort, enabled: true }, "Port isolated")} className={btnCls}>Isolate</button>
          <button disabled={busy || !iPort} onClick={() => run("isolate", "port", { port: iPort, enabled: false }, "Isolation removed")} className={dangerBtnCls}>Remove</button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">Isolated ports cannot talk to each other; they can still talk to non-isolated ports.</p>
        {data?.isolation && data.isolation.length > 0 ? (
          <Table
            head={["Port", "State", ""]}
            rows={data.isolation.map((r) => [
              r.port,
              r.state,
              <button key={r.port} disabled={busy} className="text-blue-600 hover:underline text-xs"
                onClick={() => run("isolate", "port", { port: longName(r.port), enabled: r.state !== "isolated" }, "Updated")}>
                {r.state === "isolated" ? "Remove" : "Isolate"}
              </button>,
            ])}
          />
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No data.</p>
        )}
      </Card>
    </PageState>
  );
};

export default PortExtensionConfiguration;
