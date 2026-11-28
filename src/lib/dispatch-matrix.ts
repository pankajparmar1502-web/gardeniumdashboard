import { companyOf, dispatchDate, orderCount, platformOf, type DispatchOrder } from "./dispatch-report";

export function dispatchMatrix(rows: DispatchOrder[]) {
  const dated = rows.filter((row) => dispatchDate(row));
  const platforms = [...new Set(dated.map(platformOf))].sort();
  const firms = [...new Set(dated.map(companyOf))].sort();
  const days = [...new Set(dated.map(dispatchDate))].filter((date): date is string => Boolean(date)).sort();
  const daily = days.map((date) => {
    const items = dated.filter((row) => dispatchDate(row) === date);
    return {
      date, orders: orderCount(items), units: items.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0), amount: items.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
      platforms: platforms.map((name) => {
        const matches = items.filter((row) => platformOf(row) === name);
        return { name, orders: orderCount(matches), units: matches.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0), amount: matches.reduce((sum, row) => sum + (Number(row.amount) || 0), 0) };
      }),
      firms: firms.map((name) => ({ name, orders: orderCount(items.filter((row) => companyOf(row) === name)), amount: items.filter((row) => companyOf(row) === name).reduce((sum, row) => sum + (Number(row.amount) || 0), 0) })),
    };
  });
  const columns = ["Dispatch date", ...platforms, ...firms, "Total Orders", "Total Units", "Total Amount"];
  const tableRows = daily.map((day) => [day.date, ...day.platforms.map((entry) => entry.orders), ...day.firms.map((entry) => entry.orders), day.orders, day.units, day.amount]);
  return { daily, platforms, firms, columns, tableRows };
}