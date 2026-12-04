import type { ReactNode } from "react";
import type { PortConfigData, PortsData } from "../../services/monitorApi";
import { text } from "./monitorHelpers";
import { NOT_REPORTED, UNAVAILABLE, aggregateLacpStatus, isNonLacpType, type PortConfigSource } from "./portConfig";
import { LoadButton, RawBlock, RequestStatus } from "./DetailControls";
import type { DetailRequests } from "./useDetailRequests";

// Aggregation groups and VLAN interfaces, listed apart from the physical ports above. LACP state
// and SVI addresses are read only when their button is pressed.

const heading = "text-sm font-semibold text-gray-800 dark:text-gray-100";
const hint = "text-xs text-gray-500 dark:text-gray-400";

const Table = ({ headers, children }: { headers: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800">
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-gray-200 dark:border-slate-700 text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {headers.map((h, i) => (
            <th key={`${h}${i}`} className="whitespace-nowrap px-3 py-3 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="text-gray-700 dark:text-gray-200">{children}</tbody>
    </table>
  </div>
);

const row = "border-b border-gray-100 dark:border-slate-700/60 last:border-0 align-top";
const cell = "px-3 py-2.5";

const EmptyRow = ({ span, message }: { span: number; message: string }) => (
  <tr>
    <td colSpan={span} className="px-3 py-6 text-center text-gray-400 dark:text-gray-500">
      {message}
    </td>
  </tr>
);

const groupsOf = (source: PortConfigSource): NonNullable<PortConfigData["portChannel"]>["groups"] | null =>
  source && source !== "loading" && source.portChannel?.recognized ? source.portChannel.groups : null;

const PortConfigSummary = ({
  ports,
  source,
  details,
  busy,
}: {
  ports: PortsData;
  source: PortConfigSource;
  details: DetailRequests;
  busy: boolean;
}) => {
  const detail = groupsOf(source);
  const brief = ports.portChannels ?? [];
  const names = [...new Set([...brief.map((b) => b.name), ...(detail ?? []).map((g) => g.name)])];
  const missing = source === "loading" ? "Loading..." : UNAVAILABLE;
  const svis = ports.vlanInterfaces ?? [];

  const channels = names.map((name) => {
    const b = brief.find((x) => x.name === name);
    const g = detail?.find((x) => x.name === name);
    const group = name.match(/^po([1-9]\d*)$/)?.[1];
    const isStatic = isNonLacpType(g?.type);
    const state = group ? details.get("lacp", group) : undefined;
    const partner = aggregateLacpStatus(name, g?.type, state);
    return { name, b, g, group, isStatic, state, partner };
  });

  return (
    <div className="space-y-4" data-port-config>
      <div className="space-y-2">
        <h4 className={heading}>Port channels (AG)</h4>
        <p className={hint}>
          Members are what is configured. "Check LACP" reads the partner status of the whole port channel; negotiation of
          each member port is not reported.
        </p>
        <Table headers={["Port channel", "Type", "Mode", "PVID", "Link", "Reason", "Configured members (link)", "LACP partner (whole channel)"]}>
          {channels.length === 0 && <EmptyRow span={8} message="No port channel reported" />}
          {channels.map((c) => (
            <tr key={c.name} className={row} data-channel={c.name}>
              <td className={`${cell} font-medium`}>{c.name}</td>
              <td className={cell}>{c.g?.type ?? missing}</td>
              <td className={cell}>{text(c.b?.mode)}</td>
              <td className={cell}>{text(c.b?.pvid)}</td>
              <td className={cell}>{text(c.b?.status)}</td>
              <td className={cell}>{text(c.b?.reason)}</td>
              <td className={cell}>
                {c.g ? c.g.members.map((m) => `${m.name} (${m.link ?? NOT_REPORTED})`).join(", ") || "None listed" : missing}
              </td>
              <td className={`${cell} min-w-40 space-y-1.5`}>
                <div>{c.partner}</div>
                {c.group && !c.isStatic && (
                  <LoadButton label="Check LACP" disabled={busy} onClick={() => details.load("lacp", c.group!)} />
                )}
              </td>
            </tr>
          ))}
        </Table>

        {channels.map((c) => {
          if (!c.state) return null;
          const data = c.state.status === "ok" ? c.state.data : null;
          return (
            <div key={c.name} className="space-y-2" data-lacp={c.name}>
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">LACP: {c.name}</p>
              <RequestStatus state={c.state} />
              {data && (
                <>
                  {data.lacp ? (
                    <RawBlock title={`show lacp ${data.group}`} text={data.lacp.raw} />
                  ) : (
                    <p className={hint}>show lacp: {UNAVAILABLE}</p>
                  )}
                  {data.counterRaw !== null ? (
                    <>
                      <RawBlock title={`show lacp counter ${data.group}`} text={data.counterRaw} />
                      <p className={hint}>
                        Shown exactly as the switch prints it: port names run into the first counter, so values are not
                        assigned to ports.
                      </p>
                    </>
                  ) : (
                    <p className={hint}>show lacp counter: {UNAVAILABLE}</p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <h4 className={heading}>VLAN interfaces (SVI)</h4>
        <p className={hint}>
          These are logical layer-3 interfaces. They do not make any physical port a layer-3 port.
        </p>
        <Table headers={["Interface", "Link", "Reason", "IP address", "Port mode", ""]}>
          {svis.length === 0 && (
            <EmptyRow span={6} message={ports.vlanInterfaces ? "No VLAN interface reported" : "Not reported by this backend version"} />
          )}
          {svis.map((v) => {
            const vlan = v.name.match(/^vlan([1-9]\d*)$/)?.[1];
            const state = vlan ? details.get("svi", vlan) : undefined;
            const read = state?.status === "ok" ? state.data.svi : null;
            // Values are used only if the output is recognised and is about this interface.
            const svi = read?.recognized && read.name === v.name ? read : null;
            const notYet = state?.status === "ok" ? UNAVAILABLE : "Not loaded";
            return (
              <tr key={v.name} className={row} data-svi={v.name}>
                <td className={`${cell} font-medium`}>{v.name}</td>
                <td className={cell}>{text(v.status)}</td>
                <td className={cell}>{text(v.reason)}</td>
                <td className={cell}>
                  {svi && svi.addresses.length > 0 ? svi.addresses.map((a) => a.address).join(", ") : notYet}
                </td>
                <td className={cell}>
                  {svi?.portMode ?? notYet}
                  {svi?.noSwitchport && " (no switchport)"}
                </td>
                <td className={cell}>
                  {vlan && <LoadButton label="Load IP" disabled={busy} onClick={() => details.load("svi", vlan)} />}
                </td>
              </tr>
            );
          })}
        </Table>

        {svis.map((v) => {
          const vlan = v.name.match(/^vlan([1-9]\d*)$/)?.[1];
          const state = vlan ? details.get("svi", vlan) : undefined;
          if (!state) return null;
          const svi = state.status === "ok" ? state.data.svi : null;
          const raw = svi?.raw ?? (svi && svi.name !== v.name ? "Output is for a different interface than the one requested." : null);
          return (
            <div key={v.name} className="space-y-1">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{v.name}</p>
              <RequestStatus state={state} />
              {raw && <RawBlock title={`show interface vlan ${vlan}`} text={raw} />}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PortConfigSummary;
