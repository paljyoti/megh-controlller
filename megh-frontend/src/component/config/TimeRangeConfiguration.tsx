import { FeaturePage } from "../advanced/advancedShared";
import type { CardDef, FieldDef } from "../advanced/advancedShared";

// Time Range. Commands were confirmed on the switch (they are not in the guide):
//   time-range <NAME>                                    create
//   periodic <daily|weekdays|weekend|day...> HH:MM to HH:MM    (inside the range; "no periodic ..." removes it)
//   absolute start|end HH:MM <day> <month> <year>        each on its own line (confirmed on the switch)
//   no time-range <NAME>                                 delete
const NAME: FieldDef = { name: "name", label: "Time range name", kind: "text", placeholder: "OFFICE_HOURS" };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const TimeRangeConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const cards: CardDef[] = [
    {
      title: "Time Range", feature: "timerange", hint: "Letters, digits, _ and -, starting with a letter. Add the time rules below.",
      fields: [NAME],
      actions: [
        { label: "Create", action: "create" },
        { label: "Delete", action: "delete", danger: true, confirm: "Delete this time range and all its rules?" },
      ],
    },
    {
      title: "Periodic Rule (repeats every week)", feature: "timerange",
      hint: "Days: daily, weekdays, weekend, or weekday names separated by spaces, e.g. 'monday friday'. Times are HH:MM (24 h).",
      fields: [
        NAME,
        { name: "days", label: "Days", kind: "text", placeholder: "daily" },
        { name: "start", label: "From", kind: "text", placeholder: "08:00" },
        { name: "end", label: "To", kind: "text", placeholder: "17:00" },
      ],
      actions: [
        { label: "Add rule", action: "periodic.add" },
        { label: "Remove rule", action: "periodic.remove", danger: true, confirm: "Remove this rule? Type it exactly as it is listed." },
      ],
    },
    {
      title: "Absolute Rule (one date)", feature: "timerange",
      hint: "Adds the start or the end date and time, one line each (add the start, then the end). To change a date, delete the time range and create it again.",
      fields: [
        NAME,
        { name: "which", label: "Start or end", kind: "select", options: ["start", "end"] },
        { name: "time", label: "Time", kind: "text", placeholder: "08:00" },
        { name: "day", label: "Day (1-31)", kind: "number", min: 1, max: 31 },
        { name: "month", label: "Month", kind: "select", options: MONTHS },
        { name: "year", label: "Year (1970-2099)", kind: "number", min: 1970, max: 2099 },
      ],
      actions: [{ label: "Add", action: "absolute.add" }],
    },
  ];
  return (
    <FeaturePage
      deviceId={deviceId}
      section="timerange"
      cards={cards}
      queryFields={[{ name: "name", label: "Show one range (status)", kind: "text", placeholder: "T1" }]}
      shows={[{ key: "detail", title: "Selected range (active / inactive)" }]}
      extra={(d) => (
        <div className="mb-4">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">Time ranges (from the switch's saved config)</p>
          {d?.ranges?.length ? (
            <div className="space-y-2">
              {d.ranges.map((r) => (
                <div key={r.name} className="text-sm text-gray-700 dark:text-gray-200">
                  <strong>{r.name}</strong>
                  <ul className="text-xs text-gray-500 dark:text-gray-400 list-disc pl-5">
                    {r.entries.length ? r.entries.map((e) => <li key={e}>{e}</li>) : <li>(no rules)</li>}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-400 dark:text-gray-500 text-sm">No time ranges with rules found.</p>
          )}
        </div>
      )}
    />
  );
};

export default TimeRangeConfiguration;
