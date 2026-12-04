import { useState } from "react";
import type { ReactNode } from "react";
import { Card, Field, PageState, PortSelect, RawOutput, Status } from "../config/configExtraShared";
import { btnCls, dangerBtnCls, inputCls, useActionRunner, usePortNames, useSection } from "../config/configExtraHelpers";
import type { SectionData } from "../config/configExtraHelpers";

// Declarative building blocks for the Advanced pages: a page is a list of "cards", each card is a
// small form (fields) plus one or more action buttons that POST to config-extra/<feature>/<action>.

export type FieldKind = "text" | "number" | "select" | "port" | "target" | "checkbox";
export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  options?: string[]; // for select
  optional?: boolean; // empty => omitted from the request
  placeholder?: string;
  initial?: string | boolean;
  min?: number;
  max?: number;
}
export interface ActionDef {
  label: string;
  action: string; // e.g. "global" or "port.trust" (feature comes from the card)
  danger?: boolean;
  confirm?: string; // window.confirm text
  fixed?: Record<string, unknown>; // always-sent values, e.g. { enabled: true }
  only?: string[]; // send only these fields (default: all fields of the card)
  nullIfEmpty?: string[]; // empty field => null ("remove the setting")
  message?: string;
}
export interface CardDef {
  title: string;
  hint?: string;
  feature: string;
  fields: FieldDef[];
  actions: ActionDef[];
}
export interface ShowDef {
  key: string; // key in the section's outputs
  title: string;
}

const ActionCard = ({ def, ports, run, busy }: {
  def: CardDef;
  ports: string[];
  run: (feature: string, action: string, body: Record<string, unknown>, msg?: string) => Promise<boolean>;
  busy: boolean;
}) => {
  const [vals, setVals] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(def.fields.map((f) => [f.name, f.initial ?? (f.kind === "checkbox" ? false : "")]))
  );
  const [range, setRange] = useState("");
  const set = (n: string, v: string | boolean) => setVals((c) => ({ ...c, [n]: v }));

  const build = (a: ActionDef): Record<string, unknown> | null => {
    const body: Record<string, unknown> = { ...(a.fixed ?? {}) };
    for (const f of def.fields) {
      if (a.only && !a.only.includes(f.name)) continue;
      const v = vals[f.name];
      if (f.kind === "checkbox") { body[f.name] = v === true; continue; }
      if (f.kind === "target") {
        if (range.trim()) body.rangeSpec = range.trim();
        else if (v) body.port = v;
        else if (!f.optional) return null;
        continue;
      }
      if (v === "" || v === undefined) {
        if (a.nullIfEmpty?.includes(f.name)) body[f.name] = null;
        else if (!f.optional) return null; // required value missing
        continue;
      }
      body[f.name] = f.kind === "number" ? Number(v) : v;
    }
    return body;
  };

  return (
    <Card title={def.title}>
      {def.hint && <p className="text-xs text-gray-400 dark:text-gray-500 mb-2">{def.hint}</p>}
      <div className="flex flex-wrap items-end gap-3">
        {def.fields.map((f) => (
          <div key={f.name}>
            {f.kind === "checkbox" ? (
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 pb-2">
                <input type="checkbox" checked={vals[f.name] === true} onChange={(e) => set(f.name, e.target.checked)} /> {f.label}
              </label>
            ) : f.kind === "target" ? (
              <div className="flex items-end gap-3">
                <Field label={f.label}><PortSelect ports={ports} value={String(vals[f.name])} onChange={(v) => set(f.name, v)} /></Field>
                <Field label="or range"><input placeholder="gigabitEthernet0/1-4" value={range} onChange={(e) => setRange(e.target.value)} className={inputCls} /></Field>
              </div>
            ) : (
              <Field label={f.label + (f.optional ? "" : " *")}>
                {f.kind === "port" ? (
                  <PortSelect ports={ports} value={String(vals[f.name])} onChange={(v) => set(f.name, v)} />
                ) : f.kind === "select" ? (
                  <select value={String(vals[f.name])} onChange={(e) => set(f.name, e.target.value)} className={inputCls}>
                    <option value="">{f.optional ? "(unchanged)" : "Select"}</option>
                    {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.kind === "number" ? "number" : "text"}
                    min={f.min}
                    max={f.max}
                    placeholder={f.placeholder}
                    value={String(vals[f.name])}
                    onChange={(e) => set(f.name, e.target.value)}
                    className={`${inputCls} ${f.kind === "number" ? "w-32" : ""}`}
                  />
                )}
              </Field>
            )}
          </div>
        ))}
        {def.actions.map((a) => {
          const body = build(a);
          return (
            <button
              key={a.label}
              disabled={busy || body === null}
              onClick={() => body && (!a.confirm || window.confirm(a.confirm)) && run(def.feature, a.action, body, a.message ?? `${a.label} done`)}
              className={a.danger ? dangerBtnCls : btnCls}
            >
              {a.label}
            </button>
          );
        })}
      </div>
    </Card>
  );
};

// A whole Advanced page: optional "look up" inputs (query), the action cards, and live show output.
export const FeaturePage = ({ deviceId, section, cards, shows, queryFields, extra }: {
  deviceId?: string;
  section: string;
  cards: CardDef[];
  shows: ShowDef[];
  queryFields?: FieldDef[];
  extra?: (data: SectionData | null) => ReactNode; // custom read-only view of parsed data
}) => {
  const [qVals, setQVals] = useState<Record<string, string>>({});
  const [query, setQuery] = useState<Record<string, string>>({});
  const { data, loading, error, refresh } = useSection(deviceId, section, query);
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />
      {cards.map((c) => <ActionCard key={c.title} def={c} ports={ports} run={run} busy={busy} />)}

      <Card title="Status (live from switch)">
        <div className="flex flex-wrap items-end gap-3 mb-3">
          {queryFields?.map((f) => (
            <Field key={f.name} label={f.label}>
              {f.kind === "port" ? (
                <PortSelect ports={ports} value={qVals[f.name] ?? ""} onChange={(v) => setQVals((c) => ({ ...c, [f.name]: v }))} />
              ) : f.kind === "select" ? (
                <select value={qVals[f.name] ?? ""} onChange={(e) => setQVals((c) => ({ ...c, [f.name]: e.target.value }))} className={inputCls}>
                  <option value="">(default)</option>
                  {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input value={qVals[f.name] ?? ""} placeholder={f.placeholder} onChange={(e) => setQVals((c) => ({ ...c, [f.name]: e.target.value }))} className={`${inputCls} w-36`} />
              )}
            </Field>
          ))}
          <button
            onClick={() => {
              const next = Object.fromEntries(Object.entries(qVals).filter(([, v]) => v));
              if (JSON.stringify(next) === JSON.stringify(query)) refresh();
              else setQuery(next);
            }}
            className={btnCls}
          >
            {queryFields?.length ? "Show" : "Refresh"}
          </button>
        </div>
        {extra?.(data)}
        {shows.map((s) => (
          <div key={s.key} className="mb-4">
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">{s.title}</p>
            <RawOutput text={data?.outputs?.[s.key]} />
          </div>
        ))}
      </Card>
    </PageState>
  );
};
