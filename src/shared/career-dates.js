const algeriaDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Algiers",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

export function algeriaToday(now = new Date()) {
  const instant = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(instant.getTime())) return "";
  const parts = Object.fromEntries(algeriaDateFormat.formatToParts(instant)
    .filter(part => part.type !== "literal")
    .map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidCareerDate(value, now = new Date(), minDate) {
  return isCalendarDate(value) && value <= algeriaToday(now) &&
    (minDate === undefined || minDate === null || minDate === "" || (isCalendarDate(minDate) && value >= minDate));
}
