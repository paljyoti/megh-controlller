import type { ReactNode } from "react";
import { ArrowDownUp } from "lucide-react";
import { STATE_LABEL, buildLayout, portLabels, type PanelPort, type PortMedia, type PortState } from "./portLayout";

// Presentation only: the dark switch panel and its legend, drawn from the ports it is given.

const RJ45 = "M3 36 V13 H11 V8 H16 V3 H32 V8 H37 V13 H45 V36 Z";
const SFP = "M3 11 H45 V32 H31 V28 H17 V32 H3 Z";

// The port graphic stays the same; only its colour changes for the states that need one.
const FILL: Record<PortState, string> = {
  up: "#000000",
  down: "#000000",
  shutdown: "#858b96",
  "error-down": "#dc2626",
  unknown: "#6b7280",
};

const PortGlyph = ({ media, state }: { media: PortMedia; state: PortState }) => {
  const fiber = media === "fiber";
  return (
    <svg viewBox="0 0 48 40" className="h-10 w-12" aria-hidden="true">
      <path
        data-shape={media ?? "unreported"}
        d={fiber ? SFP : RJ45}
        fill={FILL[state]}
        // Dashed outline: the data source does not say whether this port is copper or fiber.
        stroke={media === null ? "#ffffff" : undefined}
        strokeDasharray={media === null ? "3 2" : undefined}
      />
      {state === "up" && (
        <g transform={`translate(15 ${fiber ? 10 : 13})`}>
          <ArrowDownUp size={18} color="#ffffff" strokeWidth={2.2} />
        </g>
      )}
      {state === "unknown" && (
        <text x="24" y="28" textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="bold">?</text>
      )}
    </svg>
  );
};

const DOT: Record<PortState, string> = {
  up: "bg-green-400",
  down: "bg-gray-400",
  shutdown: "bg-gray-400",
  "error-down": "bg-red-500",
  unknown: "bg-gray-400",
};

const StateDot = ({ state }: { state: PortState }) => (
  <span className={`inline-block h-2 w-2 rounded-full ${DOT[state]}`} />
);

// Classification labels are independent: one port can carry AG, T and L3 together.
const Tag = ({ children, title }: { children: ReactNode; title: string }) => (
  <span
    title={title}
    data-tag={title}
    className="rounded border border-gray-400 bg-white px-0.5 text-[9px] font-bold leading-[14px] text-black"
  >
    {children}
  </span>
);

const SELECTED_RING = "ring-2 ring-[#ffe600]";

const Legend = ({ ports, showNeighbors, onDemand }: { ports: PanelPort[]; showNeighbors: boolean; onDemand: boolean }) => {
  const noTrunk = ports.every((p) => p.trunk === null);
  const noL3 = ports.every((p) => p.l3 === null);
  const none = onDemand ? "after loading port details" : "data not available";
  const item = (glyph: ReactNode, label: string) => (
    <div className="flex items-center gap-2">
      {glyph}
      <span>{label}</span>
    </div>
  );
  const state = (s: PortState) => (
    <>
      <StateDot state={s} />
      <PortGlyph media="copper" state={s} />
    </>
  );
  return (
    <div
      data-legend
      className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-gray-600 dark:text-gray-300"
    >
      {item(
        <span className={`rounded-md bg-[#b9c0cc] px-1.5 py-1 ${SELECTED_RING}`}>
          <PortGlyph media="copper" state="down" />
        </span>,
        "Selected",
      )}
      {item(<Tag title="AG port">AG1</Tag>, "AG Port")}
      {item(<Tag title="Trunk port">T</Tag>, noTrunk ? `Trunk Port (${none})` : "Trunk Port")}
      {item(<Tag title="L3 port">L3</Tag>, noL3 ? `L3 Port (${none})` : "L3 Port")}
      {item(state("up"), STATE_LABEL.up)}
      {item(state("down"), STATE_LABEL.down)}
      {item(state("shutdown"), STATE_LABEL.shutdown)}
      {item(state("error-down"), STATE_LABEL["error-down"])}
      {ports.some((p) => p.state === "unknown") && item(<PortGlyph media="copper" state="unknown" />, STATE_LABEL.unknown)}
      {item(<PortGlyph media="copper" state="down" />, "Copper")}
      {item(<PortGlyph media="fiber" state="down" />, "Fiber")}
      {ports.some((p) => p.media === null) && item(<PortGlyph media={null} state="down" />, "Media not reported")}
      {showNeighbors && item(<span className="h-3 w-3 rounded-full bg-amber-400" />, "Connected device (LLDP)")}
    </div>
  );
};

const PortFaceplate = ({
  ports,
  selected,
  onSelect,
  neighborCount,
  showNeighbors = false,
  classificationOnDemand = false,
}: {
  ports: PanelPort[];
  selected: string | null;
  onSelect: (name: string | null) => void;
  neighborCount?: (name: string) => number;
  showNeighbors?: boolean;
  classificationOnDemand?: boolean; // Trunk / L3 appear after a port's details are loaded
}) => {
  const blocks = buildLayout(ports);
  const labels = portLabels(ports);

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg" data-faceplate>
        <div className="flex w-max min-w-full gap-8 bg-[#58585c] px-6 py-4">
          {blocks.map((groups) => (
            <div key={groups[0]![0]!.name} className="flex gap-4">
              {groups.map((group) => (
                <div key={group[0]!.name} className="flex gap-0.5">
                  {group.map((p) => {
                    const connected = neighborCount?.(p.name) ?? 0;
                    const isSelected = selected === p.name;
                    const summary = [
                      p.name,
                      STATE_LABEL[p.state],
                      p.media ?? "media not reported",
                      p.agGroup ? `AG ${p.agGroup}` : "",
                      p.trunk ? "trunk" : "",
                      p.l3 ? "L3" : "",
                      connected ? `${connected} LLDP neighbor(s)` : "",
                    ]
                      .filter(Boolean)
                      .join(", ");
                    return (
                      <button
                        key={p.name}
                        type="button"
                        data-port={p.name}
                        data-state={p.state}
                        title={summary}
                        aria-label={summary}
                        aria-pressed={isSelected}
                        onClick={() => onSelect(isSelected ? null : p.name)}
                        className="flex flex-col items-center gap-1 focus:outline-none focus-visible:underline"
                      >
                        <span className="flex items-center gap-1 text-xs text-white">
                          <StateDot state={p.state} />
                          <span data-number>{labels.get(p.name)}</span>
                        </span>
                        <span
                          data-housing
                          className={`relative rounded-md bg-[#b9c0cc] px-1.5 py-2 ${isSelected ? SELECTED_RING : ""}`}
                        >
                          <PortGlyph media={p.media} state={p.state} />
                          {connected > 0 && (
                            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-black">
                              {connected}
                            </span>
                          )}
                        </span>
                        {/* Fixed height so ports with and without labels stay aligned. */}
                        <span className="flex h-4 w-[60px] justify-center gap-0.5" data-tags>
                          {p.agGroup && <Tag title="AG port">AG{p.agGroup}</Tag>}
                          {p.trunk && <Tag title="Trunk port">T</Tag>}
                          {p.l3 && <Tag title="L3 port">L3</Tag>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <Legend ports={ports} showNeighbors={showNeighbors} onDemand={classificationOnDemand} />
    </div>
  );
};

export default PortFaceplate;
