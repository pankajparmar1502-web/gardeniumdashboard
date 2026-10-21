import { dispatchDate, type DispatchOrder } from "./dispatch-report";

export function inDispatchRange(row: DispatchOrder, from: string, to: string): boolean {
  const date = dispatchDate(row);
  return date !== null && (!from || date >= from) && (!to || date <= to);
}