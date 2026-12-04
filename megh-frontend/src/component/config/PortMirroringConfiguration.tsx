import { useState } from "react";
import { Card, Field, PageState, PortSelect, RawOutput, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

// Port Mirroring = SPAN / RSPAN sessions (TR guide, chapter 4). Up to 7 sessions, one destination
// port each, any number of source ports.
const PortMirroringConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "mirror");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);

  const [session, setSession] = useState(1);
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState("local");
  const [srcPort, setSrcPort] = useState("");
  const [direction, setDirection] = useState("both");
  const [srcVlans, setSrcVlans] = useState("");
  const [dstPort, setDstPort] = useState("");
  const [remoteVlan, setRemoteVlan] = useState("");
  const [forwarding, setForwarding] = useState(false);

  const act = (action: string, body: Record<string, unknown>, msg?: string) => run("mirror", action, { session, ...body }, msg);

  const sessions = Object.entries(data?.outputs ?? {}).filter(([, text]) => text.trim());

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Session">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Session ID (1-7)">
            <select value={session} onChange={(e) => setSession(Number(e.target.value))} className={inputCls}>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <button disabled={busy} onClick={() => act("session.create", {}, `Session ${session} created`)} className={btnCls}>Create</button>
          <button
            disabled={busy}
            onClick={() => window.confirm(`Delete mirror session ${session}?`) && act("session.delete", {}, `Session ${session} deleted`)}
            className={dangerBtnCls}
          >
            Delete
          </button>
          <button onClick={refresh} className={btnCls}>Refresh</button>
        </div>
      </Card>

      <Card title="Description & Mode">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Description (max 32)">
            <input value={description} maxLength={32} onChange={(e) => setDescription(e.target.value)} className={inputCls} />
          </Field>
          <button disabled={busy || !description} onClick={() => act("description", { description })} className={btnCls}>Set</button>
          <Field label="Mode">
            <select value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls}>
              <option value="local">Local (SPAN)</option>
              <option value="source">Remote source (RSPAN)</option>
              <option value="destination">Remote destination (RSPAN)</option>
            </select>
          </Field>
          <button
            disabled={busy}
            onClick={() => window.confirm("Changing the mode deletes this session's source and destination config. Continue?") && act("mode", { mode })}
            className={btnCls}
          >
            Set mode
          </button>
        </div>
      </Card>

      <Card title="Source Ports">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Port"><PortSelect ports={ports} value={srcPort} onChange={setSrcPort} /></Field>
          <Field label="Direction">
            <select value={direction} onChange={(e) => setDirection(e.target.value)} className={inputCls}>
              <option value="both">Both</option><option value="rx">RX</option><option value="tx">TX</option>
            </select>
          </Field>
          <button disabled={busy || !srcPort} onClick={() => act("source.add", { port: srcPort, direction })} className={btnCls}>Add</button>
          <button disabled={busy || !srcPort} onClick={() => act("source.remove", { port: srcPort, direction })} className={dangerBtnCls}>Remove</button>
        </div>
      </Card>

      <Card title="Source VLANs (RX only, max 8, cannot coexist with source ports)">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="VLANs (e.g. 20-25)">
            <input value={srcVlans} onChange={(e) => setSrcVlans(e.target.value)} className={inputCls} />
          </Field>
          <button disabled={busy || !srcVlans} onClick={() => act("sourceVlan.add", { vlans: srcVlans })} className={btnCls}>Add</button>
          <button disabled={busy || !srcVlans} onClick={() => act("sourceVlan.remove", { vlans: srcVlans })} className={dangerBtnCls}>Remove</button>
        </div>
      </Card>

      <Card title="Destination Port">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Port"><PortSelect ports={ports} value={dstPort} onChange={setDstPort} /></Field>
          <Field label="Remote VLAN (RSPAN only)">
            <input type="number" min={1} max={4094} value={remoteVlan} onChange={(e) => setRemoteVlan(e.target.value)} className={`${inputCls} w-32`} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 pb-2">
            <input type="checkbox" checked={forwarding} onChange={(e) => setForwarding(e.target.checked)} />
            Keep forwarding (switch)
          </label>
          <button
            disabled={busy || !dstPort}
            onClick={() => act("destination.set", { port: dstPort, ...(remoteVlan ? { remoteVlan: Number(remoteVlan) } : {}), switchForwarding: forwarding })}
            className={btnCls}
          >
            Set
          </button>
          <button disabled={busy || !dstPort} onClick={() => act("destination.remove", { port: dstPort })} className={dangerBtnCls}>Remove</button>
        </div>
      </Card>

      <Card title="Configured Sessions (live from switch)">
        {sessions.length === 0 ? <p className="text-gray-400 dark:text-gray-500 text-sm">No sessions.</p> : sessions.map(([k, text]) => <div key={k} className="mb-3"><RawOutput text={text} /></div>)}
      </Card>
    </PageState>
  );
};

export default PortMirroringConfiguration;
