/** Shop geofence: Evergreen Agro And Gardening Mall, Adajan, Surat. */
export const SHOP = { lat: 21.190623, lng: 72.797481, radiusM: 150 };
export const ATT_STATUSES = ["Present", "Half Day", "Absent", "Leave"] as const;

export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000, r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

export function istDate(d = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** Payable days: Present = 1, Half Day = 0.5. Monthly rate is prorated over the month's days. */
export function salaryFor(statuses: string[], type: string, rate: number, daysInMonth: number) {
  const days = statuses.reduce((s, x) => s + (x === "Present" ? 1 : x === "Half Day" ? 0.5 : 0), 0);
  const perDay = type === "daily" ? rate : rate / daysInMonth;
  return { days, amount: Math.round(days * perDay) };
}
