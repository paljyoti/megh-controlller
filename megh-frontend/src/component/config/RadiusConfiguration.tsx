import { useState } from "react";
import { Card, Field, PageState, RawOutput, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, useActionRunner, useSection } from "./configExtraHelpers";

// RADIUS server settings used by 802.1X and MAC authentication (TR guide, chapter 23).
const RadiusConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "radius");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);

  const [ip, setIp] = useState("");
  const [key, setKey] = useState("");
  const [authPort, setAuthPort] = useState("");
  const [acctPort, setAcctPort] = useState("");
  const [deadtime, setDeadtime] = useState("");
  const [retransmit, setRetransmit] = useState("");
  const [timeout, setTimeoutS] = useState("");
  const [defKey, setDefKey] = useState("");
  const small = `${inputCls} w-28`;

  // One row: value input + Set (sends the value) + Default (sends none => "no ...").
  const Setting = ({ label, value, setValue, action, field, min, max }: { label: string; value: string; setValue: (v: string) => void; action: string; field: string; min: number; max: number }) => (
    <div className="flex items-end gap-3 mb-3">
      <Field label={label}><input type="number" min={min} max={max} value={value} onChange={(e) => setValue(e.target.value)} className={small} /></Field>
      <button disabled={busy || !value} onClick={() => run("radius", action, { [field]: Number(value) }, `${label} set`)} className={btnCls}>Set</button>
      <button disabled={busy} onClick={() => run("radius", action, {}, `${label} reset to default`)} className={dangerBtnCls}>Default</button>
    </div>
  );

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Server Host">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Server IP"><input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="1.1.1.2" className={inputCls} /></Field>
          <Field label="Shared key"><input type="password" value={key} onChange={(e) => setKey(e.target.value)} className={inputCls} /></Field>
          <Field label="Auth port (default 1812)"><input type="number" min={0} max={65535} value={authPort} onChange={(e) => setAuthPort(e.target.value)} className={small} /></Field>
          <Field label="Acct port (default 1813)"><input type="number" min={0} max={65535} value={acctPort} onChange={(e) => setAcctPort(e.target.value)} className={small} /></Field>
          <button
            disabled={busy || !ip || !key}
            onClick={() => run("radius", "host.add", { ip, key, ...(authPort ? { authPort: Number(authPort) } : {}), ...(acctPort ? { acctPort: Number(acctPort) } : {}) }, "RADIUS server added")}
            className={btnCls}
          >
            Add
          </button>
          <button
            disabled={busy || !ip}
            onClick={() => window.confirm(`Remove RADIUS server ${ip}?`) && run("radius", "host.remove", { ip }, "RADIUS server removed")}
            className={dangerBtnCls}
          >
            Remove
          </button>
        </div>
      </Card>

      <Card title="Global Parameters">
        <Setting label="Dead time (min, 0-1440)" value={deadtime} setValue={setDeadtime} action="deadtime" field="minutes" min={0} max={1440} />
        <Setting label="Retransmit (1-100)" value={retransmit} setValue={setRetransmit} action="retransmit" field="times" min={1} max={100} />
        <Setting label="Timeout (s, 1-60)" value={timeout} setValue={setTimeoutS} action="timeout" field="seconds" min={1} max={60} />
        <div className="flex items-end gap-3">
          <Field label="Default key"><input type="password" value={defKey} onChange={(e) => setDefKey(e.target.value)} className={inputCls} /></Field>
          <button disabled={busy || !defKey} onClick={() => run("radius", "key", { key: defKey }, "Default key set")} className={btnCls}>Set</button>
          <button disabled={busy} onClick={() => run("radius", "key", {}, "Default key removed")} className={dangerBtnCls}>Remove</button>
        </div>
      </Card>

      <Card title="Current Status (from show dot1x all)">
        <button onClick={refresh} className={`${btnCls} mb-3`}>Refresh</button>
        <RawOutput text={data?.outputs?.all?.split("\n").slice(0, 6).join("\n")} />
      </Card>
    </PageState>
  );
};

export default RadiusConfiguration;
