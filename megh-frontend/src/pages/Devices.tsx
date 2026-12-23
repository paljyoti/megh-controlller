import React, { useEffect, useState } from "react";
import { Laptop, MapPin, Search } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, getUser, canOnboard } from "../services/api";
import AssignModal from "../component/AssignModal";
import ExportButton from "../component/ExportButton";
import Pagination from "../component/Pagination";
import LocationModal from "../component/location/LocationModal";
import { fetchAllPages, useDebouncedValue, usePaginatedQuery } from "../hooks/usePaginatedQuery";
import type { PagedResponse } from "../hooks/usePaginatedQuery";
import type { ExportColumn } from "../utils/export";

interface Device {
  id: string;
  name: string | null;
  serialNumber: string;
  model: string | null;
  macAddress: string | null;
  ipAddress: string | null;
  status: string;
  hardwareVersion: string | null;
  softwareVersion: string | null;
  createdAt: string;
  orgs?: { id: string; name: string } | null;
  assignedTo?: { id: string; name: string; email: string } | null;
  latitude?: number | null;
  address?: string | null;
  pincode?: string | null;
}

type DevicePage = PagedResponse<Device> & { organization?: Device["orgs"] };

const statusStyles: Record<string, string> = {
  online: "bg-green-100 text-green-700",
  offline: "bg-red-100 text-red-700",
  unknown: "bg-gray-100 text-gray-700",
};

const DevicesPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = getUser();
  const [activeTab, setActiveTab] = useState<"devices" | "onboard">("devices");
  const [onboardDevices, setOnboardDevices] = useState<Device[]>([]);
  const [search, setSearch] = useState("");
  const statusParam = searchParams.get("status")?.toLowerCase();
  const statusFilter = statusParam === "online" || statusParam === "offline" ? statusParam : "";
  const organizationId = searchParams.get("organizationId")?.trim() ?? "";
  const [organization, setOrganization] = useState<Device["orgs"]>(null);
  const [assignModal, setAssignModal] = useState<Device | null>(null);
  const [locationModal, setLocationModal] = useState<Device | null>(null);
  const [totalAll, setTotalAll] = useState<number | null>(null);

  // "My Devices" is paginated, searched and filtered on the server (GET /device-location/list);
  // only the current page is held in memory. Search is debounced so each keystroke is not a request.
  const debouncedSearch = useDebouncedValue(search.trim());
  const filters = {
    search: debouncedSearch,
    status: statusFilter,
    organizationId,
  };
  // The tab label shows the unfiltered total, remembered from the last unfiltered response.
  const fetchPage = (params: Record<string, string | number>) =>
    api.listMyDevices(params).then((res) => {
      const paged = res.data.data as DevicePage;
      if (!params.search && !params.status && !params.organizationId) setTotalAll(paged.pagination.totalRecords);
      if (paged.organization) setOrganization(paged.organization);
      return paged;
    });
  const q = usePaginatedQuery<Device>({ fetcher: fetchPage, filters });
  const paginatedDevices = q.rows;

  const fetchOnboard = async () => {
    try {
      const res = await api.getOnboardDevices();
      setOnboardDevices(res.data.data.devices);
    } catch {
      console.error("Failed to fetch onboard devices");
    }
  };

  useEffect(() => {
    if (canOnboard()) fetchOnboard();
  }, []);

  // Export covers every record matching the current search/status filter (fetched from the
  // server page by page), not just the page on screen — otherwise it would silently miss rows.
  const fetchAllForExport = () => fetchAllPages<Device>(fetchPage, filters);
  const exportColumns: ExportColumn<Device>[] = [
    { header: "Hostname", accessor: (d) => d.name || d.serialNumber },
    { header: "Serial Number", accessor: (d) => d.serialNumber },
    { header: "IP", accessor: (d) => d.ipAddress || "-" },
    { header: "Model", accessor: (d) => d.model || "-" },
    { header: "MAC Address", accessor: (d) => d.macAddress || "-" },
    { header: "Firmware version", accessor: (d) => d.softwareVersion || "-" },
    { header: "Status", accessor: (d) => d.status },
  ];

  const handleAssigned = () => {
    q.refetch();
    fetchOnboard();
  };

  return (
    <div className="p-3 sm:p-4 md:p-6 min-h-screen space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2 text-gray-800 dark:text-gray-100">
            <Laptop size={24} /> Devices
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm">
            Manage and monitor all network devices
          </p>
        </div>

        {activeTab === "devices" && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full sm:w-auto">
            <div className="relative w-full sm:w-auto">
              <Search
                size={16}
                className="absolute left-3 top-2.5 text-gray-400"
              />
              <input
                type="text"
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 pr-3 py-2 w-full sm:w-48 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {organizationId && (
                <button
                  type="button"
                  onClick={() => setSearchParams((params) => {
                    const next = new URLSearchParams(params);
                    next.delete("organizationId");
                    return next;
                  })}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-slate-600"
                  title="Clear organization filter"
                >
                  {organization?.id === organizationId ? organization.name : "Selected organization"} ×
                </button>
              )}
              <select
                aria-label="Device status"
                value={statusFilter}
                onChange={(e) => {
                  const status = e.target.value;
                  setSearchParams((params) => {
                    const next = new URLSearchParams(params);
                    if (status) next.set("status", status);
                    else next.delete("status");
                    return next;
                  });
                }}
                className="border rounded-lg px-3 py-2 text-sm"
              >
                <option value="">All</option>
                <option value="online">Online</option>
                <option value="offline">Offline</option>
              </select>
              <ExportButton
                filename="device-inventory"
                title="Device Inventory Report"
                columns={exportColumns}
                fetchRows={fetchAllForExport}
              />
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b">
        <button
          onClick={() => setActiveTab("devices")}
          className={`px-4 py-2 text-sm font-medium ${
            activeTab === "devices"
              ? "border-b-2 border-blue-500 text-blue-600"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          My Devices ({totalAll ?? q.pagination.totalRecords})
        </button>
        {canOnboard() && (
          <button
            onClick={() => setActiveTab("onboard")}
            className={`px-4 py-2 text-sm font-medium ${
              activeTab === "onboard"
                ? "border-b-2 border-blue-500 text-blue-600"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            Onboard ({onboardDevices.length})
          </button>
        )}
      </div>

      {activeTab === "devices" ? (
        <>
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-6 py-3 text-left">Hostname</th>
                  <th className="px-6 py-3 text-left">MAC Address</th>
                  <th className="px-6 py-3 text-left">IP</th>
                  <th className="px-6 py-3 text-left">Serial Number</th>
                  <th className="px-6 py-3 text-left">Model</th>
                  <th className="px-6 py-3 text-left">Firmware version</th>
                  <th className="px-6 py-3 text-left">Status</th>
                  {user?.role !== "USER" && <th className="px-6 py-3 text-left">Location</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.loading && paginatedDevices.length === 0 ? (
                  <tr>
                    <td colSpan={user?.role !== "USER" ? 8 : 7} className="px-6 py-8 text-center text-gray-400">
                      Loading...
                    </td>
                  </tr>
                ) : q.error ? (
                  <tr>
                    <td colSpan={user?.role !== "USER" ? 8 : 7} className="px-6 py-8 text-center text-red-500">
                      {q.error}
                    </td>
                  </tr>
                ) : paginatedDevices.length === 0 ? (
                  <tr>
                    <td colSpan={user?.role !== "USER" ? 8 : 7} className="px-6 py-8 text-center text-gray-400">
                      No devices found
                    </td>
                  </tr>
                ) : (
                  paginatedDevices.map((device) => (
                    <tr
                      key={device.id}
                      className="hover:bg-gray-50 dark:hover:bg-slate-700 cursor-pointer"
                      onClick={() => navigate(`/devices/${device.id}`)}
                    >
                      <td className="px-6 py-4 font-medium">
                        {device.name || device.serialNumber}
                      </td>
                      <td className="px-6 py-4">{device.macAddress || "-"}</td>    
                      <td className="px-6 py-4">{device.ipAddress || "-"}</td>
                      <td className="px-6 py-4">{device.serialNumber}</td>
                      <td className="px-6 py-4">{device.model || "-"}</td>
                      <td className="px-6 py-4">{device.softwareVersion || "-"}</td>
                      <td className="px-6 py-4">
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-medium capitalize ${
                            statusStyles[device.status] || statusStyles.unknown
                          }`}
                        >
                          {device.status}
                        </span>
                      </td>
                      {user?.role !== "USER" && (
                        <td className="px-6 py-4">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setLocationModal(device);
                            }}
                            title={device.latitude != null ? "Edit location" : "Set location"}
                            className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md border ${
                              device.latitude != null
                                ? "border-green-300 text-green-700 hover:bg-green-50"
                                : "border-gray-300 text-gray-500 hover:bg-gray-50"
                            }`}
                          >
                            <MapPin size={12} />
                            {device.latitude != null ? "Edit" : "Set"}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={q.pagination.page}
            limit={q.limit}
            totalRecords={q.pagination.totalRecords}
            totalPages={q.pagination.totalPages}
            onPageChange={q.setPage}
            onLimitChange={q.setLimit}
            disabled={q.loading}
          />
        </>
      ) : (
        /* Onboard Tab */
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
              <tr>
                <th className="px-6 py-3 text-left">Serial Number</th>
                <th className="px-6 py-3 text-left">Model</th>
                <th className="px-6 py-3 text-left">MAC Address</th>
                <th className="px-6 py-3 text-left">IP Address</th>
                <th className="px-6 py-3 text-left">Status</th>
                <th className="px-6 py-3 text-left">First Seen</th>
                <th className="px-6 py-3 text-left">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {onboardDevices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-gray-400">
                    No unassigned devices
                  </td>
                </tr>
              ) : (
                onboardDevices.map((device) => (
                  <tr key={device.id} className="hover:bg-gray-50 dark:hover:bg-slate-700">
                    <td className="px-6 py-4 font-medium">
                      {device.serialNumber}
                    </td>
                    <td className="px-6 py-4">{device.model || "-"}</td>
                    <td className="px-6 py-4">{device.macAddress || "-"}</td>
                    <td className="px-6 py-4">{device.ipAddress || "-"}</td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-medium capitalize ${
                          statusStyles[device.status] || statusStyles.unknown
                        }`}
                      >
                        {device.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-500">
                      {new Date(device.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => setAssignModal(device)}
                        className="px-3 py-1.5 bg-blue-600 text-white text-xs rounded-lg hover:bg-blue-700"
                      >
                        Assign
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {locationModal && (
        <LocationModal
          device={locationModal}
          onClose={() => setLocationModal(null)}
          onSaved={q.refetch}
        />
      )}

      {assignModal && (
        <AssignModal
          isOpen={!!assignModal}
          onClose={() => setAssignModal(null)}
          device={assignModal}
          onAssigned={handleAssigned}
        />
      )}
    </div>
  );
};

export default DevicesPage;
