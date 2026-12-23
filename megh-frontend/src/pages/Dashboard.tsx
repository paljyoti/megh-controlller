import { lazy, Suspense, useEffect, useState } from "react";
import { Responsive, WidthProvider, type Layout } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LabelList,
} from "recharts";
import { Server, Building2, Activity, Bell, LayoutGrid, Save, RotateCcw } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { api, getUser } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import StatCard from "../component/StatCard";
import StatusPie from "../component/dashboard/StatusPie";
import { DASH_COLORS, chartTooltipStyle } from "../component/dashboard/dashboardTheme";

const ResponsiveGridLayout = WidthProvider(Responsive);

// Leaflet is only loaded when the dashboard renders the map, keeping it out of the main bundle.
const DeviceMap = lazy(() => import("../component/dashboard/DeviceMap"));

// Each dashboard section is one grid item. The default positions below are the Standard layout
// (12-column grid, rowHeight 50px). A user's saved layout only overrides these positions.
const DEFAULT_LAYOUT: Layout[] = [
  { i: "statOrgs", x: 0, y: 0, w: 3, h: 2, minW: 2, minH: 2 },
  { i: "statDevices", x: 3, y: 0, w: 3, h: 2, minW: 2, minH: 2 },
  { i: "statStatus", x: 6, y: 0, w: 3, h: 2, minW: 2, minH: 2 },
  { i: "statAlarms", x: 9, y: 0, w: 3, h: 2, minW: 2, minH: 2 },
  { i: "deviceHealth", x: 0, y: 2, w: 4, h: 5, minW: 2, minH: 4 },
  { i: "deviceMap", x: 4, y: 2, w: 8, h: 5, minW: 4, minH: 5 },
  { i: "orgChart", x: 0, y: 7, w: 12, h: 6, minW: 4, minH: 5 },
  { i: "recentAlarms", x: 0, y: 13, w: 12, h: 7, minW: 4, minH: 4 },
];

// Saved as [{ id, layout: { x, y, w, h } }] for the logged-in user. Unknown or missing ids fall
// back to the default position, so the Standard layout is always complete.
// A layout saved when the Network Overview chart still existed has a "networkOverview" entry: the
// map takes over that position (and the row is made tall enough for it).
const mergeSavedLayout = (saved: { id: string; layout: { x: number; y: number; w: number; h: number } }[] | null) => {
  const oldChart = saved?.find((item) => item.id === "networkOverview");
  return DEFAULT_LAYOUT.map((d) => {
    const s = d.i === "deviceMap" && oldChart ? oldChart : saved?.find((item) => item.id === d.i);
    if (!s) return d;
    const sharesChartRow = d.i === "deviceHealth" && oldChart?.layout.y === s.layout.y;
    const h = oldChart && (d.i === "deviceMap" || sharesChartRow) ? Math.max(s.layout.h, 6) : s.layout.h;
    return { ...d, x: s.layout.x, y: s.layout.y, w: Math.max(s.layout.w, d.minW ?? 1), h };
  });
};

interface Device {
  id: string;
  status: string;
  orgs?: { id: string; name: string } | null;
}

interface Org {
  id: string;
  name: string;
  _count?: { devices: number; users: number };
}

const devicesPath = (status: "online" | "offline", organizationId?: string) => {
  const params = new URLSearchParams({ status });
  if (organizationId) params.set("organizationId", organizationId);
  return `/devices?${params}`;
};

interface Alarm {
  id: string;
  type: string;
  severity: "critical" | "warning" | "info";
  message: string;
  status: string;
  triggeredAt: string;
  device: { id: string; name: string; serialNumber: string };
}

interface AlarmSummary {
  active: number;
  critical: number;
  warning: number;
  total: number;
}

// How often the dashboard re-reads its data while the tab is visible.
const REFRESH_MS = 15000;

const severityDot: Record<string, string> = {
  critical: "bg-red-500",
  warning: "bg-amber-500",
  info: "bg-blue-500",
};

const Dashboard = () => {
  // Same rule as the sidebar: only SUPERADMIN and ADMIN can open the Organizations page.
  const canOpenOrgs = ["SUPERADMIN", "ADMIN"].includes(getUser()?.role ?? "");
  const navigate = useNavigate();
  const { theme } = useTheme();
  const [devices, setDevices] = useState<Device[]>([]);
  // null when the caller may not list organizations (GET /orgs/all is SUPERADMIN only).
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [alarmSummary, setAlarmSummary] = useState<AlarmSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Section layout — savedLayout is the user's saved positions (or the default). draftLayout holds
  // in-progress changes while editing, so Cancel can discard them.
  const [savedLayout, setSavedLayout] = useState<Layout[]>(DEFAULT_LAYOUT);
  const [draftLayout, setDraftLayout] = useState<Layout[]>(DEFAULT_LAYOUT);
  const [layoutLoaded, setLayoutLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [layoutError, setLayoutError] = useState("");
  const [breakpoint, setBreakpoint] = useState("lg");

  useEffect(() => {
    api
      .getDashboardLayout()
      .then((res) => setSavedLayout(mergeSavedLayout(res.data.data.widgets)))
      .catch(() => setSavedLayout(DEFAULT_LAYOUT))
      .finally(() => setLayoutLoaded(true));
  }, []);

  useEffect(() => {
    let active = true;
    // A failed request keeps the values already on screen; the next refresh tries again.
    const load = () =>
      Promise.allSettled([
        api.getAllDevices().then((res) => active && setDevices(res.data.data.devices)),
        // 403 for ADMIN/USER, which leaves orgs null.
        api.getAllOrgs().then((res) => active && setOrgs(res.data.data.orgs)),
        api.getAllAlarms({ limit: 10 }).then((res) => active && setAlarms(res.data.data.alarms)),
        api.getAlarmSummary().then((res) => active && setAlarmSummary(res.data.data)),
      ]).finally(() => active && setLoading(false));

    const refresh = () => {
      if (!document.hidden) load();
    };
    load();
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const totalDevices = devices.length;
  const onlineDevices = devices.filter((d) => d.status === "online").length;
  const offlineDevices = totalDevices - onlineDevices;
  const onlinePct = totalDevices > 0 ? ((onlineDevices / totalDevices) * 100).toFixed(1) : "0";

  const orgMap = new Map<string | null, { id: string | null; name: string; up: number; down: number }>();
  devices.forEach((d) => {
    const id = d.orgs?.id ?? null;
    const orgName = d.orgs?.name || "Unassigned";
    const org = orgMap.get(id) || { id, name: orgName, up: 0, down: 0 };
    if (d.status === "online") org.up++;
    else org.down++;
    orgMap.set(id, org);
  });
  const orgData = Array.from(orgMap.values());

  // The organization list includes organizations with no devices. Without it (ADMIN/USER), fall
  // back to the organizations found on the visible devices.
  const totalOrgs = orgs ? orgs.length : orgData.length;
  const orgChartData = orgs
    ? orgs.map((o) => orgMap.get(o.id) ?? { id: o.id, name: o.name, up: 0, down: 0 })
    : orgData;

  const healthData = [
    { name: "Online", value: onlineDevices, color: DASH_COLORS.online },
    { name: "Offline", value: offlineDevices, color: DASH_COLORS.offline },
  ];
  // Inactive = every alarm that is no longer active (acknowledged or resolved).
  const activeAlarms = alarmSummary?.active ?? 0;
  const alarmData = [
    { name: "Active", value: activeAlarms, color: DASH_COLORS.alarmActive },
    { name: "Inactive", value: Math.max((alarmSummary?.total ?? 0) - activeAlarms, 0), color: DASH_COLORS.alarmInactive },
  ];
  const isDark = theme === "dark";
  const segmentLabel = ({ x, y, width, height, value }: { x?: unknown; y?: unknown; width?: unknown; height?: unknown; value?: unknown }) =>
    Number(value) > 0 && Number(height) >= 14 ? (
      <text x={Number(x) + Number(width) / 2} y={Number(y) + Number(height) / 2} textAnchor="middle" dominantBaseline="central" fill="#ffffff" fontSize={11} fontWeight={600} pointerEvents="none">
        {String(value)}
      </text>
    ) : null;
  const axisTick = { fontSize: 11, fill: isDark ? "#cbd5e1" : "#64748b" };

  if (loading || !layoutLoaded) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-gray-500 dark:text-gray-400">Loading...</p>
      </div>
    );
  }

  // Only the 12-column (lg) layout is edited and saved. Smaller screens use RGL's generated
  // layout, so edits made there are ignored.
  const handleLayoutChange = (newLayout: Layout[]) => {
    if (editing && breakpoint === "lg") setDraftLayout(newLayout);
  };

  const startEditing = () => {
    setDraftLayout(savedLayout);
    setLayoutError("");
    setEditing(true);
  };

  // Cancel just leaves edit mode; the grid goes back to savedLayout, so nothing changes.
  const cancelEditing = () => {
    setEditing(false);
    setLayoutError("");
  };

  const handleSaveLayout = async () => {
    setSaving(true);
    setLayoutError("");
    try {
      await api.saveDashboardLayout(
        draftLayout.map((l) => ({ id: l.i, layout: { x: l.x, y: l.y, w: l.w, h: l.h } }))
      );
      setSavedLayout(draftLayout);
      setEditing(false);
    } catch {
      setLayoutError("Failed to save layout");
    } finally {
      setSaving(false);
    }
  };

  const handleResetLayout = async () => {
    if (!confirm("Reset the dashboard layout to the default?")) return;
    setSaving(true);
    setLayoutError("");
    try {
      await api.resetDashboardLayout();
      setSavedLayout(DEFAULT_LAYOUT);
      setDraftLayout(DEFAULT_LAYOUT);
      setEditing(false);
    } catch {
      setLayoutError("Failed to reset layout");
    } finally {
      setSaving(false);
    }
  };

  // In edit mode the section content ignores clicks, so "View All" and similar buttons do not fire
  // while the user is dragging. The grid item itself still receives the drag.
  const sectionBody = (child: React.ReactNode) => (
    <div className={`h-full [&>div]:h-full ${editing ? "pointer-events-none cursor-move" : ""}`}>{child}</div>
  );

  // Makes a dashboard section open an existing page. (Edit mode already ignores clicks inside
  // sections, see sectionBody.)
  const linkTo = (path: string, label: string, child: React.ReactNode) => (
    <div
      role="link"
      tabIndex={0}
      aria-label={label}
      onClick={() => navigate(path)}
      onKeyDown={(e) => e.key === "Enter" && navigate(path)}
      className="h-full cursor-pointer rounded-xl [&>div]:h-full transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      {child}
    </div>
  );

  return (
    <div className="space-y-2">

      {/* Welcome
      <div>
        <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">
          Welcome back, {user?.name || "User"}
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 capitalize">
          Role: {user?.role || "-"}
          {user?.orgs ? ` | ${user.orgs.name}` : ""}
        </p>
      </div> */}

      <ResponsiveGridLayout
        className="layout"
        layouts={{ lg: editing ? draftLayout : savedLayout }}
        breakpoints={{ lg: 996, md: 768, sm: 480, xs: 0 }}
        cols={{ lg: 12, md: 10, sm: 6, xs: 4 }}
        rowHeight={50}
        margin={[12, 12]}
        isDraggable={editing}
        isResizable={editing}
        onLayoutChange={handleLayoutChange}
        onBreakpointChange={setBreakpoint}
      >
        <div key="statOrgs">
          {sectionBody(
            (() => {
              const card = (
                <StatCard
                  title="Total Organizations"
                  value={totalOrgs}
                  subtitle="Registered Organizations"
                  icon={<Building2 size={20} />}
                  color="purple"
                />
              );
              return canOpenOrgs ? linkTo("/organizations", "Open organizations", card) : card;
            })()
          )}
        </div>
        <div key="statDevices">
          {sectionBody(
            linkTo(
              "/devices",
              "Open devices",
              <StatCard
                title="Total Devices"
                value={totalDevices}
                subtitle="All Registered Devices"
                icon={<Server size={20} />}
                color="blue"
              />
            )
          )}
        </div>
        <div key="statStatus">
          {sectionBody(
            <StatCard
              title="Online / Offline"
              value={(
                <>
                  <Link to={devicesPath("online")} aria-label={`Online devices: ${onlineDevices}`} className="hover:underline">{onlineDevices}</Link>
                  {" / "}
                  <Link to={devicesPath("offline")} aria-label={`Offline devices: ${offlineDevices}`} className="hover:underline">{offlineDevices}</Link>
                </>
              )}
              subtitle={`${onlinePct}% online`}
              icon={<Activity size={20} />}
              color="green"
            />
          )}
        </div>
        <div key="statAlarms">
          {sectionBody(
            <StatCard
              title="Total Alarms"
              value={alarmSummary?.total ?? 0}
              subtitle={`${alarmSummary?.active ?? 0} active (${alarmSummary?.critical ?? 0} critical, ${alarmSummary?.warning ?? 0} warning)`}
              icon={<Bell size={20} />}
              color="amber"
            />
          )}
        </div>

        {/* Device Location map */}
        <div key="deviceMap">
          {sectionBody(
            <Suspense
              fallback={
                <div className="h-full flex items-center justify-center bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-sm text-gray-500">
                  Loading map...
                </div>
              }
            >
              <DeviceMap />
            </Suspense>
          )}
        </div>

        {/* Device Status */}
        <div key="deviceHealth">
          {sectionBody(
            <StatusPie
              title="Device Status"
              subtitle="Online and offline devices"
              data={healthData}
              isDark={isDark}
              emptyText="No devices yet."
              onSelect={(slice) => navigate(devicesPath(slice.name === "Online" ? "online" : "offline"))}
            />
          )}
        </div>

        {/* Organization-wise data and alarm status share one grid section */}
        <div key="orgChart">
          {sectionBody(
            <div className="h-full grid gap-3 overflow-auto grid-cols-1 md:grid-cols-2 auto-rows-[minmax(280px,1fr)]">
              <div className="min-w-0 min-h-0 flex flex-col bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                      {canOpenOrgs ? <Link to="/organizations" className="hover:underline">Organization Overview</Link> : "Organization Overview"}
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Up and down devices per organization</p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-gray-600 dark:text-gray-300">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: DASH_COLORS.online }} /> UP Devices
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: DASH_COLORS.offline }} /> DOWN Devices
                    </span>
                  </div>
                </div>
                {orgChartData.length === 0 ? (
                  <p className="text-sm text-gray-400 dark:text-gray-500">No organization data.</p>
                ) : (
                  // Vertical bars; scrolls sideways once there are too many organizations to fit.
                  <div data-scroller="true" className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden">
                    <div className="h-full" style={{ minWidth: orgChartData.length * 90 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={orgChartData} margin={{ top: 18, right: 8, left: -24, bottom: 0 }} barGap={4}>
                          <CartesianGrid vertical={false} stroke={isDark ? "#334155" : "#e5e7eb"} />
                          <XAxis
                            dataKey="name"
                            interval={0}
                            tickLine={false}
                            axisLine={{ stroke: isDark ? "#475569" : "#e2e8f0" }}
                            tick={axisTick}
                            tickFormatter={(name: string) => (name.length > 12 ? `${name.slice(0, 11)}…` : name)}
                          />
                          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={axisTick} />
                          <Tooltip
                            cursor={{ fill: isDark ? "#33415566" : "#f1f5f9" }}
                            contentStyle={chartTooltipStyle(isDark)}
                          />
                          {/* Stacked: the bar's total height is the organization's device count. */}
                          <Bar dataKey="up" name="UP Devices" stackId="status" fill={DASH_COLORS.online} maxBarSize={36} isAnimationActive={false}
                            className="cursor-pointer"
                            onClick={(bar) => {
                              if (bar.payload?.id) navigate(devicesPath("online", bar.payload.id));
                            }}
                          >
                            <LabelList dataKey="up" content={segmentLabel} />
                          </Bar>
                          <Bar dataKey="down" name="DOWN Devices" stackId="status" fill={DASH_COLORS.offline} maxBarSize={36} radius={[6, 6, 0, 0]} isAnimationActive={false}
                            className="cursor-pointer"
                            onClick={(bar) => {
                              if (bar.payload?.id) navigate(devicesPath("offline", bar.payload.id));
                            }}
                          >
                            <LabelList dataKey="down" content={segmentLabel} />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>

              <StatusPie
                title="Alarm Status"
                subtitle="Active and inactive alarms"
                data={alarmData} isDark={isDark} emptyText="No alarms." />
            </div>
          )}
        </div>

        {/* Recent Alarms */}
        <div key="recentAlarms">
          {sectionBody(
      <div className="h-full flex flex-col bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Recent Alarms</h2>
            <p className="text-xs text-gray-400 dark:text-gray-500">Latest 10 alarms</p>
          </div>
          <button
            onClick={() => navigate("/alarms/active")}
            className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
          >
            View All
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto">
          {alarms.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-500">No active alarms.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-50 dark:bg-slate-700 text-xs text-gray-500 dark:text-gray-300">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Severity</th>
                  <th className="text-left font-medium px-3 py-2">Message</th>
                  <th className="text-left font-medium px-3 py-2">Device</th>
                  <th className="text-left font-medium px-3 py-2">Type</th>
                  <th className="text-right font-medium px-3 py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {alarms.map((alarm) => (
                  <tr key={alarm.id} className="hover:bg-gray-50 dark:hover:bg-slate-700/50">
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-2 capitalize text-gray-600 dark:text-gray-300">
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${severityDot[alarm.severity]}`} />
                        {alarm.severity}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-800 dark:text-gray-200">{alarm.message}</td>
                    <td className="px-3 py-2.5 text-gray-500 dark:text-gray-400">{alarm.device?.name}</td>
                    <td className="px-3 py-2.5 text-gray-500 dark:text-gray-400">{alarm.type}</td>
                    <td className="px-3 py-2.5 text-right text-gray-400 dark:text-gray-500 whitespace-nowrap">
                      {new Date(alarm.triggeredAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
          )}
        </div>
      </ResponsiveGridLayout>

      {/* Floating Customize control — fixed to the top-right so it takes no space in the dashboard */}
      <div className="fixed top-20 right-6 z-40 flex items-center gap-2">
        {editing ? (
          <div className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-full shadow-lg px-2 py-1.5">
            {layoutError && <p className="text-red-500 text-xs px-2">{layoutError}</p>}
            <button
              onClick={handleResetLayout}
              disabled={saving}
              title="Reset to default"
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-full text-red-500 hover:bg-red-50 dark:hover:bg-slate-700 disabled:opacity-60"
            >
              <RotateCcw size={14} /> Reset
            </button>
            <button
              onClick={cancelEditing}
              disabled={saving}
              className="px-3 py-1.5 text-sm rounded-full text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveLayout}
              disabled={saving}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Save size={14} /> {saving ? "Saving..." : "Save"}
            </button>
          </div>
        ) : (
          <button
            onClick={startEditing}
            title="Customize dashboard"
            aria-label="Customize dashboard"
            className="p-3 rounded-full bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 shadow-lg text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            <LayoutGrid size={18} />
          </button>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
