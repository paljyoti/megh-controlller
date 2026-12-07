import { Plus, Building2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, getUser } from "../services/api";
import Pagination from "../component/Pagination";
import { RowActionsMenu, ConfirmDeleteModal } from "../component/RowActions";
import { usePaginatedQuery } from "../hooks/usePaginatedQuery";
import type { PagedResponse } from "../hooks/usePaginatedQuery";

interface Organization {
  id: string;
  name: string;
  _count?: { devices: number; users: number };
  createdAt?: string;
}

const Organizations = () => {
  const navigate = useNavigate();
  const user = getUser();
  const [showCreate, setShowCreate] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [createError, setCreateError] = useState("");

  // Server-side pagination (GET /orgs/paginated, SUPERADMIN only like /orgs/all). An ADMIN
  // reaching this page gets a 403 and an empty list, same as before.
  const q = usePaginatedQuery<Organization>({
    fetcher: (params) => api.getOrgsPaginated(params).then((res) => res.data.data as PagedResponse<Organization>),
    filters: {},
    initialLimit: 12,
  });
  const orgs = q.rows;
  const fetchOrgs = q.refetch;

  useEffect(() => {
    if (user?.role !== "SUPERADMIN" && user?.role !== "ADMIN") {
      navigate("/dashboard");
    }
  }, [navigate, user?.role]);

  const handleCreate = async () => {
    if (!newOrgName.trim()) return;
    setCreateError("");
    try {
      await api.createOrg(newOrgName.trim());
      setNewOrgName("");
      setShowCreate(false);
      fetchOrgs();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setCreateError(axiosErr.response?.data?.message || "Failed to create");
    }
  };

  // Row actions (SUPERADMIN only; the backend enforces this and blocks deleting a non-empty org).
  const isSuper = user?.role === "SUPERADMIN";
  const [editTarget, setEditTarget] = useState<Organization | null>(null);
  const [editName, setEditName] = useState("");
  const [editError, setEditError] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Organization | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);

  const handleEdit = async () => {
    if (!editTarget) return;
    if (!editName.trim()) {
      setEditError("Organization name is required");
      return;
    }
    setEditLoading(true);
    setEditError("");
    try {
      await api.updateOrg(editTarget.id, editName.trim());
      setEditTarget(null);
      fetchOrgs();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setEditError(axiosErr.response?.data?.message || "Failed to update");
    } finally {
      setEditLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setDeleteError("");
    try {
      await api.deleteOrg(deleteTarget.id);
      setDeleteTarget(null);
      fetchOrgs();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setDeleteError(axiosErr.response?.data?.message || "Failed to delete");
    } finally {
      setDeleteLoading(false);
    }
  };

  if (q.loading && orgs.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-gray-500">Loading...</p>
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-lg sm:text-xl md:text-2xl font-semibold">
            Organizations
          </h1>
          <p className="text-gray-500 text-xs sm:text-sm">
            Manage all organizations in the system
          </p>
        </div>

        {user?.role === "SUPERADMIN" && (
          <button
            onClick={() => setShowCreate(true)}
            className="bg-black text-white px-4 py-2 rounded-lg flex items-center gap-2 w-full sm:w-auto"
          >
            <Plus size={18} />
            Add Organization
          </button>
        )}
      </div>

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg dark:shadow-slate-900/50 w-full max-w-md p-6 border border-gray-200 dark:border-slate-700">
            <h2 className="text-lg font-semibold mb-4 text-gray-800 dark:text-gray-100">
              Create Organization
            </h2>
            {createError && (
              <p className="text-red-500 text-sm mb-3">{createError}</p>
            )}
            <input
              type="text"
              placeholder="Organization Name"
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              className="w-full border rounded-lg px-4 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowCreate(false);
                  setNewOrgName("");
                  setCreateError("");
                }}
                className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg dark:shadow-slate-900/50 w-full max-w-md p-6 border border-gray-200 dark:border-slate-700">
            <h2 className="text-lg font-semibold mb-4 text-gray-800 dark:text-gray-100">
              Edit Organization
            </h2>
            {editError && <p className="text-red-500 text-sm mb-3">{editError}</p>}
            <input
              type="text"
              placeholder="Organization Name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full border rounded-lg px-4 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex justify-end gap-3">
              <button onClick={() => setEditTarget(null)} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-100">
                Cancel
              </button>
              <button
                onClick={handleEdit}
                disabled={editLoading}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {editLoading ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDeleteModal
          title="Delete Organization"
          message={`Delete "${deleteTarget.name}"? This cannot be undone. Organizations that still have devices, users or departments cannot be deleted.`}
          error={deleteError}
          loading={deleteLoading}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleDelete}
        />
      )}

      {/* Table */}
      <div className="mt-6 bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
            <tr>
              <th className="text-left px-6 py-3">Organization Name</th>
              <th className="text-left px-6 py-3">Total Devices</th>
              <th className="text-left px-6 py-3">Total Users</th>
              <th className="text-left px-6 py-3">Created Date</th>
              {isSuper && <th className="text-right px-6 py-3">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {orgs.length === 0 ? (
              <tr>
                <td colSpan={isSuper ? 5 : 4} className="px-6 py-8 text-center text-gray-400">
                  No organizations yet
                </td>
              </tr>
            ) : (
              orgs.map((org) => (
                <tr
                  key={org.id}
                  onClick={() => navigate(`/organizations/${org.id}`)}
                  className="hover:bg-gray-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <td className="px-6 py-4 font-medium">
                    <span className="flex items-center gap-3">
                      <span className="bg-purple-100 p-2 rounded-lg text-gray-800">
                        <Building2 size={16} />
                      </span>
                      {org.name}
                    </span>
                  </td>
                  <td className="px-6 py-4">{org._count?.devices ?? "-"}</td>
                  <td className="px-6 py-4">{org._count?.users ?? "-"}</td>
                  <td className="px-6 py-4 text-gray-600">
                    {org.createdAt ? new Date(org.createdAt).toLocaleDateString() : "-"}
                  </td>
                  {isSuper && (
                    <td className="px-6 py-4 text-right">
                      <RowActionsMenu
                        label={org.name}
                        onEdit={() => {
                          setEditTarget(org);
                          setEditName(org.name);
                          setEditError("");
                        }}
                        onDelete={() => {
                          setDeleteTarget(org);
                          setDeleteError("");
                        }}
                      />
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-6">
        <Pagination
          page={q.pagination.page}
          limit={q.limit}
          totalRecords={q.pagination.totalRecords}
          totalPages={q.pagination.totalPages}
          onPageChange={q.setPage}
          onLimitChange={q.setLimit}
          pageSizeOptions={[12, 24, 48, 96]}
          disabled={q.loading}
        />
      </div>
    </div>
  );
};

export default Organizations;
