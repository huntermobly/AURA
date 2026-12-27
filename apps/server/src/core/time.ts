import type { Timestamp } from "./db.js";

const fmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

/** A date and time as people read it in messages, e.g. "Fri, 14 Aug, 09:30 am". */
export const formatWhen = (ts: Timestamp) => fmt.format(ts.toDate());
export const formatTime = (ts: Timestamp) => clock.format(ts.toDate());
