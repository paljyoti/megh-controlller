import { useState } from "react";
import { Card, Field, PageState, Status } from "./configExtraShared";
import { btnCls, inputCls, useActionRunner, useSection } from "./configExtraHelpers";

// DNS: name servers and static host entries, read with "show ip dns hosts" and changed with
// "ip dns name-server ..." / "ip dns host NAME IPV4 [IPV6]". The Domain List is not offered yet: its CLI
// has not been captured.
const DnsConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "dns");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const [server, setServer] = useState("");
  const [name, setName] = useState("");
  const [ip, setIp] = useState("");
  const [ipv6, setIpv6] = useState("");

  const del = (kind: "server" | "host", label: string, body: Record<string, unknown>) =>
    window.confirm(`Delete ${label}?`) && run("dns", `${kind}.remove`, body, `${label} deleted`);

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="DNS Servers">
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <Field label="Server IP"><input value={server} onChange={(e) => setServer(e.target.value)} placeholder="8.8.8.8" className={inputCls} /></Field>
          <button disabled={busy || !server} onClick={() => run("dns", "server.add", { ip: server }, "DNS server added").then((ok) => ok && setServer(""))} className={btnCls}>Add</button>
        </div>
        {data?.servers?.length ? (
          <ul className="text-sm text-gray-700 dark:text-gray-200">
            {data.servers.map((s) => (
              <li key={s} className="flex items-center gap-4 py-1.5 border-b border-gray-50 dark:border-slate-700/50">
                <span className="w-40">{s}</span>
                <button disabled={busy} onClick={() => del("server", `server ${s}`, { ip: s })} className="text-red-500 hover:underline text-xs">Delete</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No DNS servers.</p>
        )}
      </Card>

      <Card title="DNS Host">
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="megh.techroutes.com" className={inputCls} /></Field>
          <Field label="IP"><input value={ip} onChange={(e) => setIp(e.target.value)} className={inputCls} /></Field>
          <Field label="IPv6 (optional)"><input value={ipv6} onChange={(e) => setIpv6(e.target.value)} placeholder="2606:4700:4700::1001" className={inputCls} /></Field>
          <button
            disabled={busy || !name || !ip}
            onClick={() => run("dns", "host.add", { name, ip, ...(ipv6.trim() ? { ipv6: ipv6.trim() } : {}) }, "DNS host added").then((ok) => { if (ok) { setName(""); setIp(""); setIpv6(""); } })}
            className={btnCls}
          >
            Add
          </button>
        </div>
        {data?.hosts?.length ? (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-slate-700"><th className="py-2 pr-4">Name</th><th className="pr-4">IP</th><th className="pr-4">IPv6</th><th /></tr></thead>
            <tbody>
              {data.hosts.map((h) => (
                <tr key={h.name} className="border-b border-gray-50 dark:border-slate-700/50 text-gray-700 dark:text-gray-200">
                  <td className="py-2 pr-4">{h.name}</td><td className="pr-4">{h.ip}</td><td className="pr-4">{h.ipv6 ?? ""}</td>
                  <td>{h.dynamic ? <span className="text-xs text-gray-400">learned (dynamic)</span> : <button disabled={busy} onClick={() => del("host", `host ${h.name}`, { name: h.name })} className="text-red-500 hover:underline text-xs">Delete</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">No DNS hosts.</p>
        )}
      </Card>
    </PageState>
  );
};

export default DnsConfiguration;
