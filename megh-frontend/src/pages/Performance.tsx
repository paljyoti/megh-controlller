import { useEffect, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../services/api";
import { monitorApi, type TemperatureData } from "../services/monitorApi";
import { performanceApi, type MetricSample, type PerformanceHistory, type PerformancePoint, type PerformanceRange } from "../services/performanceApi";
import { useTheme } from "../context/ThemeContext";
import { chartTooltipStyle } from "../component/dashboard/dashboardTheme";

// Performance: CPU / memory / temperature history for one device (GET /device/:id/performance)
// plus the switch's own temperature thresholds read live with "show temperature".

interface DeviceOption {
  id: string;
  name: string;
  serialNumber: string;
}

const RANGES: { key: PerformanceRange; label: string }[] = [
  { key: "4h", label: "4 hours" },
  { key: "24h", label: "24 hours" },
  { key: "7d", label: "7 days" },
];

// Backend alarm limits (telemetryHandler.ts): CPU > 90 %, memory > 85 %.
const CPU_LIMIT = 90;
const MEMORY_LIMIT = 85;

const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const fmtTime = (iso: string, range: PerformanceRange) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return range === "7d"
    ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
    : d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
};
const fmtFull = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "--" : d.toLocaleString("en-US");
};

type ThresholdState =
  | { status: "loading" }
  | { status: "ok"; data: TemperatureData }
  | { status: "unavailable"; reason: string };

const SummaryCard = ({ title, sample, unit, loading }: { title: string; sample: MetricSample | null | undefined; unit: string; loading: boolean }) => (
  <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
    <p className="text-xs text-gray-500 dark:text-gray-400">{title}</p>
    <p className="mt-1 text-2xl font-semibold text-gray-800 dark:text-gray-100">
      {loading ? "…" : sample ? `${sample.value}${unit}` : "--"}
    </p>
    <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500">{sample && !loading ? fmtFull(sample.at) : " "}</p>
  </div>
);

interface ThresholdLine {
  y: number;
  label: string;
  color: string;
  // Where the label sits; close-together lines use different corners so labels never overlap.
  position?: "insideTopRight" | "insideTopLeft" | "insideBottom";
}

const MetricChart = ({
  title,
  dataKey,
  unit,
  color,
  points,
  range,
  isDark,
  lines,
  domain,
}: {
  title: string;
  dataKey: "cpu" | "memory" | "temperature";
  unit: string;
  color: string;
  points: PerformancePoint[];
  range: PerformanceRange;
  isDark: boolean;
  lines: ThresholdLine[];
  domain?: [number, number];
}) => {
  const tick = { fontSize: 11, fill: isDark ? "#cbd5e1" : "#64748b" };
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
      <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">{title}</h2>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 10, right: 24, left: -10, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#334155" : "#e2e8f0"} />
            <XAxis dataKey="time" tick={tick} tickFormatter={(v: string) => fmtTime(v, range)} minTickGap={32} />
            <YAxis tick={tick} unit={unit} domain={domain ?? ["auto", "auto"]} />
            <Tooltip
              contentStyle={chartTooltipStyle(isDark)}
              labelFormatter={(v) => fmtFull(String(v))}
              formatter={(v) => [`${v}${unit}`, title]}
            />
            {lines.map((l) => (
              <ReferenceLine
                key={l.label}
                y={l.y}
                stroke={l.color}
                strokeDasharray="6 4"
                ifOverflow="extendDomain"
                label={{ value: l.label, position: l.position ?? "insideTopRight", fill: l.color, fontSize: 11 }}
              />
            ))}
            <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

const Performance = () => {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [range, setRange] = useState<PerformanceRange>("24h");

  // Results are stored with the request key they belong to; "loading" is simply "the stored
  // result is for an older key", so a stale response can never be shown for the new selection.
  const [reloadKey, setReloadKey] = useState(0);
  const key = `${deviceId}|${range}|${reloadKey}`;
  const [historyResult, setHistoryResult] = useState<{ key: string; data: PerformanceHistory | null; error: string } | null>(null);
  const [thresholdResult, setThresholdResult] = useState<{ key: string; state: Exclude<ThresholdState, { status: "loading" }> } | null>(null);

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

  // History (database) – reloads on device / range / Refresh.
  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    performanceApi
      .get(deviceId, range)
      .then((res) => !cancelled && setHistoryResult({ key, data: res.data.data, error: "" }))
      .catch((err) => !cancelled && setHistoryResult({ key, data: null, error: errorMessage(err, "Failed to load performance history") }));
    return () => {
      cancelled = true;
    };
  }, [deviceId, range, key]);

  // Switch thresholds (live "show temperature") – independent of the history, so a slow or
  // failing switch never delays or breaks the charts. Not tied to the time range.
  const thresholdKey = `${deviceId}|${reloadKey}`;
  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    monitorApi
      .get(deviceId, "temperature")
      .then((res) => {
        if (cancelled) return;
        const r = res.data.data;
        setThresholdResult({ key: thresholdKey, state: r.supported ? { status: "ok", data: r.data } : { status: "unavailable", reason: r.reason } });
      })
      .catch((err) => !cancelled && setThresholdResult({ key: thresholdKey, state: { status: "unavailable", reason: errorMessage(err, "Could not read the switch") } }));
    return () => {
      cancelled = true;
    };
  }, [deviceId, thresholdKey]);

  const loading = !historyResult || historyResult.key !== key;
  const history = historyResult?.key === key ? historyResult.data : null;
  const error = historyResult?.key === key ? historyResult.error : "";
  const thresholds: ThresholdState = thresholdResult?.key === thresholdKey ? thresholdResult.state : { status: "loading" };

  const tempLines: ThresholdLine[] = (() => {
    if (thresholds.status !== "ok") return [];
    const t = thresholds.data;
    const lines: ThresholdLine[] = [];
    if (t.warningClear !== null) lines.push({ y: t.warningClear, label: `Warning clear ${t.warningClear}°C`, color: "#eab308", position: "insideBottom" });
    if (t.warningTrigger !== null) lines.push({ y: t.warningTrigger, label: `Warning trigger ${t.warningTrigger}°C`, color: "#f97316", position: "insideTopLeft" });
    if (t.shutdown !== null) lines.push({ y: t.shutdown, label: `Shutdown ${t.shutdown}°C`, color: "#ef4444" });
    return lines;
  })();

  const hasData = !!history && history.points.length > 0;
  const summary = history?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity size={20} className="text-blue-600 dark:text-blue-400" />
          <div>
            <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">Performance</h1>
            <p className="text-xs text-gray-400 dark:text-gray-500">CPU, memory and temperature history</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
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

          <div className="inline-flex rounded-lg border border-gray-300 dark:border-slate-600 overflow-hidden" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setRange(r.key)}
                className={`px-3 py-2 text-sm transition-colors ${
                  range === r.key
                    ? "bg-blue-600 text-white"
                    : "bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700"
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
      {!devicesLoading && !devicesError && devices.length === 0 && (
        <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center text-sm text-gray-500 dark:text-gray-400">
          No devices available to show performance for.
        </div>
      )}

      {deviceId && (
        <>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button onClick={() => setReloadKey((k) => k + 1)} className="underline">Retry</button>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <SummaryCard title="Current CPU" sample={summary?.current.cpu} unit="%" loading={loading} />
            <SummaryCard title="Peak CPU" sample={summary?.peak.cpu} unit="%" loading={loading} />
            <SummaryCard title="Current Memory" sample={summary?.current.memory} unit="%" loading={loading} />
            <SummaryCard title="Peak Memory" sample={summary?.peak.memory} unit="%" loading={loading} />
            <SummaryCard title="Current Temperature" sample={summary?.current.temperature} unit="°C" loading={loading} />
            <SummaryCard title="Peak Temperature" sample={summary?.peak.temperature} unit="°C" loading={loading} />
          </div>

          {loading && !history ? (
            <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center text-sm text-gray-500 dark:text-gray-400">
              Loading performance history…
            </div>
          ) : !error && history && !hasData ? (
            <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center text-sm text-gray-500 dark:text-gray-400">
              No telemetry was recorded for this device in the selected time range.
            </div>
          ) : (
            hasData && (
              <>
                {history!.truncated && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">Very large data set: only the most recent samples are shown.</p>
                )}
                <MetricChart title="CPU usage" dataKey="cpu" unit="%" color="#3b82f6" points={history!.points} range={range} isDark={isDark}
                  lines={[{ y: CPU_LIMIT, label: `Alarm threshold ${CPU_LIMIT}%`, color: "#ef4444" }]} domain={[0, 100]} />
                <MetricChart title="Memory usage" dataKey="memory" unit="%" color="#8b5cf6" points={history!.points} range={range} isDark={isDark}
                  lines={[{ y: MEMORY_LIMIT, label: `Alarm threshold ${MEMORY_LIMIT}%`, color: "#ef4444" }]} domain={[0, 100]} />
                <MetricChart title="Temperature" dataKey="temperature" unit="°C" color="#f59e0b" points={history!.points} range={range} isDark={isDark}
                  lines={tempLines} />
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {thresholds.status === "loading" && "Reading the switch's temperature thresholds…"}
                  {thresholds.status === "ok" && tempLines.length > 0 &&
                    "Temperature threshold lines show the switch's current configuration, read live with “show temperature”. They are not stored with the history, so they may differ from the values in effect when older readings were taken."}
                  {thresholds.status === "ok" && tempLines.length === 0 && "The switch did not report valid temperature thresholds, so no threshold lines are drawn."}
                  {thresholds.status === "unavailable" && `Temperature thresholds are unavailable (${thresholds.reason}); no threshold lines are drawn.`}
                </p>
              </>
            )
          )}
        </>
      )}
    </div>
  );
};

export default Performance;
