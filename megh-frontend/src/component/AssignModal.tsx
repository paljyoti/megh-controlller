import React, { useEffect, useState } from "react";
import { api, getUser } from "../services/api";
import { LocationFields, LocationPreview } from "./location/LocationModal";
import { emptyLocation, errorMessage, findLocation, locationFilled, saveLocation } from "./location/locationUtils";
import type { LocationValue, ResolvedLocation } from "./location/locationUtils";

interface AssignModalProps {
  isOpen: boolean;
  onClose: () => void;
  device: { id: string; serialNumber: string; name: string | null };
  onAssigned: () => void;
}

interface Org {
  id: string;
  name: string;
}

interface OrgUser {
  id: string;
  name: string;
  email: string;
}

const AssignModal: React.FC<AssignModalProps> = ({
  isOpen,
  onClose,
  device,
  onAssigned,
}) => {
  const user = getUser();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [users, setUsers] = useState<OrgUser[]>([]);
  const [selectedOrg, setSelectedOrg] = useState("");
  const [selectedUser, setSelectedUser] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [location, setLocation] = useState<LocationValue>(emptyLocation());
  const [assigned, setAssigned] = useState(false);
  const [resolved, setResolved] = useState<ResolvedLocation | null>(null);

  // Any edit makes the previous lookup stale, so it has to be looked up and confirmed again.
  const handleLocationChange = (v: LocationValue) => {
    setLocation(v);
    setResolved(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSelectedOrg("");
    setSelectedUser("");
    setError("");
    setLocation(emptyLocation());
    setAssigned(false);
    setResolved(null);

    if (user?.role === "SUPERADMIN") {
      api.getAllOrgs().then((res) => setOrgs(res.data.data.orgs));
    } else if (user?.role === "ADMIN" && user.orgs?.id) {
      setSelectedOrg(user.orgs.id);
      api.getOrgUsers(user.orgs.id).then((res) => setUsers(res.data.data.users));
    }
  }, [isOpen]);

  useEffect(() => {
    if (selectedOrg && user?.role === "SUPERADMIN") {
      api.getOrgUsers(selectedOrg).then((res) => setUsers(res.data.data.users));
    }
  }, [selectedOrg]);

  const handleAssign = async () => {
    setLoading(true);
    setError("");
    try {
      if (!assigned) {
        const orgId = user?.role === "SUPERADMIN" ? selectedOrg : undefined;
        await api.assignDevice(device.id, orgId, selectedUser || undefined);
        setAssigned(true);
        onAssigned();
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message || "Assignment failed");
      setLoading(false);
      return;
    }
    // Optional location, in two steps: first look it up and show it, then save only when the user
    // clicks "Confirm & save". The lookup runs after assignment because an ADMIN may only set the
    // location of a device that already belongs to their organisation. A failure never undoes the
    // assignment: the user can fix the text and retry, or skip and set it later from Devices.
    if (locationFilled(location)) {
      if (!resolved) {
        try {
          setResolved(await findLocation(device.id, location));
        } catch (err) {
          setError(`Device assigned, but the location was not found: ${errorMessage(err, "lookup failed")}`);
        }
        setLoading(false);
        return;
      }
      try {
        await saveLocation(device.id, location, resolved);
        onAssigned(); // refresh the list so it shows the saved location
      } catch (err) {
        setResolved(null);
        setError(`Device assigned, but the location was not saved: ${errorMessage(err, "save failed")}`);
        setLoading(false);
        return;
      }
    }
    setLoading(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg dark:shadow-slate-900/50 w-full max-w-md p-6 border border-gray-200 dark:border-slate-700">
        <h2 className="text-lg font-semibold mb-4 text-gray-800 dark:text-gray-100">
          Assign Device: {device.name || device.serialNumber}
        </h2>

        {error && <p className="text-red-500 text-sm mb-3">{error}</p>}

        {user?.role === "SUPERADMIN" && (
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-600 mb-1">
              Organization
            </label>
            <select
              value={selectedOrg}
              onChange={(e) => {
                setSelectedOrg(e.target.value);
                setSelectedUser("");
              }}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            >
              <option value="">Select Organization</option>
              {orgs.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {user?.role === "ADMIN" && user.orgs && (
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-600 mb-1">
              Organization
            </label>
            <input
              value={user.orgs.name}
              disabled
              className="w-full border rounded-lg px-3 py-2 text-sm bg-gray-100"
            />
          </div>
        )}

        {(selectedOrg || user?.role === "ADMIN") && (
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-600 mb-1">
              Assign to User (Optional)
            </label>
            <select
              value={selectedUser}
              onChange={(e) => setSelectedUser(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            >
              <option value="">No specific user</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1">
            Device location (Optional)
          </label>
          <LocationFields value={location} onChange={handleLocationChange} disabled={loading} />
          {assigned && resolved && (
            <>
              <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">Device assigned.</p>
              <LocationPreview resolved={resolved} approximate={location.method === "pincode"} />
            </>
          )}
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-100"
          >
            {assigned ? "Skip location" : "Cancel"}
          </button>
          <button
            onClick={handleAssign}
            disabled={loading || (!assigned && user?.role === "SUPERADMIN" && !selectedOrg)}
            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {loading
              ? resolved ? "Saving..." : "Working..."
              : !assigned
                ? "Assign"
                : !locationFilled(location)
                  ? "Close"
                  : resolved ? "Confirm & save" : "Find location"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AssignModal;
