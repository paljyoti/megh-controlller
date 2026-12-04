// Timing constants of the topology collectors, and the freshness rules derived from them.
//
// topologyPoller.ts uses these exact values to schedule and clean up, and the topology API reports
// the same values, so what the UI calls "stale" can never drift from what the poller does. Keep
// this module free of database, MQTT and Express imports: it is loaded by pure tests.
//
// LLDP_POLL_INTERVAL_MS is read from process.env when this module is first imported, exactly as
// the poller always did. index.ts calls dotenv.config() AFTER its imports run, so a value that is
// only in a .env file is not seen; it has to be a real environment variable (docker-compose sets
// it that way). This is existing behaviour and is deliberately unchanged.

export const POLL_INTERVAL_MS = 5 * 60 * 1000;
// MAC entries not re-seen within this window are dropped (cable unplugged / host gone).
export const STALE_AFTER_MS = 20 * 60 * 1000;
// A "show mac-address-table" on a busy uplink can be long; give the switch more than the
// default 15s.
export const COMMAND_TIMEOUT_MS = 30 * 1000;

// LLDP runs on its own, longer, env-configurable cycle.
export const LLDP_POLL_INTERVAL_MS = Number(process.env.LLDP_POLL_INTERVAL_MS) || 10 * 60 * 1000;
export const LLDP_COMMAND_TIMEOUT_MS = 30 * 1000;
// A Neighbor row is only ever dropped once it is missing from a *successful* poll of that same
// device AND has been stale for this long (see neighborSync.ts#selectStaleNeighborIds).
export const LLDP_MIN_STALE_MS = 3 * LLDP_POLL_INTERVAL_MS;

// An LLDP observation is "stale" when it has not been seen again for longer than
//   max(2 x polling interval, the TTL the neighbour advertised).
// Neighbor.lastSeen is the server time of the poll that reported the neighbour (not a switch
// timestamp), and ttlSeconds is the neighbour's advertised hold time. "Stale" therefore means
// "not re-observed", it does NOT mean the link is down.
export const lldpStaleAfterMs = (ttlSeconds: number | null, pollIntervalMs = LLDP_POLL_INTERVAL_MS): number =>
  Math.max(2 * pollIntervalMs, ttlSeconds && ttlSeconds > 0 ? ttlSeconds * 1000 : 0);

export const isLldpStale = (
  lastSeen: Date,
  ttlSeconds: number | null,
  now: Date,
  pollIntervalMs = LLDP_POLL_INTERVAL_MS,
): boolean => now.getTime() - lastSeen.getTime() > lldpStaleAfterMs(ttlSeconds, pollIntervalMs);

// A MAC entry older than the poller's own clean-up window is only the last known state (it is
// still listed when the backend was not running to clean it up).
export const isMacStale = (lastSeen: Date, now: Date): boolean => now.getTime() - lastSeen.getTime() > STALE_AFTER_MS;
