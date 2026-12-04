import { useState } from "react";
import { Card, Field, PageState, PortSelect, RawOutput, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, targetBody, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

// "GiE0/1" (as printed by the switch) -> "gigabitEthernet0/1" (as the commands expect).
const longName = (s: string) => s.replace(/^GiE/, "gigabitEthernet").replace(/^TeE/, "tenGigabitEthernet");

// IP Source Guard (TR guide, chapter 25): per-port enable + static IP/MAC bindings (max 128/port).
const IpSourceGuardConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "ipsg");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);

  const [port, setPort] = useState("");
  const [range, setRange] = useState("");
  const [bPort, setBPort] = useState("");
  const [mac, setMac] = useState("");
  const [vlan, setVlan] = useState("1");
  const [ip, setIp] = useState("");

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Enable on Port">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Port"><PortSelect ports={ports} value={port} onChange={setPort} /></Field>
          <Field label="or Port range"><input placeholder="gigabitEthernet0/1-4" value={range} onChange={(e) => setRange(e.target.value)} className={inputCls} /></Field>
          <button disabled={busy || (!port && !range)} onClick={() => run("ipsg", "port", { ...targetBody(port, range), enabled: true }, "IP Source Guard enabled")} className={btnCls}>Enable</button>
          <button disabled={busy || (!port && !range)} onClick={() => run("ipsg", "port", { ...targetBody(port, range), enabled: false }, "IP Source Guard disabled")} className={dangerBtnCls}>Disable</button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">L2 physical ports only. With it enabled, traffic that doesn't match a binding is dropped.</p>
      </Card>

      <Card title="Add Static Binding">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Port"><PortSelect ports={ports} value={bPort} onChange={setBPort} /></Field>
          <Field label="MAC (0001.0001.0001)"><input value={mac} onChange={(e) => setMac(e.target.value)} className={inputCls} /></Field>
          <Field label="VLAN"><input type="number" min={1} max={4094} value={vlan} onChange={(e) => setVlan(e.target.value)} className={`${inputCls} w-24`} /></Field>
          <Field label="IP address"><input value={ip} onChange={(e) => setIp(e.target.value)} className={inputCls} /></Field>
          <button disabled={busy || !bPort || !mac || !ip} onClick={() => run("ipsg", "binding.add", { port: bPort, mac, vlan: Number(vlan), ip }, "Binding added")} className={btnCls}>Add</button>
        </div>
      </Card>

      <Card title="Static / Dynamic Bindings (live from switch)">
        {data?.bindings && data.bindings.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-slate-700">
                  <th className="py-2 pr-4">Port</th><th className="pr-4">VLAN</th><th className="pr-4">IP</th><th className="pr-4">MAC</th><th className="pr-4">Lease</th><th className="pr-4">Type</th><th />
                </tr>
              </thead>
              <tbody>
                {data.bindings.map((b) => (
                  <tr key={`${b.port}-${b.mac}-${b.ip}`} className="border-b border-gray-50 dark:border-slate-700/50 text-gray-700 dark:text-gray-200">
                    <td className="py-2 pr-4">{b.port}</td><td className="pr-4">{b.vlan}</td><td className="pr-4">{b.ip}</td><td className="pr-4">{b.mac}</td><td className="pr-4">{b.lease}</td><td className="pr-4">{b.type}</td>
                    <td>
                      {b.type === "static" && (
                        <button
                          disabled={busy}
                          onClick={() => window.confirm(`Remove binding ${b.ip} / ${b.mac}?`) && run("ipsg", "binding.remove", { port: longName(b.port), mac: b.mac, vlan: Number(b.vlan), ip: b.ip }, "Binding removed")}
                          className="text-red-500 hover:underline text-xs"
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No bindings.</p>
        )}
      </Card>

      <Card title="Filter Rules (live from switch)">
        <RawOutput text={data?.outputs?.rules} />
      </Card>
    </PageState>
  );
};

export default IpSourceGuardConfiguration;
