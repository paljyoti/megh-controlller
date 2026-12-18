import apiClient from "./api";

// Traffic history API (backend: GET /device/:id/traffic). A separate module so the existing `api`
// object in api.ts stays untouched. All values are derived from stored telemetry counters.

export type TrafficRange = "4h" | "24h" | "7d";

export interface TrafficSeries {
  port: string;
  // Aligned with `buckets`; null = no valid interval in that bucket (drawn as a gap).
  rxMbps: (number | null)[];
  txMbps: (number | null)[];
  rxPps: (number | null)[];
  txPps: (number | null)[];
}

export interface RateStats {
  rxMbps: number | null;
  txMbps: number | null;
  rxPps: number | null;
  txPps: number | null;
}

export interface PeakSample {
  value: number;
  at: string;
}

export interface TrafficPortRow {
  port: string;
  status: string | null; // from the newest telemetry sample
  counters: { rxBytes: string; txBytes: string; rxPackets: string; txPackets: string } | null;
  validIntervals: number;
  avg: RateStats | null;
  peak: { rxMbps: PeakSample | null; txMbps: PeakSample | null; rxPps: PeakSample | null; txPps: PeakSample | null } | null;
}

export interface SummaryValue {
  value: number;
  port: string;
  at: string | null;
}

export interface TrafficHistory {
  device: { id: string; name: string };
  range: TrafficRange;
  port: string;
  portFound: boolean;
  from: string;
  to: string;
  // Spacing of the ORIGINAL stored samples (median), the number of intervals it is based on, and
  // the spacing of the samples actually used after thinning.
  sampleIntervalSeconds: number | null;
  sampleIntervalSamples: number;
  usedIntervalSeconds: number | null;
  bucketSeconds: number;
  snapshots: { inWindow: number; used: number; stride: number; dropped: number };
  coveredFrom: string | null; // start of the data actually used
  truncated: boolean; // part of the requested period is missing
  thinned: boolean;
  // gap/badTime count snapshot intervals once; the *PortIntervals count one port in one interval.
  skipped: { gapIntervals: number; badTimeIntervals: number; resetPortIntervals: number; invalidPortIntervals: number; missingPortIntervals: number };
  availablePorts: string[];
  buckets: string[];
  series: TrafficSeries[];
  ports: TrafficPortRow[];
  summary: {
    avgRxMbps: SummaryValue | null;
    peakRxMbps: SummaryValue | null;
    avgTxMbps: SummaryValue | null;
    peakTxMbps: SummaryValue | null;
  };
}

export const trafficApi = {
  get: (deviceId: string, range: TrafficRange, port: string) =>
    apiClient.get<{ data: TrafficHistory }>(`/device/${deviceId}/traffic`, { params: { range, port } }),
};
