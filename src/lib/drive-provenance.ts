import { dispatchDate, type DispatchOrder } from "./dispatch-report";

export const PROVENANCE_REVISION = 1;
// Same-day paths may refresh; undated/older PDFs cannot overwrite a dated dispatch.
export function shouldRefreshProvenance(existing: DispatchOrder, incoming: DispatchOrder): boolean {
  const previous = dispatchDate(existing), next = dispatchDate(incoming);
  return next ? !previous || next >= previous : !previous;
}