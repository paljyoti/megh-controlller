import { useState } from "react";
import { ArrowLeft, Server, Activity, AlertCircle } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { api, canSendCommands } from "../services/api";
import Pagination from "../component/Pagination";
import { usePaginatedQuery } from "../hooks/usePaginatedQuery";
import type { PagedResponse } from "../hooks/usePaginatedQuery";

interface Device {
  id: string;
  name: string | null;
  serialNumber: string;
  model: string | null;
  ipAddress: string | null;
  status: string;
  assignedTo?: { id: string; name: string; email: string } | null;
}

interface OrgUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface OrgData {
  id: string;
  name: string;
  createdAt: string;
  _count: { devices: number; users: number };
}

interface DeviceSummary {
  total: number;
  online: number;
  offline: number;
}

const statusStyles: Record<string, string> = {
  online: "bg-green-100 text-green-700",
  offline: "bg-red-100 text-red-700",
  unknown: "bg-gray-100 text-gray-700",
};

const OrganizationDetails = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const [org, setOrg] = useState<OrgData | null>(null);
  const [summary, setSummary] = useState<DeviceSummary>({ total: 0, online: 0, offline: 0 });

  // Devices and Users are paginated on the server (GET /orgs/:id/devices-paginated and
  // /users-paginated). The devices response also carries the org header and whole-org totals,
  // so only the current page of each table is held in memory. `org` in filters only re-keys the
  // queries when navigating between organisations (the backend ignores it).
  const devicesQ = usePaginatedQuery<Device>({
    fetcher: (params) =>
      api.getOrgDevicesPaginated(id as string, params).then((res) => {
        setOrg(res.data.data.org);
        setSummary(res.data.data.summary);
        return res.data.data as PagedResponse<Device>;
      }),
    filters: { org: id },
  });
  const usersQ = usePaginatedQuery<OrgUser>({
    fetcher: (params) =>
      api.getOrgUsersPaginated(id as string, params).then((res) => res.data.data as PagedResponse<OrgUser>),
    filters: { org: id },
  });
  const loading = devicesQ.loading && !org;

  const handleUnassign = async (deviceId: string) => {
    if (!confirm("Are you sure you want to unassign this device?")) return;
    try {
      await api.unassignDevice(deviceId);
      devicesQ.refetch();
    } catch {
      alert("Failed to unassign device");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-gray-500">Loading...</p>
      </div>
    );
  }

  if (!org) {
    return (
      <div className="p-6">
        <button
          onClick={() => navigate("/organizations")}
          className="flex items-center gap-2 text-sm text-gray-600 mb-4"
        >
          <ArrowLeft size={16} />
          Back to Organizations
        </button>
        <p className="text-gray-500">Organization not found</p>
      </div>
    );
  }

  const onlineCount = summary.online;
  const offlineCount = summary.offline;

  return (
    <div className="p-6 space-y-6">
      {/* Back */}
      <button
        onClick={() => navigate("/organizations")}
        className="flex items-center gap-2 text-sm text-gray-600"
      >
        <ArrowLeft size={16} />
        Back to Organizations
      </button>

      {/* Title */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold">{org.name}</h1>
          <p className="text-gray-500 text-sm">
            {org._count.users} users | {org._count.devices} devices
          </p>
        </div>
        <div className="text-sm text-gray-500">
          Created
          <div className="font-medium">
            {new Date(org.createdAt).toLocaleDateString()}
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 flex justify-between">
          <div>
            <p className="text-gray-500 text-sm">Total Devices</p>
            <h2 className="text-xl font-semibold">{summary.total}</h2>
          </div>
          <Server className="text-gray-400" />
        </div>

        <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 flex justify-between">
          <div>
            <p className="text-gray-500 text-sm">Online Devices</p>
            <h2 className="text-green-600 text-xl font-semibold">
              {onlineCount}
            </h2>
          </div>
          <Activity className="text-gray-400" />
        </div>

        <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 flex justify-between">
          <div>
            <p className="text-gray-500 text-sm">Offline</p>
            <h2 className="text-red-500 text-xl font-semibold">
              {offlineCount}
            </h2>
          </div>
          <AlertCircle className="text-gray-400" />
        </div>
      </div>

      {/* Devices */}
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-6">
        <h2 className="font-semibold">Devices</h2>
        <p className="text-sm text-gray-500 mb-4">
          All network devices in this organization
        </p>

        {devicesQ.error ? (
          <p className="text-red-500 text-center py-8">{devicesQ.error}</p>
        ) : devicesQ.loading && devicesQ.rows.length === 0 ? (
          <p className="text-gray-400 text-center py-8">Loading...</p>
        ) : devicesQ.rows.length === 0 ? (
          <p className="text-gray-400 text-center py-8">
            No devices assigned to this organization
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3 text-left">Device</th>
                  <th className="px-4 py-3 text-left">Serial Number</th>
                  <th className="px-4 py-3 text-left">Model</th>
                  <th className="px-4 py-3 text-left">IP</th>
                  <th className="px-4 py-3 text-left">Assigned To</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  {canSendCommands() && (
                    <th className="px-4 py-3 text-left">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y">
                {devicesQ.rows.map((device) => (
                  <tr key={device.id} className="hover:bg-gray-50 dark:hover:bg-slate-700">
                    <td
                      className="px-4 py-3 font-medium cursor-pointer text-blue-600 hover:underline"
                      onClick={() =>
                        navigate(`/organizations/${id}/switch/${device.id}`)
                      }
                    >
                      {device.name || device.serialNumber}
                    </td>
                    <td className="px-4 py-3">{device.serialNumber}</td>
                    <td className="px-4 py-3">{device.model || "-"}</td>
                    <td className="px-4 py-3">{device.ipAddress || "-"}</td>
                    <td className="px-4 py-3">
                      {device.assignedTo?.name || "-"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-medium capitalize ${
                          statusStyles[device.status] || statusStyles.unknown
                        }`}
                      >
                        {device.status}
                      </span>
                    </td>
                    {canSendCommands() && (
                      <td className="px-4 py-3">
                        <button
                          onClick={() => handleUnassign(device.id)}
                          className="px-3 py-1.5 bg-red-50 text-red-600 text-xs rounded-lg hover:bg-red-100"
                        >
                          Unassign
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4">
          <Pagination
            page={devicesQ.pagination.page}
            limit={devicesQ.limit}
            totalRecords={devicesQ.pagination.totalRecords}
            totalPages={devicesQ.pagination.totalPages}
            onPageChange={devicesQ.setPage}
            onLimitChange={devicesQ.setLimit}
            disabled={devicesQ.loading}
          />
        </div>
      </div>

      {/* Users */}
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-6">
        <h2 className="font-semibold">Users</h2>
        <p className="text-sm text-gray-500 mb-4">
          Users in this organization
        </p>

        {usersQ.error ? (
          <p className="text-red-500 text-center py-8">{usersQ.error}</p>
        ) : usersQ.loading && usersQ.rows.length === 0 ? (
          <p className="text-gray-400 text-center py-8">Loading...</p>
        ) : usersQ.rows.length === 0 ? (
          <p className="text-gray-400 text-center py-8">No users</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3 text-left">Name</th>
                  <th className="px-4 py-3 text-left">Email</th>
                  <th className="px-4 py-3 text-left">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {usersQ.rows.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50 dark:hover:bg-slate-700">
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    <td className="px-4 py-3">{u.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-1 rounded text-xs font-medium ${
                          u.role === "SUPERADMIN"
                            ? "bg-purple-100 text-purple-700"
                            : u.role === "ADMIN"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-green-100 text-green-700"
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4">
          <Pagination
            page={usersQ.pagination.page}
            limit={usersQ.limit}
            totalRecords={usersQ.pagination.totalRecords}
            totalPages={usersQ.pagination.totalPages}
            onPageChange={usersQ.setPage}
            onLimitChange={usersQ.setLimit}
            disabled={usersQ.loading}
          />
        </div>
      </div>
    </div>
  );
};

export default OrganizationDetails;
