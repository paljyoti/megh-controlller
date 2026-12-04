import { useState } from "react";
import { Card, Field, PageState, PortSelect, RawOutput, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, targetBody, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

// MAC authentication (TR guide, chapter 23). Uses the RADIUS server configured on the RADIUS page.
// Dynamic-VLAN and auth-fail-action are documented as "not supported in the current version", so
// they are intentionally not offered here.
const MacAuthConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "macauth");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);
  const [port, setPort] = useState("");
  const [range, setRange] = useState("");
  const hasTarget = !!port || !!range;

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Global">
        <div className="flex gap-3">
          <button disabled={busy} onClick={() => run("macauth", "global", { enabled: true }, "MAC authentication enabled globally")} className={btnCls}>Enable</button>
          <button disabled={busy} onClick={() => run("macauth", "global", { enabled: false }, "MAC authentication disabled globally")} className={dangerBtnCls}>Disable</button>
        </div>
      </Card>

      <Card title="Port">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Port"><PortSelect ports={ports} value={port} onChange={setPort} /></Field>
          <Field label="or Port range"><input placeholder="gigabitEthernet0/1-4" value={range} onChange={(e) => setRange(e.target.value)} className={inputCls} /></Field>
          <button disabled={busy || !hasTarget} onClick={() => run("macauth", "port", { ...targetBody(port, range), enabled: true }, "Port MAC auth enabled")} className={btnCls}>Enable</button>
          <button disabled={busy || !hasTarget} onClick={() => run("macauth", "port", { ...targetBody(port, range), enabled: false }, "Port MAC auth disabled")} className={dangerBtnCls}>Disable</button>
        </div>
      </Card>

      <Card title="Bridge Table (show bridge)">
        <button onClick={refresh} className={`${btnCls} mb-3`}>Refresh</button>
        <RawOutput text={data?.outputs?.bridge} />
      </Card>
    </PageState>
  );
};

export default MacAuthConfiguration;
