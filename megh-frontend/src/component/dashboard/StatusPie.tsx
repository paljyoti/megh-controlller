import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { chartTooltipStyle } from "./dashboardTheme";

// Dashboard donut card: centred chart with the largest share in the middle, counts below.

interface Slice {
  name: string;
  value: number;
  color: string;
}

const percent = (value: number, total: number) => (total > 0 ? Math.round((value / total) * 100) : 0);

const StatusPie = ({
  title,
  subtitle,
  data,
  isDark,
  emptyText,
  onSelect,
}: {
  title: string;
  subtitle: string;
  data: Slice[];
  isDark: boolean;
  emptyText: string;
  onSelect?: (slice: Slice) => void;
}) => {
  const total = data.reduce((sum, s) => sum + s.value, 0);
  const slices = data.filter((s) => s.value > 0);
  const largest = [...slices].sort((a, b) => b.value - a.value)[0];

  return (
    <div className="h-full min-h-0 flex flex-col bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 transition-colors">
      <div>
        <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{title}</h2>
        <p className="text-xs text-gray-400 dark:text-gray-500">{subtitle}</p>
      </div>

      {total === 0 ? (
        <div className="flex-1 flex items-center justify-center text-sm text-gray-400 dark:text-gray-500">
          {emptyText}
        </div>
      ) : (
        <>
          <div className="relative flex-1 min-h-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="80%"
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={slices.length > 1 ? 3 : 0}
                  cornerRadius={4}
                  stroke="none"
                  isAnimationActive={false}
                  className={onSelect ? "cursor-pointer" : undefined}
                  onClick={onSelect ? (_, index) => {
                    const slice = slices[index];
                    if (slice) onSelect(slice);
                  } : undefined}
                  labelLine={{ stroke: isDark ? "#64748b" : "#cbd5e1" }}
                  label={({ x, y, cx, name }) => (
                    <text
                      x={x}
                      y={y}
                      textAnchor={Number(x) > Number(cx) ? "start" : "end"}
                      dominantBaseline="central"
                      fontSize={11}
                      fill={isDark ? "#cbd5e1" : "#475569"}
                    >
                      {name}
                    </text>
                  )}
                >
                  {slices.map((s) => (
                    <Cell key={s.name} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={chartTooltipStyle(isDark)} itemStyle={{ color: isDark ? "#e2e8f0" : "#334155" }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none leading-tight">
              <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">{largest?.name}</span>
              <span className="text-lg font-bold text-gray-900 dark:text-gray-100">
                {percent(largest?.value ?? 0, total)}%
              </span>
              <span className="text-[11px] text-gray-400">Total: {total}</span>
            </div>
          </div>

        </>
      )}
      {(total > 0 || onSelect) && (
        <ul className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
          {data.map((s) => {
            const count = (
              <>
                <span className="w-4 h-2.5 rounded-sm" style={{ background: s.color }} />
                {s.name}
                <span className="font-semibold text-gray-800 dark:text-gray-100">{s.value}</span>
                <span className="text-gray-400">({percent(s.value, total)}%)</span>
              </>
            );
            return (
              <li key={s.name}>
                {onSelect ? (
                  <button type="button" onClick={() => onSelect(s)} className="flex items-center gap-1.5 rounded-sm hover:underline focus-visible:outline focus-visible:outline-blue-500">
                    {count}
                  </button>
                ) : <span className="flex items-center gap-1.5">{count}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default StatusPie;
