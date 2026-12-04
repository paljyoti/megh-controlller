import { useState } from "react";
import { Card, Field, PageState, PortSelect, RawOutput, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, targetBody, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

// 802.1X port authentication (TR guide, chapter 23). The RADIUS server itself is on the RADIUS page.
const Dot1xConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "dot1x");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);

  const [port, setPort] = useState("");
  const [range, setRange] = useState("");
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((c) => ({ ...c, [k]: e.target.value }));
  const small = `${inputCls} w-28`;

  const applyParams = () => {
    const body: Record<string, unknown> = { ...targetBody(port, range) };
    for (const k of ["protocolVersion", "quietPeriod", "reauthMax", "reAuthPeriod", "serverTimeout", "suppTimeout", "txPeriod"])
      if (f[k]) body[k] = Number(f[k]);
    if (f.reauthentication) body.reauthentication = f.reauthentication === "on";
    if (f.keyTransfer) body.keyTransfer = f.keyTransfer === "on";
    run("dot1x", "portParams", body, "Port parameters applied");
  };
  const hasTarget = !!port || !!range;

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Global">
        <div className="flex gap-3">
          <button disabled={busy} onClick={() => run("dot1x", "global", { enabled: true }, "802.1X enabled globally")} className={btnCls}>Enable 802.1X</button>
          <button disabled={busy} onClick={() => run("dot1x", "global", { enabled: false }, "802.1X disabled globally")} className={dangerBtnCls}>Disable 802.1X</button>
        </div>
      </Card>

      <Card title="Port">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <Field label="Port"><PortSelect ports={ports} value={port} onChange={setPort} /></Field>
          <Field label="or Port range"><input placeholder="gigabitEthernet0/1-4" value={range} onChange={(e) => setRange(e.target.value)} className={inputCls} /></Field>
          <button disabled={busy || !hasTarget} onClick={() => run("dot1x", "port", { ...targetBody(port, range), enabled: true }, "Port authentication enabled")} className={btnCls}>Enable (port-control auto)</button>
          <button disabled={busy || !hasTarget} onClick={() => run("dot1x", "port", { ...targetBody(port, range), enabled: false }, "Port authentication disabled")} className={dangerBtnCls}>Disable</button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-2">Optional parameters for the port above — only filled fields are sent.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="EAPOL version (1-2)"><input type="number" min={1} max={2} value={f.protocolVersion ?? ""} onChange={set("protocolVersion")} className={small} /></Field>
          <Field label="Quiet period (s)"><input type="number" min={1} max={65535} value={f.quietPeriod ?? ""} onChange={set("quietPeriod")} className={small} /></Field>
          <Field label="Re-auth max (1-10)"><input type="number" min={1} max={10} value={f.reauthMax ?? ""} onChange={set("reauthMax")} className={small} /></Field>
          <Field label="Re-auth period (s)"><input type="number" min={1} value={f.reAuthPeriod ?? ""} onChange={set("reAuthPeriod")} className={small} /></Field>
          <Field label="Server timeout (s)"><input type="number" min={1} max={65535} value={f.serverTimeout ?? ""} onChange={set("serverTimeout")} className={small} /></Field>
          <Field label="Supp timeout (s)"><input type="number" min={1} max={65535} value={f.suppTimeout ?? ""} onChange={set("suppTimeout")} className={small} /></Field>
          <Field label="TX period (s)"><input type="number" min={1} max={65535} value={f.txPeriod ?? ""} onChange={set("txPeriod")} className={small} /></Field>
          <Field label="Re-authentication">
            <select value={f.reauthentication ?? ""} onChange={set("reauthentication")} className={inputCls}><option value="">(unchanged)</option><option value="on">on</option><option value="off">off</option></select>
          </Field>
          <Field label="Key transfer">
            <select value={f.keyTransfer ?? ""} onChange={set("keyTransfer")} className={inputCls}><option value="">(unchanged)</option><option value="on">enable</option><option value="off">disable</option></select>
          </Field>
          <button disabled={busy || !hasTarget} onClick={applyParams} className={btnCls}>Apply</button>
        </div>
      </Card>

      <Card title="802.1X Status (live from switch)">
        <button onClick={refresh} className={`${btnCls} mb-3`}>Refresh</button>
        <RawOutput text={data?.outputs?.all} />
      </Card>
    </PageState>
  );
};

export default Dot1xConfiguration;
