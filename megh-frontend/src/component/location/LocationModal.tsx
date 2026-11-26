import React, { useState } from "react";
import { api } from "../../services/api";
import { errorMessage, locationFilled, saveLocation } from "./locationUtils";
import type { LocationValue } from "./locationUtils";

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
  const [resolved, setResolved] = useState("");

  const handleSave = async () => {
    setBusy(true);
    setError("");
    setResolved("");
    try {
      const res = await saveLocation(device.id, value);
      setResolved(res.data.data.displayName || "");
      onSaved();
      onClose();
    } catch (err) {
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
        {resolved && <p className="text-green-600 text-sm mb-3">{resolved}</p>}

        <LocationFields value={value} onChange={setValue} disabled={busy} />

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
              onClick={handleSave}
              disabled={busy || !locationFilled(value)}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? "Looking up..." : "Save location"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LocationModal;
