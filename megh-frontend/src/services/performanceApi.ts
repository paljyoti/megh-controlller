import apiClient from "./api";

// Performance history API (backend: GET /device/:id/performance). A separate module so the
// existing `api` object in api.ts stays untouched.

export type PerformanceRange = "4h" | "24h" | "7d";

export interface PerformancePoint {
  time: string; // ISO bucket start
  cpu: number | null;
  memory: number | null;
  temperature: number | null;
}

export interface MetricSample {
  value: number;
  at: string; // ISO
}

export interface PerformanceMetrics<T> {
  cpu: T;
  memory: T;
  temperature: T;
}

export interface PerformanceHistory {
  device: { id: string; name: string };
  range: PerformanceRange;
  from: string;
  to: string;
  bucketSeconds: number;
  samples: number;
  invalidValues: number;
  truncated: boolean;
  points: PerformancePoint[];
  summary: {
    current: PerformanceMetrics<MetricSample | null>;
    peak: PerformanceMetrics<MetricSample | null>;
  };
}

export const performanceApi = {
  get: (deviceId: string, range: PerformanceRange) =>
    apiClient.get<{ data: PerformanceHistory }>(`/device/${deviceId}/performance`, { params: { range } }),
};
