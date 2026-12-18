import { useEffect, useRef, useState } from "react";
import switchPhoto from "../../assets/switch-tr-ms2910-p.png";
import type { PortRow } from "../../services/monitorApi";
import { Panel, KeyValueGrid } from "./MonitorShared";
import { text, useMonitor } from "./monitorHelpers";
import { UNAVAILABLE, portKey, vlanMembership, type PortConfigSource } from "./portConfig";
import { STATE_LABEL, mediaFrom, parsePortName, stateFrom, type PortState } from "./portLayout";

// Front panel drawn from the ports the switch actually reports, for any model: nothing here is
// fixed to a port count. Copper ports are drawn as RJ45 jacks in two rows (odd position on top,
// even below, like the physical switch), 24 ports per row of jacks, with further rows for larger
// switches. Fiber ports are drawn as SFP cages. Everything shown about a port is read from the
// switch ("show interface brief", "show vlan all", "show poe interfaces"). Read-only: nothing is
// sent to the switch.

type Kind = "rj45" | "sfp";

interface Slot {
  kind: Kind;
  label: string; // number printed under the port
  port: PortRow;
}

const sortKey = (p: PortRow) => {
  const x = parsePortName(p.name);
  return x ? { slot: x.slot, port: x.port, type: x.type } : null;
};

const byPortNumber = (a: PortRow, b: PortRow) => {
  const x = sortKey(a);
  const y = sortKey(b);
  if (!x || !y) return x ? -1 : y ? 1 : a.name.localeCompare(b.name);
  return x.slot.localeCompare(y.slot, undefined, { numeric: true }) || x.port - y.port || x.type.localeCompare(y.type);
};

// One slot per reported port, nothing added. Fiber ports are SFP cages; everything else
// (including a port whose media the switch does not report) is an RJ45 jack.
const buildSlots = (ports: PortRow[]): Slot[] => {
  const seen = new Map<number, number>();
  ports.forEach((p) => {
    const n = parsePortName(p.name)?.port;
    if (n !== undefined) seen.set(n, (seen.get(n) ?? 0) + 1);
  });
  const label = (p: PortRow) => {
    const x = parsePortName(p.name);
    return !x ? p.name : seen.get(x.port)! > 1 && x.slot ? `${x.slot}/${x.port}` : String(x.port);
  };
  return [...ports].sort(byPortNumber).map((p): Slot => ({
    kind: mediaFrom(p.mediaType) === "fiber" ? "sfp" : "rj45",
    label: label(p),
    port: p,
  }));
};

// Green = up, red = down (including shutdown / error-down), grey = unknown.
const LED: Record<PortState, string> = {
  up: "#22c55e",
  down: "#ef4444",
  shutdown: "#ef4444",
  "error-down": "#ef4444",
  unknown: "#9ca3af",
};

const stateOf = (slot: Slot): PortState => stateFrom(slot.port.status, slot.port.reason);

type PoeRow = { port: string; name: string; enabled: boolean | null; status: string | null; powerW: string | null };

const poeText = (poe: PoeRow[] | null | undefined, port: PortRow): string => {
  if (poe === undefined) return "Loading...";
  if (poe === null) return "N/A";
  const row = poe.find((r) => portKey(r.port) === portKey(port.name) || portKey(r.name) === portKey(port.name));
  if (!row) return "N/A";
  if (row.enabled === false) return "Disabled";
  const parts = [row.enabled ? "Enabled" : null, row.status, row.powerW ? `${row.powerW} W` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "N/A";
};

const vlanText = (config: PortConfigSource, port: PortRow): string => {
  if (config === "loading") return "Loading...";
  const v = vlanMembership(config, port.name);
  if (!v) return "N/A";
  const parts = [
    v.untagged.length ? `Untagged ${v.untagged.join(", ")}` : "",
    v.tagged.length ? `Tagged ${v.tagged.join(", ")}` : "",
  ].filter(Boolean);
  return parts.join(" · ") || "None listed";
};

const speedText = (p: PortRow) => text(p.speed);

interface Tip {
  slot: Slot;
  x: number;
  y: number;
}

// ── Faceplate geometry (SVG units; the drawing scales to the available width) ────────────
const PITCH = 62; // one column of two jacks
const JACK_W = 52;
const JACK_H = 46;
const JACK_GAP = 8;
const PAD = 8;
const LEFT = 190; // brand area
const FIRST_Y = 66; // jacks start lower on the first band: legend strip and branding sit above
const NEXT_Y = 16; // later bands carry no branding
const FRAME_H = 2 * JACK_H + JACK_GAP + 2 * PAD;
const BAND_GAP = 14;
const COLS_PER_BAND = 12; // 24 ports per band
const SFP_PITCH = 80;
const SFP_W = 66;
const SFP_GAP = 26;
const RIGHT = 175; // Console / RST / system LEDs
const BODY = "#262b3a"; // matches the photo's panel colour, so the cropped branding blends in
const BEIGE = "#cbc4b2";

// Branding is cropped from the project's own photo of the unit (same asset, no new files).
const PHOTO_W = 1142;
const PHOTO_H = 251;
const LOGO_CROP = { x: 40, y: 40, w: 160, h: 60 }; // Techroutes wordmark + MAKE IN INDIA
const TIGER_CROP = { x: 830, y: 18, w: 182, h: 78 }; // Make in India tiger + emblem

const bandY = (bi: number) => (bi === 0 ? FIRST_Y : NEXT_Y);
const bandH = (bi: number) => bandY(bi) + FRAME_H + 26;

interface Band {
  rj: Slot[];
  sfp: Slot[];
}

const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// Copper fills bands of 24 jacks. SFP cages sit at the end of the last band unless there are
// too many for that, in which case they get bands of their own.
const buildBands = (slots: Slot[]): Band[] => {
  const rj = slots.filter((s) => s.kind === "rj45");
  const sfp = slots.filter((s) => s.kind === "sfp");
  const own = sfp.length > 0 && (rj.length === 0 || Math.ceil(sfp.length / 2) > 6);
  const bands: Band[] = chunk(rj, COLS_PER_BAND * 2).map((r) => ({ rj: r, sfp: [] }));
  if (!own && sfp.length) bands[bands.length - 1]!.sfp = sfp;
  if (own) chunk(sfp, COLS_PER_BAND * 2).forEach((c) => bands.push({ rj: [], sfp: c }));
  return bands;
};

const cols = (n: number) => Math.ceil(n / 2);
// A few SFP cages sit side by side in one row (cage, LED above, number below), as on the unit;
// more than that fall back to the two-row grid used for copper.
const SFP_ROW_MAX = 4;
const sfpInRow = (n: number) => n <= SFP_ROW_MAX;
const sfpWidth = (n: number) => (sfpInRow(n) ? n * SFP_PITCH + 2 * PAD : frameW(cols(n), SFP_PITCH));
const frameW = (c: number, pitch: number) => c * pitch + 2 * PAD;

const bandWidth = (b: Band, first: boolean) =>
  LEFT +
  (b.rj.length ? frameW(cols(b.rj.length), PITCH) : 0) +
  (b.sfp.length ? (b.rj.length ? SFP_GAP : 0) + sfpWidth(b.sfp.length) : 0) +
  (first ? RIGHT : 20);

const rowY = (fy: number, row: number) => fy + PAD + row * (JACK_H + JACK_GAP);

const PortShape = ({
  slot,
  x,
  y,
  w,
  top,
  ledAbove = false,
  selected,
  poeOn,
  onHover,
  onLeave,
  onSelect,
}: {
  slot: Slot;
  x: number;
  y: number;
  w: number;
  top: boolean; // upper jack of its column
  ledAbove?: boolean; // SFP in a single row: LED sits above the cage
  selected: boolean;
  poeOn: boolean;
  onHover: (slot: Slot, el: Element) => void;
  onLeave: () => void;
  onSelect: () => void;
}) => {
  const state = stateOf(slot);
  const color = LED[state];
  const rj = slot.kind === "rj45";
  const h = JACK_H;
  const ledY = ledAbove ? y - 11 : top ? y + 8 : y + h - 8;
  const ledX = rj ? x + w - 9 : x + w / 2;
  const summary = `Port ${slot.label}: ${slot.port.name}, ${STATE_LABEL[state]}`;

  return (
    <g
      role="button"
      tabIndex={0}
      className="switch-port"
      data-port={slot.port.name}
      data-kind={slot.kind}
      data-state={state}
      aria-label={summary}
      aria-pressed={selected}
      style={{ cursor: "pointer", outline: "none" }}
      onMouseEnter={(e) => onHover(slot, e.currentTarget)}
      onMouseLeave={onLeave}
      onFocus={(e) => onHover(slot, e.currentTarget)}
      onBlur={onLeave}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      {rj ? (
        <>
          {/* RJ45 jack: dark cavity with the latch notch and contact strip */}
          <rect x={x} y={y} width={w} height={h} rx={3} fill="#07090c" />
          <rect x={x + w / 2 - 9} y={top ? y + h - 10 : y} width={18} height={10} fill="#12161c" />
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x={x + 11 + i * 3.8} y={top ? y + 18 : y + h - 28} width={1.8} height={9} fill="#b8943f" />
          ))}
        </>
      ) : (
        <>
          {/* SFP cage */}
          <rect x={x} y={y} width={w} height={h} rx={2} fill="#0a0d12" stroke="#6b7685" strokeWidth={1.4} />
          <rect x={x + 6} y={y + 8} width={w - 12} height={h - 16} rx={1.5} fill="#1d232c" />
          <rect x={x + 10} y={top ? y + h - 16 : y + 10} width={w - 20} height={5} fill="#050709" />
        </>
      )}
      {/* live outline in the port's state colour; thicker and yellow when selected */}
      <rect
        x={x + 1}
        y={y + 1}
        width={w - 2}
        height={h - 2}
        rx={3}
        fill="none"
        stroke={selected ? "#ffe600" : color}
        strokeWidth={selected ? 3.5 : 1.5}
        opacity={selected ? 1 : 0.55}
        className="switch-port-ring"
      />
      {/* LEDs, as on the unit: yellow = PoE (lit only while PoE is delivering), green / red / grey = link */}
      {rj && (
        <>
          <circle cx={x + 9} cy={ledY} r={5.5} fill={poeOn ? "#facc15" : "#2a2f36"} stroke="#0b0e14" strokeWidth={1} data-led="poe" data-on={poeOn} />
          {poeOn && <circle cx={x + 9} cy={ledY} r={10} fill="#facc15" opacity={0.28} />}
        </>
      )}
      <circle cx={ledX} cy={ledY} r={5.5} fill={color} stroke="#0b0e14" strokeWidth={1} data-led="link" data-color={color} />
      {state !== "unknown" && <circle cx={ledX} cy={ledY} r={10} fill={color} opacity={0.28} />}
    </g>
  );
};

// ── Photo mode: the unit's own photo with transparent overlays on its ports ─────────────────
// Used when the switch reports no more than the photo has (8 RJ45 + 2 SFP, like the TR-MS2910-P);
// anything larger falls back to the drawn faceplate below. Overlay coordinates are pixels of the
// photo, and the overlay SVG shares its viewBox, so the overlays stay on their ports at any size.
const PH_COL_X = [232, 309, 384, 459, 534, 609]; // the photo has 6 columns x 2 rows of RJ45 housings
const PH_COL_W = 64;
const PH_ROW = { top: { y: 72, h: 53, led: 81 }, bottom: { y: 141, h: 49, led: 182 } };
const PH_SFP = [
  { x: 715, y: 116, w: 87, h: 65 },
  { x: 818, y: 116, w: 85, h: 65 },
];
// Ports fill the first four columns: ▲ (odd) upper row, ▼ (even) lower row, as printed on the unit.
const PH_FRAME_RIGHT = 688; // right edge of the beige frame around the 12 housings
const PH_MAX_RJ = 8;
const PH_MAX_SFP = 2;
// The photo has its own LEDs lit; they are covered so only live state is shown.
const phLedSpots = (usedCols: number) => PH_COL_X.slice(0, usedCols).flatMap((x) =>
  [PH_ROW.top.led, PH_ROW.bottom.led].flatMap((y) => [
    { cx: x + 7, cy: y },
    { cx: x + 59, cy: y },
  ]),
);

const PhotoPortOverlay = ({
  slot,
  index, // position among its kind, 0-based
  selected,
  poeOn,
  onHover,
  onLeave,
  onSelect,
}: {
  slot: Slot;
  index: number;
  selected: boolean;
  poeOn: boolean;
  onHover: (slot: Slot, el: Element) => void;
  onLeave: () => void;
  onSelect: () => void;
}) => {
  const state = stateOf(slot);
  const color = LED[state];
  const rj = slot.kind === "rj45";
  const row = index % 2 === 0 ? PH_ROW.top : PH_ROW.bottom;
  const box = rj ? { x: PH_COL_X[Math.floor(index / 2)]!, y: row.y, w: PH_COL_W, h: row.h } : PH_SFP[index]!;
  const ledY = rj ? row.led : box.y - 9;
  const ledX = rj ? box.x + 59 : box.x + box.w / 2;
  return (
    <g
      role="button"
      tabIndex={0}
      className="switch-port"
      data-port={slot.port.name}
      data-kind={slot.kind}
      data-state={state}
      aria-label={`Port ${slot.label}: ${slot.port.name}, ${STATE_LABEL[state]}`}
      aria-pressed={selected}
      style={{ cursor: "pointer", outline: "none" }}
      onMouseEnter={(e) => onHover(slot, e.currentTarget)}
      onMouseLeave={onLeave}
      onFocus={(e) => onHover(slot, e.currentTarget)}
      onBlur={onLeave}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      {/* transparent hit area exactly over the port */}
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={3} fill="transparent" />
      <rect
        x={box.x + 1}
        y={box.y + 1}
        width={box.w - 2}
        height={box.h - 2}
        rx={3}
        fill="none"
        stroke={selected ? "#ffe600" : color}
        strokeWidth={selected ? 3.5 : 1.5}
        opacity={selected ? 1 : 0.6}
        className="switch-port-ring"
      />
      {rj && (
        <>
          <circle cx={box.x + 7} cy={ledY} r={6} fill={poeOn ? "#facc15" : "#1b1f24"} data-led="poe" data-on={poeOn} />
          {poeOn && <circle cx={box.x + 7} cy={ledY} r={10} fill="#facc15" opacity={0.28} />}
        </>
      )}
      <circle cx={ledX} cy={ledY} r={6} fill={color} data-led="link" data-color={color} />
      {state !== "unknown" && <circle cx={ledX} cy={ledY} r={10} fill={color} opacity={0.28} />}
    </g>
  );
};

const PhotoFrontPanel = ({
  slots,
  poe,
  selected,
  onSelect,
  onHover,
  onLeave,
}: {
  slots: Slot[];
  poe: PoeRow[] | null | undefined;
  selected: string | null;
  onSelect: (name: string | null) => void;
  onHover: (slot: Slot, el: Element) => void;
  onLeave: () => void;
}) => {
  const poeOn = (s: Slot) =>
    Array.isArray(poe) &&
    poe.some(
      (r) =>
        (portKey(r.port) === portKey(s.port.name) || portKey(r.name) === portKey(s.port.name)) &&
        r.enabled === true &&
        /deliver|on|power/i.test(r.status ?? ""),
    );
  const rj = slots.filter((s) => s.kind === "rj45");
  const sfp = slots.filter((s) => s.kind === "sfp");
  const usedCols = Math.ceil(rj.length / 2);
  const rjEnd = usedCols > 0 && usedCols < PH_COL_X.length ? PH_COL_X[usedCols - 1]! + PH_COL_W + 6 : null;
  const overlay = (s: Slot, index: number) => (
    <PhotoPortOverlay
      key={s.port.name}
      slot={s}
      index={index}
      selected={selected === s.port.name}
      poeOn={poeOn(s)}
      onHover={onHover}
      onLeave={onLeave}
      onSelect={() => onSelect(selected === s.port.name ? null : s.port.name)}
    />
  );
  return (
    <div data-front-panel data-mode="photo" className="mx-auto w-full max-w-[1000px]">
      <div className="relative overflow-hidden rounded-md bg-[#10141a]" style={{ aspectRatio: `${PHOTO_W} / ${PHOTO_H}` }}>
        <img src={switchPhoto} alt="Techroutes TR-MS2910-P front panel" draggable={false} className="absolute inset-0 h-full w-full select-none" />
        <svg viewBox={`0 0 ${PHOTO_W} ${PHOTO_H}`} className="absolute inset-0 h-full w-full" role="group" aria-label="Switch ports">
          {/* The photo has 12 RJ45 housings; this switch reports fewer, so the unused ones are covered
              (body colour) and the beige frame is closed after the last real column. */}
          {rjEnd !== null && (
            <g aria-hidden="true">
              <rect x={rjEnd} y={58} width={PH_FRAME_RIGHT - rjEnd + 14} height={148} fill="#252533" />
              <rect x={rjEnd - 9} y={66} width={9} height={128} fill="#d2c7ac" />
              <rect x={rjEnd} y={64} width={3} height={132} fill="#121319" />
              <rect x={rjEnd - 9} y={64} width={12} height={3} fill="#121319" />
              <rect x={rjEnd - 9} y={193} width={12} height={3} fill="#121319" />
            </g>
          )}
          {/* The numbers printed under the jacks are spaced for 12 housings; redraw them under the real columns. */}
          <rect x={222} y={199} width={470} height={34} fill="#252533" aria-hidden="true" />
          {Array.from({ length: usedCols }, (_, c) => (
            <g key={c} aria-hidden="true">
              <text x={PH_COL_X[c]! + 16} y={222} textAnchor="middle" fontSize={19} fontWeight={600} fill="#eef1f6" style={font}>{`▲${rj[c * 2]!.label}`}</text>
              {rj[c * 2 + 1] && (
                <text x={PH_COL_X[c]! + 49} y={222} textAnchor="middle" fontSize={19} fontWeight={600} fill="#eef1f6" style={font}>{`▼${rj[c * 2 + 1]!.label}`}</text>
              )}
            </g>
          ))}
          {phLedSpots(usedCols).map((l, i) => (
            <circle key={i} cx={l.cx} cy={l.cy} r={9} fill="#0f1215" />
          ))}
          {rj.map((s, i) => overlay(s, i))}
          {sfp.map((s, i) => overlay(s, i))}
        </svg>
      </div>
    </div>
  );
};

const font = { fontFamily: "ui-sans-serif, system-ui, sans-serif" } as const;

// A crop of the photo asset, drawn at (x, y) with the given width.
const PhotoCrop = ({ crop, x, y, w }: { crop: { x: number; y: number; w: number; h: number }; x: number; y: number; w: number }) => (
  <svg x={x} y={y} width={w} height={(w * crop.h) / crop.w} viewBox={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`} aria-hidden="true">
    <image href={switchPhoto} width={PHOTO_W} height={PHOTO_H} />
  </svg>
);

const FrontPanel = ({
  slots,
  poe,
  selected,
  onSelect,
  onHover,
  onLeave,
}: {
  slots: Slot[];
  poe: PoeRow[] | null | undefined;
  selected: string | null;
  onSelect: (name: string | null) => void;
  onHover: (slot: Slot, el: Element) => void;
  onLeave: () => void;
}) => {
  const rjTotal = slots.filter((s) => s.kind === "rj45").length;
  if (rjTotal <= PH_MAX_RJ && slots.length - rjTotal <= PH_MAX_SFP) {
    return <PhotoFrontPanel slots={slots} poe={poe} selected={selected} onSelect={onSelect} onHover={onHover} onLeave={onLeave} />;
  }
  const bands = buildBands(slots);
  const W = Math.max(...bands.map((b, i) => bandWidth(b, i === 0)));
  const offsets = bands.map((_, i) => bands.slice(0, i).reduce((sum, _b, j) => sum + bandH(j) + BAND_GAP, 0));
  const H = offsets[offsets.length - 1]! + bandH(bands.length - 1);
  const rjCount = slots.filter((s) => s.kind === "rj45").length;
  const sfpCount = slots.length - rjCount;
  // "8 PoE Gigabit + 2 SFP", worked out from what the switch reports (PoE only if it lists PoE rows for the jacks).
  const rjSlots = slots.filter((s) => s.kind === "rj45");
  const poeCapable =
    Array.isArray(poe) &&
    rjSlots.some((s) => poe.some((r) => portKey(r.port) === portKey(s.port.name) || portKey(r.name) === portKey(s.port.name)));
  const gigabit = rjSlots.length > 0 && rjSlots.every((s) => /gigabit/i.test(s.port.name));
  const summaryText = [
    rjCount ? `${rjCount} ${poeCapable ? "PoE " : ""}${gigabit ? "Gigabit" : "RJ45"}` : "",
    sfpCount ? `${sfpCount} SFP` : "",
  ].filter(Boolean).join(" + ");
  const poeOn = (s: Slot) =>
    Array.isArray(poe) &&
    poe.some(
      (r) =>
        (portKey(r.port) === portKey(s.port.name) || portKey(r.name) === portKey(s.port.name)) &&
        r.enabled === true &&
        /deliver|on|power/i.test(r.status ?? ""),
    );

  const group = (list: Slot[], x0: number, pitch: number, w: number, fy: number) => (
    <>
      <rect x={x0} y={fy} width={frameW(cols(list.length), pitch)} height={FRAME_H} rx={3} fill={BEIGE} stroke="#8a8372" strokeWidth={1.2} />
      {/* one cell per column of two jacks */}
      {Array.from({ length: cols(list.length) }, (_, c) => (
        <rect key={c} x={x0 + 3 + c * pitch} y={fy + 3} width={pitch - 0 + (c === cols(list.length) - 1 ? 2 : 0)} height={FRAME_H - 6} fill="none" stroke="#9c957f" strokeWidth={1} />
      ))}
      {list.map((s, i) => (
        <PortShape
          key={s.port.name}
          slot={s}
          x={x0 + PAD + Math.floor(i / 2) * pitch + (pitch - w) / 2}
          y={rowY(fy, i % 2)}
          w={w}
          top={i % 2 === 0}
          selected={selected === s.port.name}
          poeOn={poeOn(s)}
          onHover={onHover}
          onLeave={onLeave}
          onSelect={() => onSelect(selected === s.port.name ? null : s.port.name)}
        />
      ))}
      {Array.from({ length: cols(list.length) }, (_, c) => {
        const top = list[c * 2]!;
        const bottom = list[c * 2 + 1];
        const cx = x0 + PAD + c * pitch + pitch / 2;
        const label = { y: fy + FRAME_H + 21, fontSize: 15, fontWeight: 700, fill: "#f1f4f8", style: font } as const;
        return (
          <g key={top.port.name}>
            <text x={bottom ? cx - 14 : cx} textAnchor="middle" {...label}>{`▲${top.label}`}</text>
            {bottom && <text x={cx + 15} textAnchor="middle" {...label}>{`▼${bottom.label}`}</text>}
          </g>
        );
      })}
    </>
  );

  // SFP cages side by side: cage, state LED above it, number below.
  const sfpRowGroup = (list: Slot[], x0: number, fy: number) => (
    <>
      {list.map((s, i) => {
        const cx = x0 + PAD + i * SFP_PITCH + SFP_PITCH / 2;
        const y = fy + (FRAME_H - JACK_H) / 2 + 6;
        return (
          <g key={s.port.name}>
            <PortShape
              slot={s}
              x={cx - SFP_W / 2}
              y={y}
              w={SFP_W}
              top
              ledAbove
              selected={selected === s.port.name}
              poeOn={false}
              onHover={onHover}
              onLeave={onLeave}
              onSelect={() => onSelect(selected === s.port.name ? null : s.port.name)}
            />
            <text x={cx} y={fy + FRAME_H + 21} textAnchor="middle" fontSize={15} fontWeight={700} fill="#f1f4f8" style={font}>{s.label}</text>
          </g>
        );
      })}
    </>
  );

  return (
    <div data-front-panel className="w-full overflow-x-auto">
      {/* Centred and compact like the unit; a very wide switch keeps a readable size and scrolls instead of shrinking. */}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mx-auto block w-full"
        style={{ minWidth: Math.round(W * 0.62), maxWidth: Math.round(W * 0.92) }}
        role="group"
        aria-label="Switch front panel"
      >
        {bands.map((b, bi) => {
          const fy = bandY(bi);
          const bh = bandH(bi);
          const rjW = b.rj.length ? frameW(cols(b.rj.length), PITCH) : 0;
          const sfpX = LEFT + (b.rj.length ? rjW + SFP_GAP : 0);
          const endX = sfpX + (b.sfp.length ? sfpWidth(b.sfp.length) : 0);
          // The tiger sits above the SFP / Console area; the legend strip fills the space before it.
          const tigerW = 128;
          const tigerX = Math.max(LEFT + 300 + 14, b.sfp.length ? sfpX : endX - 100);
          const stripW = tigerX - 12 - LEFT;
          return (
            <g key={bi} transform={`translate(0 ${offsets[bi]})`} data-band={bi}>
              <rect x={0} y={0} width={W} height={bh} rx={7} fill={BODY} stroke="#0e121a" strokeWidth={1.5} />
              <rect x={1} y={1} width={W - 2} height={3} rx={2} fill="#3a4152" opacity={0.7} />
              {[12, W - 12].flatMap((cx) => [16, bh - 16].map((cy) => <circle key={`${cx}${cy}`} cx={cx} cy={cy} r={4.5} fill="#0b0e14" stroke="#1d2230" strokeWidth={1} />))}

              {bi === 0 && (
                <>
                  <PhotoCrop crop={LOGO_CROP} x={32} y={22} w={150} />
                  <text x={34} y={bh - 24} fontSize={13} fill="#c4ccd8" style={font}>{summaryText}</text>
                  {/* legend strip printed above the ports */}
                  <rect x={LEFT} y={14} width={stripW} height={26} rx={3} fill="#1b1f2b" stroke="#6b7488" strokeWidth={1.2} />
                  <rect x={LEFT + 12} y={21} width={12} height={12} fill="#facc15" />
                  <text x={LEFT + 30} y={32} fontSize={14} fill="#eef2f7" style={font}>Yellow: PoE/Speed</text>
                  <rect x={LEFT + 172} y={21} width={12} height={12} fill="#22c55e" />
                  <text x={LEFT + 190} y={32} fontSize={14} fill="#eef2f7" style={font}>Green: Link/Act</text>
                  <PhotoCrop crop={TIGER_CROP} x={tigerX} y={6} w={tigerW} />
                </>
              )}

              {b.rj.length > 0 && group(b.rj, LEFT, PITCH, JACK_W, fy)}
              {b.sfp.length > 0 && (sfpInRow(b.sfp.length) ? sfpRowGroup(b.sfp, sfpX, fy) : group(b.sfp, sfpX, SFP_PITCH, SFP_W, fy))}

              {bi === 0 && (
                <g data-system>
                  {/* Console, RST and system LEDs: not network ports and never counted as ports */}
                  <rect x={endX + 20} y={fy + 12} width={78} height={58} rx={3} fill={BEIGE} stroke="#8a8372" strokeWidth={1.2} />
                  <rect x={endX + 28} y={fy + 19} width={62} height={44} rx={2} fill="#07090c" />
                  <rect x={endX + 40} y={fy + 50} width={38} height={9} fill="#1a3b2f" />
                  <text x={endX + 59} y={fy + 92} textAnchor="middle" fontSize={13} fontWeight={700} fill="#f1f4f8" style={font}>Console</text>
                  {/* PWR / SYS: lit because the switch is answering (this panel is built from its live reply) */}
                  <text x={endX + 140} y={fy + 14} textAnchor="middle" fontSize={11} fontWeight={700} fill="#f1f4f8" style={font}>PWR</text>
                  <circle cx={endX + 128} cy={fy + 32} r={5.5} fill="#22c55e"><title>Switch is responding</title></circle>
                  <circle cx={endX + 128} cy={fy + 32} r={10} fill="#22c55e" opacity={0.25} />
                  <circle cx={endX + 128} cy={fy + 54} r={5.5} fill="#22c55e"><title>Switch is responding</title></circle>
                  <circle cx={endX + 128} cy={fy + 54} r={10} fill="#22c55e" opacity={0.25} />
                  <text x={endX + 146} y={fy + 47} fontSize={11} fontWeight={700} fill="#f1f4f8" style={font}>SYS</text>
                  <circle cx={endX + 128} cy={fy + 84} r={6.5} fill="#0b0e14" stroke="#6b7488" strokeWidth={1.2} />
                  <path d="M143 84a6 6 0 1 1 2 4.5" transform={`translate(${endX} ${fy})`} fill="none" stroke="#e5eaf1" strokeWidth={1.4} />
                  <text x={endX + 128} y={fy + 104} textAnchor="middle" fontSize={11} fontWeight={700} fill="#f1f4f8" style={font}>RST</text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const LEGEND: [string, string][] = [
  [LED.up, "Up"],
  [LED.down, "Down"],
  [LED.unknown, "Unknown / not reported"],
];

// The panel re-reads the switch on its own so LEDs follow link changes. Every pass runs the same
// read-only "show" commands as the Refresh button, so it is slow and pauses while the tab is hidden
// or a read is still running.
const AUTO_REFRESH_MS = 30_000;

const SwitchFrontPanel = ({
  deviceId,
  refreshSignal = 0,
  onBusyChange,
}: {
  deviceId?: string;
  refreshSignal?: number; // bump to re-read the switch (the page's Refresh button)
  onBusyChange?: (busy: boolean) => void; // lets the page show a spinner while a read runs
}) => {
  const portsHook = useMonitor(deviceId, "ports");
  const configHook = useMonitor(deviceId, "portconfig");
  const poeHook = useMonitor(deviceId, "poe");
  const [selected, setSelected] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  const config: PortConfigSource =
    configHook.state.status === "ok" ? configHook.state.data : configHook.state.status === "loading" ? "loading" : null;
  // undefined = still loading, null = this model / read does not provide PoE, otherwise the rows
  const poe: PoeRow[] | null | undefined =
    poeHook.state.status === "ok" ? poeHook.state.data.ports : poeHook.state.status === "loading" ? undefined : null;

  const busy = portsHook.refreshing || configHook.refreshing || poeHook.refreshing;
  const reload = () => {
    portsHook.reload();
    configHook.reload();
    poeHook.reload();
  };

  const latest = useRef({ busy, reload });
  useEffect(() => {
    latest.current = { busy, reload };
  });
  useEffect(() => {
    if (!deviceId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !latest.current.busy) latest.current.reload();
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [deviceId]);

  useEffect(() => {
    if (refreshSignal > 0) latest.current.reload();
  }, [refreshSignal]);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const showTip = (slot: Slot, el: Element) => {
    const r = el.getBoundingClientRect();
    setTip({ slot, x: r.left + r.width / 2, y: r.top });
  };

  return (
    <Panel title="Switch Front Panel" hideRefresh hook={{ state: portsHook.state, refreshing: busy, reload }}>
      {(d) => {
        const slots = buildSlots(d.ports);
        if (slots.length === 0) {
          return <p className="text-xs text-gray-500 dark:text-gray-400">The switch reported no physical ports.</p>;
        }
        const current = slots.find((s) => s.port.name === selected) ?? null;
        const tipSlot = tip?.slot ?? null;
        const rowsFor = (s: Slot): [string, string][] => {
          const p = s.port;
          const state = stateOf(s);
          return [
            ["Port number", s.label],
            ["Port name", p.name],
            ["Status", STATE_LABEL[state]],
            ["Speed", speedText(p)],
            ["Duplex", text(p.duplex)],
            ["VLAN", vlanText(config, p)],
            ["PoE", s.kind === "rj45" ? poeText(poe, p) : "N/A"],
          ];
        };

        return (
          <div className="space-y-3">
            <div>
              <FrontPanel
                slots={slots}
                poe={poe}
                selected={selected}
                onSelect={setSelected}
                onHover={showTip}
                onLeave={() => setTip(null)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-gray-600 dark:text-gray-300">
              {LEGEND.map(([c, label]) => (
                <span key={label} className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full" style={{ background: c }} />
                  {label}
                </span>
              ))}
              <span className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-full" style={{ background: "#facc15" }} />
                PoE active
              </span>
            </div>

            {tipSlot && tip && (
              <div
                role="tooltip"
                data-port-tooltip
                className="pointer-events-none fixed z-50 min-w-[190px] -translate-x-1/2 -translate-y-full rounded-lg border border-slate-600 bg-slate-900/95 px-3 py-2 text-xs text-slate-100 shadow-xl"
                style={{ left: Math.min(Math.max(tip.x, 110), window.innerWidth - 110), top: tip.y - 10 }}
              >
                {rowsFor(tipSlot).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-0.5">
                    <span className="text-slate-400">{k}</span>
                    <span className="text-right font-semibold">{v}</span>
                  </div>
                ))}
              </div>
            )}

            {current ? (
              <div className="space-y-3" data-port-details>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                  {current.port.name}
                </h4>
                <KeyValueGrid
                  items={[
                    ...rowsFor(current),
                    ["Media type", text(current.port.mediaType)],
                    ["Reason code", text(current.port.reason)],
                    ["Flow control", text(current.port.flowControl)],
                    ["Autoneg", text(current.port.autoneg)],
                    ...(config === null ? ([["VLAN data", UNAVAILABLE]] as [string, string][]) : []),
                  ]}
                />
              </div>
            ) : (
              <p className="text-center text-xs text-gray-400 dark:text-gray-500">
                Hover a port for a summary, click it for details.
              </p>
            )}
          </div>
        );
      }}
    </Panel>
  );
};

export default SwitchFrontPanel;
