import { useState } from "react";
import { Card, Field, PageState, PortSelect, RawOutput, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

// ERPS (TR guide, chapter 10). The switch has no command that lists rings/instances, so the
// "Look up" box asks for a ring id / instance name and shows that one's live status.
const ERPSConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const [lookupRing, setLookupRing] = useState("");
  const [lookupInstance, setLookupInstance] = useState("");
  const [query, setQuery] = useState<Record<string, string>>({});
  const { data, loading, error, refresh } = useSection(deviceId, "erps", query);
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);

  const [ring, setRing] = useState("");
  const [east, setEast] = useState("");
  const [west, setWest] = useState("");
  const [instName, setInstName] = useState("");
  const [instRing, setInstRing] = useState("");
  const [level, setLevel] = useState("");
  const [rplRole, setRplRole] = useState("");
  const [rapsVlan, setRapsVlan] = useState("");
  const [mst, setMst] = useState("");
  const [revertive, setRevertive] = useState("");
  const [wtr, setWtr] = useState("");
  const [holdoff, setHoldoff] = useState("");
  const [guard, setGuard] = useState("");

  const num = (v: string) => Number(v);
  const configure = () => {
    const body: Record<string, unknown> = { name: instName };
    if (instRing) body.ring = num(instRing);
    if (level) body.level = num(level);
    if (rplRole) body.rplRole = rplRole;
    if (rapsVlan) body.rapsVlan = num(rapsVlan);
    if (mst) body.mstInstance = num(mst);
    if (revertive) body.revertive = revertive === "revertive";
    if (wtr) body.wtrTimer = wtr === "default" ? "default" : num(wtr);
    if (holdoff) body.holdoffTimer = holdoff === "default" ? "default" : num(holdoff);
    if (guard) body.guardTimer = guard === "default" ? "default" : num(guard);
    run("erps", "instance.configure", body, `Instance ${instName} updated`);
  };

  const small = `${inputCls} w-28`;

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Ring">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Ring ID (1-255)"><input type="number" min={1} max={255} value={ring} onChange={(e) => setRing(e.target.value)} className={small} /></Field>
          <Field label="East port"><PortSelect ports={ports} value={east} onChange={setEast} /></Field>
          <Field label="West port"><PortSelect ports={ports} value={west} onChange={setWest} /></Field>
          <button disabled={busy || !ring || !east || !west} onClick={() => run("erps", "ring.create", { ring: num(ring), east, west }, `Ring ${ring} created`)} className={btnCls}>Create</button>
          <button
            disabled={busy || !ring}
            onClick={() => window.confirm(`Delete ERPS ring ${ring}?`) && run("erps", "ring.delete", { ring: num(ring) }, `Ring ${ring} deleted`)}
            className={dangerBtnCls}
          >
            Delete
          </button>
        </div>
      </Card>

      <Card title="Instance">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <Field label="Instance name"><input value={instName} maxLength={32} onChange={(e) => setInstName(e.target.value)} className={inputCls} /></Field>
          <button disabled={busy || !instName} onClick={() => run("erps", "instance.create", { name: instName }, `Instance ${instName} created`)} className={btnCls}>Create</button>
          <button
            disabled={busy || !instName}
            onClick={() => window.confirm(`Delete ERPS instance ${instName}?`) && run("erps", "instance.delete", { name: instName }, `Instance ${instName} deleted`)}
            className={dangerBtnCls}
          >
            Delete
          </button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-2">Fill only the fields to change for the instance named above, then Apply.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Ring (1-255)"><input type="number" value={instRing} onChange={(e) => setInstRing(e.target.value)} className={small} /></Field>
          <Field label="Level (0-7)"><input type="number" min={0} max={7} value={level} onChange={(e) => setLevel(e.target.value)} className={small} /></Field>
          <Field label="RPL role">
            <select value={rplRole} onChange={(e) => setRplRole(e.target.value)} className={inputCls}>
              <option value="">(unchanged)</option><option value="non-owner">non-owner</option><option value="owner east">owner east</option><option value="owner west">owner west</option>
            </select>
          </Field>
          <Field label="R-APS VLAN"><input type="number" min={1} max={4094} value={rapsVlan} onChange={(e) => setRapsVlan(e.target.value)} className={small} /></Field>
          <Field label="MST instance (0-255)"><input type="number" min={0} max={255} value={mst} onChange={(e) => setMst(e.target.value)} className={small} /></Field>
          <Field label="Revert mode">
            <select value={revertive} onChange={(e) => setRevertive(e.target.value)} className={inputCls}>
              <option value="">(unchanged)</option><option value="revertive">revertive</option><option value="non-revertive">non-revertive</option>
            </select>
          </Field>
          <Field label="WTR timer (1-12 min | default)"><input value={wtr} onChange={(e) => setWtr(e.target.value)} className={small} /></Field>
          <Field label="Hold-off (0-100 | default)"><input value={holdoff} onChange={(e) => setHoldoff(e.target.value)} className={small} /></Field>
          <Field label="Guard (1-200 | default)"><input value={guard} onChange={(e) => setGuard(e.target.value)} className={small} /></Field>
          <button disabled={busy || !instName} onClick={configure} className={btnCls}>Apply</button>
        </div>
      </Card>

      <Card title="Logging">
        <div className="flex gap-3">
          <button disabled={busy} onClick={() => run("erps", "logging", { enabled: true }, "ERPS logging enabled")} className={btnCls}>Enable</button>
          <button disabled={busy} onClick={() => run("erps", "logging", { enabled: false }, "ERPS logging disabled")} className={dangerBtnCls}>Disable</button>
        </div>
      </Card>

      <Card title="Look up status (live from switch)">
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <Field label="Ring ID"><input type="number" value={lookupRing} onChange={(e) => setLookupRing(e.target.value)} className={small} /></Field>
          <Field label="Instance name"><input value={lookupInstance} onChange={(e) => setLookupInstance(e.target.value)} className={inputCls} /></Field>
          <button
            onClick={() => {
              const q: Record<string, string> = {};
              if (lookupRing) q.ring = lookupRing;
              if (lookupInstance) q.instance = lookupInstance;
              setQuery(q);
              if (JSON.stringify(q) === JSON.stringify(query)) refresh();
            }}
            className={btnCls}
          >
            Show
          </button>
        </div>
        {data?.outputs?.ring && <RawOutput text={data.outputs.ring} />}
        {data?.outputs?.instance && <div className="mt-3"><RawOutput text={data.outputs.instance} /></div>}
      </Card>
    </PageState>
  );
};

export default ERPSConfiguration;
