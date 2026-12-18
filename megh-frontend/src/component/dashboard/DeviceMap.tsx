import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import L from "leaflet";
import { Search } from "lucide-react";
import { api } from "../../services/api";
import { DASH_COLORS } from "./dashboardTheme";
import "leaflet/dist/leaflet.css";
import "react-leaflet-cluster/dist/assets/MarkerCluster.css";
import "react-leaflet-cluster/dist/assets/MarkerCluster.Default.css";

// Dashboard "Device Location" widget. Devices without a stored location are not drawn; their
// count is shown instead. PIN-code locations are approximate and labelled as such.

interface MapDevice {
  id: string;
  name: string | null;
  serialNumber: string;
  ipAddress: string | null;
  status: string;
  latitude: number;
  longitude: number;
  address: string | null;
  pincode: string | null;
  locationSource: string | null;
  locationAccuracy: string | null;
  orgs?: { id: string; name: string } | null;
  lastSeen: string | null;
}

const statusColor = (status: string) =>
  status === "online" ? DASH_COLORS.online : status === "offline" ? DASH_COLORS.offline : DASH_COLORS.unknown;

// Static markup only (no user text), so divIcon HTML is safe. Avoids Leaflet's default PNG
// icons, which do not resolve under Vite bundling.
const iconCache = new Map<string, L.DivIcon>();
const markerIcon = (status: string) => {
  const color = statusColor(status);
  let icon = iconCache.get(color);
  if (!icon) {
    icon = L.divIcon({
      className: "",
      html: `<span style="display:block;width:18px;height:18px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.35),0 1px 4px rgba(0,0,0,.4)"></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      popupAnchor: [0, -10],
    });
    iconCache.set(color, icon);
  }
  return icon;
};

// Fit the view to the visible markers whenever the visible set changes; keep the map correct
// when the dashboard grid item is resized.
const FitAndResize = ({ points }: { points: [number, number][] }) => {
  const map = useMap();
  const key = points.map((p) => p.join(",")).sort().join("|");
  useEffect(() => {
    if (points.length === 0) return;
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 14 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
};

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex gap-2">
    <span className="text-gray-500 w-24 shrink-0">{label}</span>
    <span className="text-gray-900 break-words min-w-0">{children}</span>
  </div>
);

const DeviceMap = () => {
  const [devices, setDevices] = useState<MapDevice[]>([]);
  const [withoutLocation, setWithoutLocation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const load = () => {
      if (document.hidden) return;
      api
        .getMapDevices()
        .then((res) => {
          if (!mounted.current) return;
          setDevices(res.data.data.devices);
          setWithoutLocation(res.data.data.withoutLocation ?? 0);
          setError("");
        })
        .catch(() => mounted.current && setError("Failed to load device locations"))
        .finally(() => mounted.current && setLoading(false));
    };
    load();
    const timer = setInterval(load, 15000);
    document.addEventListener("visibilitychange", load);
    return () => {
      mounted.current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      const matchesSearch =
        !q ||
        (d.name ?? "").toLowerCase().includes(q) ||
        d.serialNumber.toLowerCase().includes(q) ||
        (d.ipAddress ?? "").includes(q);
      const matchesStatus = status === "All" || d.status.toLowerCase() === status.toLowerCase();
      return matchesSearch && matchesStatus;
    });
  }, [devices, search, status]);

  const points = useMemo(() => visible.map((d) => [d.latitude, d.longitude] as [number, number]), [visible]);
  const online = visible.filter((d) => d.status === "online").length;

  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Device Location</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {visible.length} on map ({online} online, {visible.length - online} offline)
            {withoutLocation > 0 && ` · ${withoutLocation} without location`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
            <input
              type="text"
              placeholder="Search device..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 w-40 border border-gray-300 dark:border-slate-600 rounded-lg text-sm bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="border border-gray-300 dark:border-slate-600 rounded-lg px-2 py-1.5 text-sm bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
          >
            <option>All</option>
            <option>Online</option>
            <option>Offline</option>
          </select>
        </div>
      </div>

      <div className="relative flex-1 min-h-[200px] rounded-lg overflow-hidden">
        <MapContainer center={[22.5, 79]} zoom={4} scrollWheelZoom className="h-full w-full z-0">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <FitAndResize points={points} />
          <MarkerClusterGroup chunkedLoading>
            {visible.map((d) => (
              <Marker key={d.id} position={[d.latitude, d.longitude]} icon={markerIcon(d.status)}>
                <Popup minWidth={240}>
                  <div className="text-xs space-y-1">
                    <div className="font-semibold text-sm text-gray-900">{d.name || d.serialNumber}</div>
                    <Row label="Serial No.">{d.serialNumber}</Row>
                    <Row label="IP Address">{d.ipAddress || "-"}</Row>
                    <Row label="Organization">{d.orgs?.name || "-"}</Row>
                    <Row label="Address">{d.address || "-"}</Row>
                    <Row label="PIN Code">
                      {d.pincode || "-"}
                      {d.locationAccuracy === "approximate" && " (approximate area)"}
                    </Row>
                    <Row label="Status">
                      <span style={{ color: statusColor(d.status), fontWeight: 600 }} className="capitalize">
                        {d.status}
                      </span>
                    </Row>
                    <Row label="Last Seen">{d.lastSeen ? new Date(d.lastSeen).toLocaleString() : "Never"}</Row>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MarkerClusterGroup>
        </MapContainer>

        {(loading || error || (!loading && devices.length === 0)) && (
          <div className="absolute inset-0 z-[500] flex items-center justify-center bg-white/70 dark:bg-slate-800/70 text-sm text-gray-600 dark:text-gray-300 pointer-events-none text-center px-6">
            {loading
              ? "Loading map..."
              : error || "No devices have a location yet. Set one from Devices → Edit location."}
          </div>
        )}
        {!loading && !error && devices.length > 0 && visible.length === 0 && (
          <div className="absolute inset-x-0 top-3 z-[500] flex justify-center pointer-events-none">
            <span className="bg-white/90 dark:bg-slate-800/90 text-xs text-gray-600 dark:text-gray-300 px-3 py-1 rounded-full shadow">
              No devices match the filter
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default DeviceMap;
