import React, { useState } from "react";
import { Users, Search, Plus } from "lucide-react";
import { api, getUser } from "../services/api";
import Pagination from "../component/Pagination";
import { RowActionsMenu, ConfirmDeleteModal } from "../component/RowActions";
import { useDebouncedValue, usePaginatedQuery } from "../hooks/usePaginatedQuery";
import type { PagedResponse } from "../hooks/usePaginatedQuery";

type Role = "SUPERADMIN" | "ADMIN" | "USER";

interface UserData {
  id: string;
  name: string;
  email: string;
  role: Role;
  orgs?: { id: string; name: string } | null;
  dept?: { id: string; name: string } | null;
  createdAt: string;
}

interface Org {
  id: string;
  name: string;
}

const roleStyles: Record<Role, string> = {
  SUPERADMIN: "bg-purple-100 text-purple-700",
  ADMIN: "bg-blue-100 text-blue-700",
  USER: "bg-green-100 text-green-700",
};

const UsersPage: React.FC = () => {
  const currentUser = getUser();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");

  const [showCreate, setShowCreate] = useState(false);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [newUser, setNewUser] = useState({
    name: "",
    email: "",
    password: "",
    role: "USER" as string,
    orgsId: "",
  });
  
  const [createError, setCreateError] = useState("");
  const [createLoading, setCreateLoading] = useState(false);

  // Server-side pagination, search and role filter (GET /user/paginated).
  const debouncedSearch = useDebouncedValue(search.trim());
  const q = usePaginatedQuery<UserData>({
    fetcher: (params) => api.getUsersPaginated(params).then((res) => res.data.data as PagedResponse<UserData>),
    filters: { search: debouncedSearch, role: roleFilter === "ALL" ? "" : roleFilter },
  });
  const fetchUsers = q.refetch;

  // Row actions. Mirrors the backend rules: SUPERADMIN manages anyone except themselves; an
  // ADMIN manages only plain USERs in their own organization (the server enforces this too).
  const canManage = (u: UserData) => {
    // Matched on email: the user object stored at login has no id.
    if (u.email === currentUser?.email) return false;
    if (currentUser?.role === "SUPERADMIN") return true;
    return currentUser?.role === "ADMIN" && u.role === "USER" && u.orgs?.id === currentUser.orgs?.id;
  };
  const showActions = currentUser?.role === "SUPERADMIN" || currentUser?.role === "ADMIN";
  const colCount = showActions ? 6 : 5;

  const [editTarget, setEditTarget] = useState<UserData | null>(null);
  const [editForm, setEditForm] = useState({ name: "", email: "", role: "USER" as string });
  const [editError, setEditError] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserData | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);

  const openEdit = (u: UserData) => {
    setEditTarget(u);
    setEditForm({ name: u.name, email: u.email, role: u.role });
    setEditError("");
  };

  const handleEdit = async () => {
    if (!editTarget) return;
    if (!editForm.name.trim() || !editForm.email.trim()) {
      setEditError("Name and email are required");
      return;
    }
    setEditLoading(true);
    setEditError("");
    try {
      const data: { name: string; email: string; role?: string } = {
        name: editForm.name,
        email: editForm.email,
      };
      if (currentUser?.role === "SUPERADMIN" && editTarget.role !== "SUPERADMIN") data.role = editForm.role;
      await api.updateUser(editTarget.id, data);
      setEditTarget(null);
      fetchUsers();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setEditError(axiosErr.response?.data?.message || "Failed to update user");
    } finally {
      setEditLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setDeleteError("");
    try {
      await api.deleteUser(deleteTarget.id);
      setDeleteTarget(null);
      fetchUsers();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setDeleteError(axiosErr.response?.data?.message || "Failed to delete user");
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleOpenCreate = async () => {
    setShowCreate(true);
    setCreateError("");
    setNewUser({ name: "", email: "", password: "", role: "USER", orgsId: "" });

    if (currentUser?.role === "SUPERADMIN") {
      try {
        const res = await api.getAllOrgs();
        setOrgs(res.data.data.orgs);
      } catch {
        // ignore
      }
    } else if (currentUser?.role === "ADMIN" && currentUser.orgs?.id) {
      setNewUser((prev) => ({ ...prev, orgsId: currentUser.orgs!.id }));
    }
  };

  const handleCreate = async () => {
    if (!newUser.name || !newUser.email || !newUser.password) {
      setCreateError("Name, email and password are required");
      return;
    }
    if ((newUser.role === "ADMIN" || newUser.role === "USER") && !newUser.orgsId) {
      setCreateError("Organization is required for ADMIN/USER");
      return;
    }

    setCreateLoading(true);
    setCreateError("");
    try {
      const data: Record<string, string> = {
        name: newUser.name,
        email: newUser.email,
        password: newUser.password,
        role: newUser.role,
      };
      if (newUser.orgsId) data.orgsId = newUser.orgsId;

      await api.register(data);
      setShowCreate(false);
      fetchUsers();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setCreateError(axiosErr.response?.data?.message || "Failed to create user");
    } finally {
      setCreateLoading(false);
    }
  };

  return (
    <div className="p-3 sm:p-4 md:p-6 min-h-screen">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Users size={24} /> Users
          </h1>
          <p className="text-gray-500 text-sm">
            Manage all users across organizations
          </p>
        </div>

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

          <div className="flex items-center gap-3">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="border rounded-lg px-3 py-2 text-sm focus:outline-none"
            >
              <option value="ALL">All Roles</option>
              <option value="SUPERADMIN">SUPERADMIN</option>
              <option value="ADMIN">ADMIN</option>
              <option value="USER">USER</option>
            </select>

            <button
              onClick={handleOpenCreate}
              className="bg-black text-white px-4 py-2 rounded-lg flex items-center gap-2 text-sm whitespace-nowrap"
            >
              <Plus size={16} />
              Add User
            </button>
          </div>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
            <tr>
              <th className="text-left px-6 py-3">User</th>
              <th className="text-left px-6 py-3">Email</th>
              <th className="text-left px-6 py-3">Role</th>
              <th className="text-left px-6 py-3">Organization</th>
              <th className="text-left px-6 py-3">Joined</th>
              {showActions && <th className="text-right px-6 py-3">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {q.loading && q.rows.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-6 py-8 text-center text-gray-400">
                  Loading...
                </td>
              </tr>
            ) : q.error ? (
              <tr>
                <td colSpan={colCount} className="px-6 py-8 text-center text-red-500">
                  {q.error}
                </td>
              </tr>
            ) : q.rows.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-6 py-8 text-center text-gray-400">
                  No users found
                </td>
              </tr>
            ) : (
              q.rows.map((user) => (
                <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-slate-700">
                  <td className="px-6 py-4 font-medium">{user.name}</td>
                  <td className="px-6 py-4 text-gray-600">{user.email}</td>
                  <td className="px-6 py-4">
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-medium ${roleStyles[user.role]}`}
                    >
                      {user.role}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    {user.orgs?.name || "-"}
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    {new Date(user.createdAt).toLocaleDateString()}
                  </td>
                  {showActions && (
                    <td className="px-6 py-4 text-right">
                      {canManage(user) && (
                        <RowActionsMenu
                          label={user.name}
                          onEdit={() => openEdit(user)}
                          onDelete={() => {
                            setDeleteTarget(user);
                            setDeleteError("");
                          }}
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4">
        <Pagination
          page={q.pagination.page}
          limit={q.limit}
          totalRecords={q.pagination.totalRecords}
          totalPages={q.pagination.totalPages}
          onPageChange={q.setPage}
          onLimitChange={q.setLimit}
          disabled={q.loading}
        />
      </div>

      {/* Create User Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg dark:shadow-slate-900/50 w-full max-w-md p-6 border border-gray-200 dark:border-slate-700">
            <h2 className="text-lg font-semibold mb-4 text-gray-800 dark:text-gray-100">Create User</h2>

            {createError && (
              <p className="text-red-500 text-sm mb-3">{createError}</p>
            )}

            <div className="space-y-3">
              <input
                type="text"
                placeholder="Full Name"
                value={newUser.name}
                onChange={(e) =>
                  setNewUser({ ...newUser, name: e.target.value })
                }
                className="w-full border rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />

              <input
                type="email"
                placeholder="Email"
                value={newUser.email}
                onChange={(e) =>
                  setNewUser({ ...newUser, email: e.target.value })
                }
                className="w-full border rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />

              <input
                type="password"
                placeholder="Password (min 8 chars, uppercase, number, special)"
                value={newUser.password}
                onChange={(e) =>
                  setNewUser({ ...newUser, password: e.target.value })
                }
                className="w-full border rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />

              <select
                value={newUser.role}
                onChange={(e) =>
                  setNewUser({ ...newUser, role: e.target.value })
                }
                className="w-full border rounded-lg px-3 py-2 text-sm"
              >
                {currentUser?.role === "SUPERADMIN" && (
                  <option value="ADMIN">ADMIN</option>
                )}
                <option value="USER">USER</option>
              </select>

              {currentUser?.role === "SUPERADMIN" && (
                <select
                  value={newUser.orgsId}
                  onChange={(e) =>
                    setNewUser({ ...newUser, orgsId: e.target.value })
                  }
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Select Organization</option>
                  {orgs.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              )}

              {currentUser?.role === "ADMIN" && currentUser.orgs && (
                <input
                  value={currentUser.orgs.name}
                  disabled
                  className="w-full border rounded-lg px-4 py-2 text-sm bg-gray-100"
                />
              )}
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={createLoading}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {createLoading ? "Creating..." : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Edit User Modal */}
      {editTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg dark:shadow-slate-900/50 w-full max-w-md p-6 border border-gray-200 dark:border-slate-700">
            <h2 className="text-lg font-semibold mb-4 text-gray-800 dark:text-gray-100">Edit User</h2>
            {editError && <p className="text-red-500 text-sm mb-3">{editError}</p>}
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Full Name"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className="w-full border rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="email"
                placeholder="Email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className="w-full border rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {currentUser?.role === "SUPERADMIN" && editTarget.role !== "SUPERADMIN" && (
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="USER">USER</option>
                </select>
              )}
            </div>
            <div className="flex justify-end gap-3 mt-6">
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
          title="Delete User"
          message={`Delete ${deleteTarget.name} (${deleteTarget.email})? This cannot be undone. Devices assigned to this user will become unassigned.`}
          error={deleteError}
          loading={deleteLoading}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleDelete}
        />
      )}
    </div>
  );
};

export default UsersPage;
