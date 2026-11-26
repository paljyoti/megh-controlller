import React, { useState } from "react";
import { api } from "../../services/api";
import { errorMessage, findLocation, locationFilled, saveLocation } from "./locationUtils";
import type { LocationValue, ResolvedLocation } from "./locationUtils";

// Location input shared by the Assign dialog and the "Edit location" dialog.
// Address OR PIN code — never both mandatory. PIN gives an approximate (area) position only.

const input =
  "w-full border border-gray-300 dark:border-slate-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500";

export const LocationFields: React.FC<{
  value: LocationValue;
  onChange: (v: LocationValue) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div className="space-y-3">
    <div className="flex gap-4 text-sm text-gray-700 dark:text-gray-200">
      {(["address", "pincode"] as const).map((m) => (
        <label key={m} className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="radio"
            name="location-method"
            checked={value.method === m}
            disabled={disabled}
            onChange={() => onChange({ ...value, method: m })}
          />
          {m === "address" ? "Address" : "PIN code"}
        </label>
      ))}
    </div>

    {value.method === "address" ? (
      <textarea
        rows={3}
        maxLength={300}
        disabled={disabled}
        placeholder="Full address, e.g. building, street, city, state, PIN"
        value={value.address}
        onChange={(e) => onChange({ ...value, address: e.target.value })}
        className={input}
      />
    ) : (
      <>
        <input
          inputMode="numeric"
          maxLength={6}
          disabled={disabled}
          placeholder="6-digit PIN code"
          value={value.pincode}
          onChange={(e) => onChange({ ...value, pincode: e.target.value.replace(/\D/g, "") })}
          className={input}
        />
        <p className="text-xs text-amber-600 dark:text-amber-400">
          A PIN code only gives the approximate area, not the exact device position.
        </p>
      </>
    )}
  </div>
);

// The confirmation box shown between "find" and "save" (used by this dialog and AssignModal).
export const LocationPreview: React.FC<{ resolved: ResolvedLocation; approximate: boolean }> = ({
  resolved,
  approximate,
}) => (
  <div className="mt-3 rounded-lg border border-green-300 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-3 text-sm text-gray-800 dark:text-gray-100">
    <p className="text-xs font-medium text-green-700 dark:text-green-300 mb-1">
      Location found — please check it, then confirm. It is not saved yet.
    </p>
    <p className="break-words">{resolved.name || "No place name returned"}</p>
    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
      {resolved.latitude.toFixed(5)}, {resolved.longitude.toFixed(5)}
      {approximate && " (approximate area)"}
    </p>
  </div>
);

interface LocationModalProps {
  device: {
    id: string;
    name: string | null;
    serialNumber: string;
    address?: string | null;
    pincode?: string | null;
    latitude?: number | null;
  };
  onClose: () => void;
  onSaved: () => void;
}

const LocationModal: React.FC<LocationModalProps> = ({ device, onClose, onSaved }) => {
  const hasLocation = device.latitude != null;
  const [value, setValue] = useState<LocationValue>({
    method: device.pincode && !device.address ? "pincode" : "address",
    address: device.address ?? "",
    pincode: device.pincode ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The looked-up place waiting for the user's confirmation. Nothing is saved while this is shown.
  const [resolved, setResolved] = useState<ResolvedLocation | null>(null);

  // Any edit makes the previous lookup stale, so it has to be looked up and confirmed again.
  const handleChange = (v: LocationValue) => {
    setValue(v);
    setResolved(null);
    setError("");
  };

  const handleFind = async () => {
    setBusy(true);
    setError("");
    setResolved(null);
    try {
      setResolved(await findLocation(device.id, value));
    } catch (err) {
      setError(errorMessage(err, "Failed to find location"));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!resolved) return;
    setBusy(true);
    setError("");
    try {
      await saveLocation(device.id, value, resolved);
      onSaved();
      onClose();
    } catch (err) {
      setResolved(null);
      setError(errorMessage(err, "Failed to save location"));
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError("");
    try {
      await api.clearDeviceLocation(device.id);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err, "Failed to clear location"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg w-full max-w-md p-6 border border-gray-200 dark:border-slate-700">
        <h2 className="text-lg font-semibold mb-1 text-gray-800 dark:text-gray-100">
          Device location: {device.name || device.serialNumber}
        </h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          Enter an address or a PIN code. The position is looked up and shown on the dashboard map.
        </p>

        {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
        <LocationFields value={value} onChange={handleChange} disabled={busy} />

        {resolved && <LocationPreview resolved={resolved} approximate={value.method === "pincode"} />}

        <div className="flex items-center justify-between gap-3 mt-6">
          {hasLocation ? (
            <button
              onClick={handleClear}
              disabled={busy}
              className="px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-slate-700 rounded-lg disabled:opacity-50"
            >
              Remove location
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-3">
            <button
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 text-sm border border-gray-300 dark:border-slate-600 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200"
            >
              Cancel
            </button>
            <button
              onClick={resolved ? handleConfirm : handleFind}
              disabled={busy || !locationFilled(value)}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? (resolved ? "Saving..." : "Looking up...") : resolved ? "Confirm & save" : "Find location"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LocationModal;
