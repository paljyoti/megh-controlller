import { useEffect, useMemo, useState } from "react";
import { ArrowDownUp, RefreshCw } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../services/api";
import { monitorApi } from "../services/monitorApi";
import { trafficApi, type SummaryValue, type TrafficHistory, type TrafficPortRow, type TrafficRange, type TrafficSeries } from "../services/trafficApi";
import { shortPort } from "../services/topologyApi";
import { useTheme } from "../context/ThemeContext";
import { chartTooltipStyle } from "../component/dashboard/dashboardTheme";
import ExportButton from "../component/ExportButton";
import Pagination from "../component/Pagination";
import type { ExportColumn } from "../utils/export";

// Traffic: per-port RX/TX history from stored telemetry counters (GET /device/:id/traffic).
// Live state and speed come from the monitor "ports" API and are optional: if the switch is
// offline the history still works. No utilisation % is shown (historical link speed is not stored).

interface DeviceOption {
  id: string;
  name: string;
  serialNumber: string;
}
interface LivePort {
  status: string | null;
  speed: string | null;
}
type LiveState = { status: "loading" } | { status: "ok"; ports: Map<string, LivePort> } | { status: "unavailable"; reason: string };

const RANGES: { key: TrafficRange; label: string }[] = [
  { key: "4h", label: "4 hours" },
  { key: "24h", label: "24 hours" },
  { key: "7d", label: "7 days" },
];
// 16 colours: the RX and TX charts show at most 8 ports each, so their union (<= 16) never repeats a colour.
const PALETTE = ["#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6", "#ec4899", "#64748b", "#0ea5e9", "#84cc16", "#f97316", "#8b5cf6", "#e11d48", "#06b6d4", "#d946ef", "#a16207"];
const MAX_LINES = 8;
const PAGE_SIZES = [10, 20, 50];

const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const fmtRate = (v: number | null | undefined, unit: string) => (v === null || v === undefined ? "—" : `${v < 10 ? v.toFixed(2) : v.toFixed(1)} ${unit}`);
const fmtCount = (raw: string | undefined) => {
  if (raw === undefined || !/^\d+$/.test(raw)) return "—";
  return BigInt(raw).toLocaleString("en-US");
};
const fmtFull = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "--" : d.toLocaleString("en-US");
};
const fmtTick = (iso: string, range: TrafficRange) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return range === "7d"
    ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    : d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
};
const fmtDuration = (seconds: number) =>
  seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`;

const SummaryCard = ({ title, value, unit, loading }: { title: string; value: SummaryValue | null | undefined; unit: string; loading: boolean }) => (
  <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
    <p className="text-xs text-gray-500 dark:text-gray-400">{title}</p>
    <p className="mt-1 text-2xl font-semibold text-gray-800 dark:text-gray-100">{loading ? "…" : value ? `${fmtRate(value.value, "")}${unit}` : "--"}</p>
    <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500 truncate">
      {value && !loading ? `${shortPort(value.port)}${value.at ? ` · ${fmtFull(value.at)}` : ""}` : " "}
    </p>
  </div>
);

interface ChartLine {
  key: string;
  name: string;
  color: string;
}

const TrafficChart = ({
  title,
  unit,
  buckets,
  lines,
  values,
  range,
  isDark,
}: {
  title: string;
  unit: string;
  buckets: string[];
  lines: ChartLine[];
  values: Record<string, (number | null)[]>;
  range: TrafficRange;
  isDark: boolean;
}) => {
  const data = useMemo(
    () => buckets.map((time, i) => Object.fromEntries([["time", time], ...lines.map((l) => [l.key, values[l.key]?.[i] ?? null])])),
    [buckets, lines, values],
  );
  const tick = { fontSize: 11, fill: isDark ? "#cbd5e1" : "#64748b" };
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
      <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">{title}</h2>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 10, right: 24, left: -10, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#334155" : "#e2e8f0"} />
            <XAxis dataKey="time" tick={tick} tickFormatter={(v: string) => fmtTick(v, range)} minTickGap={32} />
            <YAxis tick={tick} unit={` ${unit}`} width={72} domain={[0, "auto"]} />
            <Tooltip
              contentStyle={chartTooltipStyle(isDark)}
              labelFormatter={(v) => fmtFull(String(v))}
              formatter={(v, name) => [`${fmtRate(typeof v === "number" ? v : null, unit)}`, String(name)]}
            />
            {lines.map((l) => (
              <Line key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {lines.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
          {lines.map((l) => (
            <span key={l.key} className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5" style={{ background: l.color }} />
              {l.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const Traffic = () => {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [port, setPort] = useState("all");
  const [range, setRange] = useState<TrafficRange>("24h");
  const [reloadKey, setReloadKey] = useState(0);
  const [portOptions, setPortOptions] = useState<{ deviceId: string; ports: string[] } | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  // Results are stored with the request key they belong to; "loading" means "the stored result is
  // for an older key", so a late response can never be shown for a newer selection.
  const key = `${deviceId}|${port}|${range}|${reloadKey}`;
  const [historyResult, setHistoryResult] = useState<{ key: string; data: TrafficHistory | null; error: string } | null>(null);
  const liveKey = `${deviceId}|${reloadKey}`;
  const [liveResult, setLiveResult] = useState<{ key: string; state: Exclude<LiveState, { status: "loading" }> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAllDevices()
      .then((res) => {
        if (cancelled) return;
        const list: DeviceOption[] = res.data.data.devices ?? [];
        setDevices(list);
        if (list[0]) setDeviceId((cur) => cur || list[0]!.id);
      })
      .catch((err) => !cancelled && setDevicesError(errorMessage(err, "Failed to load devices")))
      .finally(() => !cancelled && setDevicesLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // History (database).
  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    trafficApi
      .get(deviceId, range, port)
      .then((res) => {
        if (cancelled) return;
        setHistoryResult({ key, data: res.data.data, error: "" });
        setPortOptions({ deviceId, ports: res.data.data.availablePorts });
      })
      .catch((err) => !cancelled && setHistoryResult({ key, data: null, error: errorMessage(err, "Failed to load traffic history") }));
    return () => {
      cancelled = true;
    };
  }, [deviceId, port, range, key]);

  // Live port state and speed (optional): never blocks or breaks the history.
  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    monitorApi
      .get(deviceId, "ports")
      .then((res) => {
        if (cancelled) return;
        const r = res.data.data;
        if (!r.supported) return setLiveResult({ key: liveKey, state: { status: "unavailable", reason: r.reason } });
        const map = new Map<string, LivePort>(r.data.ports.map((p) => [p.name, { status: p.status, speed: p.speed }]));
        setLiveResult({ key: liveKey, state: { status: "ok", ports: map } });
      })
      .catch((err) => !cancelled && setLiveResult({ key: liveKey, state: { status: "unavailable", reason: errorMessage(err, "Could not read the switch") } }));
    return () => {
      cancelled = true;
    };
  }, [deviceId, liveKey]);

  const loading = !historyResult || historyResult.key !== key;
  const history = historyResult?.key === key ? historyResult.data : null;
  const error = historyResult?.key === key ? historyResult.error : "";
  const live: LiveState = liveResult?.key === liveKey ? liveResult.state : { status: "loading" };

  const selectPortOptions = useMemo(() => {
    const list = portOptions && portOptions.deviceId === deviceId ? portOptions.ports : [];
    return port !== "all" && !list.includes(port) ? [...list, port] : list;
  }, [portOptions, deviceId, port]);

  // Chart lines: one per port; All-ports mode shows the busiest MAX_LINES ports.
  const chart = useMemo(() => {
    if (!history) return null;
    const avgOf = (s: TrafficSeries, dir: "rxMbps" | "txMbps") => history.ports.find((p) => p.port === s.port)?.avg?.[dir] ?? 0;
    const pick = (dir: "rxMbps" | "txMbps") => {
      const sorted = [...history.series].sort((a, b) => (avgOf(b, dir) ?? 0) - (avgOf(a, dir) ?? 0));
      return sorted.slice(0, MAX_LINES);
    };
    // One colour per PORT (assigned over the ports shown in either chart, in natural port order), so
    // the same port has the same colour in the RX and TX charts whatever its rank in each.
    const rx = pick("rxMbps");
    const tx = pick("txMbps");
    const shown = [...new Set([...rx, ...tx].map((s) => s.port))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const colorOf = (port: string) => PALETTE[shown.indexOf(port) % PALETTE.length]!;
    const toLines = (series: TrafficSeries[]): ChartLine[] => series.map((s) => ({ key: s.port, name: shortPort(s.port), color: colorOf(s.port) }));
    const values = (series: TrafficSeries[], dir: keyof Omit<TrafficSeries, "port">) => Object.fromEntries(series.map((s) => [s.port, s[dir]]));
    // Packets chart only for an explicitly selected port, never in All ports mode.
    const single = port !== "all" && history.series.length === 1 ? history.series[0]! : null;
    return {
      rx: { lines: toLines(rx), values: values(rx, "rxMbps") },
      tx: { lines: toLines(tx), values: values(tx, "txMbps") },
      pps: single
        ? {
            lines: [
              { key: "rxPps", name: "RX", color: PALETTE[0]! },
              { key: "txPps", name: "TX", color: PALETTE[1]! },
            ] as ChartLine[],
            values: { rxPps: single.rxPps, txPps: single.txPps },
          }
        : null,
      hidden: Math.max(0, history.series.length - MAX_LINES),
    };
  }, [history, port]);

  const rows = history?.ports ?? [];
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * limit, currentPage * limit);

  const stateOf = (p: TrafficPortRow) => {
    if (live.status === "ok") {
      const l = live.ports.get(p.port);
      if (l?.status) return { text: l.status, note: "" };
    }
    return p.status ? { text: p.status, note: " (last sample)" } : { text: "—", note: "" };
  };
  const speedOf = (p: TrafficPortRow) => (live.status === "ok" ? live.ports.get(p.port)?.speed ?? "—" : "—");

  const exportColumns: ExportColumn<TrafficPortRow>[] = [
    { header: "Port", accessor: (p) => p.port },
    { header: "State", accessor: (p) => stateOf(p).text + stateOf(p).note },
    { header: "Live speed", accessor: (p) => speedOf(p) },
    { header: "RX bytes", accessor: (p) => p.counters?.rxBytes ?? "" },
    { header: "TX bytes", accessor: (p) => p.counters?.txBytes ?? "" },
    { header: "RX packets", accessor: (p) => p.counters?.rxPackets ?? "" },
    { header: "TX packets", accessor: (p) => p.counters?.txPackets ?? "" },
    { header: "Avg RX Mbps", accessor: (p) => p.avg?.rxMbps ?? "" },
    { header: "Peak RX Mbps", accessor: (p) => p.peak?.rxMbps?.value ?? "" },
    { header: "Avg TX Mbps", accessor: (p) => p.avg?.txMbps ?? "" },
    { header: "Peak TX Mbps", accessor: (p) => p.peak?.txMbps?.value ?? "" },
  ];

  const hasSeries = !!history && history.series.length > 0;
  const skipped = history?.skipped;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const skippedText = skipped
    ? [
        skipped.gapIntervals > 0 && plural(skipped.gapIntervals, "outage gap between samples", "outage gaps between samples"),
        skipped.badTimeIntervals > 0 && plural(skipped.badTimeIntervals, "sample interval with a bad timestamp", "sample intervals with bad timestamps"),
        skipped.resetPortIntervals > 0 && plural(skipped.resetPortIntervals, "port interval skipped after a counter reset", "port intervals skipped after counter resets"),
        skipped.invalidPortIntervals > 0 && plural(skipped.invalidPortIntervals, "port interval skipped for an invalid counter", "port intervals skipped for invalid counters"),
        skipped.missingPortIntervals > 0 && plural(skipped.missingPortIntervals, "port interval skipped (port missing from the previous sample)", "port intervals skipped (port missing from the previous sample)"),
      ]
        .filter(Boolean)
        .join("; ")
    : "";
  const intervalText = history
    ? history.sampleIntervalSeconds === null
      ? "The sampling interval cannot be determined (fewer than 2 stored samples). "
      : `Stored samples are about ${fmtDuration(history.sampleIntervalSeconds)} apart (median${history.sampleIntervalSamples < 3 ? `, estimated from only ${history.sampleIntervalSamples} interval${history.sampleIntervalSamples === 1 ? "" : "s"}` : ""}). `
    : "";

  const box = "rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center text-sm text-gray-500 dark:text-gray-400";

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ArrowDownUp size={20} className="text-blue-600 dark:text-blue-400" />
          <div>
            <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">Traffic</h1>
            <p className="text-xs text-gray-400 dark:text-gray-500">Per-port RX / TX history from stored counters</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={deviceId}
            onChange={(e) => {
              setDeviceId(e.target.value);
              setPort("all");
              setPage(1);
            }}
            disabled={devicesLoading || devices.length === 0}
            aria-label="Device"
            className="px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-800 dark:text-gray-100 max-w-[16rem]"
          >
            {devices.length === 0 && <option value="">{devicesLoading ? "Loading devices…" : "No devices"}</option>}
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.serialNumber})
              </option>
            ))}
          </select>

          <select
            value={port}
            onChange={(e) => {
              setPort(e.target.value);
              setPage(1);
            }}
            disabled={!deviceId}
            aria-label="Port"
            className="px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-800 dark:text-gray-100 max-w-[14rem]"
          >
            <option value="all">All ports</option>
            {selectPortOptions.map((p) => (
              <option key={p} value={p}>
                {shortPort(p)}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-gray-300 dark:border-slate-600 overflow-hidden" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setRange(r.key)}
                className={`px-3 py-2 text-sm transition-colors ${
                  range === r.key ? "bg-blue-600 text-white" : "bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setReloadKey((k) => k + 1)}
            disabled={!deviceId || loading}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {devicesError && <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">{devicesError}</div>}
      {!devicesLoading && !devicesError && devices.length === 0 && <div className={box}>No devices available to show traffic for.</div>}

      {deviceId && (
        <>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button onClick={() => setReloadKey((k) => k + 1)} className="underline">Retry</button>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <SummaryCard title="Average RX" value={history?.summary.avgRxMbps} unit=" Mbps" loading={loading} />
            <SummaryCard title="Peak RX" value={history?.summary.peakRxMbps} unit=" Mbps" loading={loading} />
            <SummaryCard title="Average TX" value={history?.summary.avgTxMbps} unit=" Mbps" loading={loading} />
            <SummaryCard title="Peak TX" value={history?.summary.peakTxMbps} unit=" Mbps" loading={loading} />
          </div>
          {history && port === "all" && hasSeries && (
            <p className="text-xs text-gray-500 dark:text-gray-400">In All ports mode each card shows the busiest single port; ports are never added together.</p>
          )}

          {history?.truncated && (
            <p className="text-xs text-amber-600 dark:text-amber-400">Very large data set: only the newest part of this period could be read{history.coveredFrom ? `; the data shown starts at ${fmtFull(history.coveredFrom)}` : ""}. Earlier samples are not included.</p>
          )}
          {history?.thinned && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Long history: only one in every {history.snapshots.stride} stored samples is used. Rates are averaged over longer steps and short bursts may be hidden.
            </p>
          )}

          {loading && !history ? (
            <div className={box}>Loading traffic history…</div>
          ) : history && port !== "all" && !history.portFound ? (
            <div className={box}>The port “{shortPort(port)}” has no stored telemetry for this device, so there is no history to show.</div>
          ) : history && !hasSeries ? (
            <div className={box}>
              No traffic history could be calculated for this range. At least two stored telemetry samples with valid counters are needed
              {history.snapshots.inWindow === 0 ? "; none were stored in this period." : "."}
            </div>
          ) : (
            history &&
            chart && (
              <>
                {port === "all" && chart.hidden > 0 && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">Charts show the {MAX_LINES} busiest of {history.series.length} ports. Choose a port to see the others; the table lists all ports.</p>
                )}
                <TrafficChart title="RX (download) Mbps" unit="Mbps" buckets={history.buckets} lines={chart.rx.lines} values={chart.rx.values} range={range} isDark={isDark} />
                <TrafficChart title="TX (upload) Mbps" unit="Mbps" buckets={history.buckets} lines={chart.tx.lines} values={chart.tx.values} range={range} isDark={isDark} />
                {chart.pps && <TrafficChart title="Packets per second" unit="pps" buckets={history.buckets} lines={chart.pps.lines} values={chart.pps.values} range={range} isDark={isDark} />}
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {intervalText}
                  {history.thinned && history.usedIntervalSeconds !== null && `Because of thinning, rates use samples about ${fmtDuration(history.usedIntervalSeconds)} apart. `}
                  Chart points average {fmtDuration(history.bucketSeconds)}; averages and peaks in the cards and table use every valid sample interval.
                  Gaps mean no reliable value (counter reset, outage, or missing data). {skippedText && `Skipped: ${skippedText}.`}
                </p>
              </>
            )
          )}

          {history && rows.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Port details</h2>
                <ExportButton filename={`traffic-${history.device.name}-${range}`} title={`Traffic – ${history.device.name} (${range})`} columns={exportColumns} rows={rows} />
              </div>
              {live.status === "loading" && <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">Reading live port state and speed from the switch…</p>}
              {live.status === "unavailable" && (
                <p className="mb-2 text-xs text-amber-600 dark:text-amber-400">
                  Live port state and speed are unavailable ({live.reason}). State shown is from the last stored sample; speed is not shown.
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-slate-700">
                      {["Port", "State", "Live speed", "RX bytes", "TX bytes", "RX packets", "TX packets", "Avg / peak RX", "Avg / peak TX"].map((h) => (
                        <th key={h} className="py-2 pr-4 font-medium whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-gray-700 dark:text-gray-200">
                    {pageRows.map((p) => {
                      const s = stateOf(p);
                      return (
                        <tr key={p.port} className="border-b border-gray-100 dark:border-slate-700/60">
                          <td className="py-2 pr-4 font-mono whitespace-nowrap">{shortPort(p.port)}</td>
                          <td className="py-2 pr-4 whitespace-nowrap">
                            <span className={s.text === "up" ? "text-green-600 dark:text-green-400" : s.text === "down" ? "text-red-500" : ""}>{s.text}</span>
                            <span className="text-xs text-gray-400">{s.note}</span>
                          </td>
                          <td className="py-2 pr-4 whitespace-nowrap">{speedOf(p)}</td>
                          <td className="py-2 pr-4 tabular-nums">{fmtCount(p.counters?.rxBytes)}</td>
                          <td className="py-2 pr-4 tabular-nums">{fmtCount(p.counters?.txBytes)}</td>
                          <td className="py-2 pr-4 tabular-nums">{fmtCount(p.counters?.rxPackets)}</td>
                          <td className="py-2 pr-4 tabular-nums">{fmtCount(p.counters?.txPackets)}</td>
                          <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{fmtRate(p.avg?.rxMbps, "")} / {fmtRate(p.peak?.rxMbps?.value, "Mbps")}</td>
                          <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{fmtRate(p.avg?.txMbps, "")} / {fmtRate(p.peak?.txMbps?.value, "Mbps")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {rows.length > PAGE_SIZES[0]! && (
                <Pagination
                  page={currentPage}
                  limit={limit}
                  totalRecords={rows.length}
                  totalPages={totalPages}
                  onPageChange={setPage}
                  onLimitChange={(l) => {
                    setLimit(l);
                    setPage(1);
                  }}
                  pageSizeOptions={PAGE_SIZES}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Traffic;
