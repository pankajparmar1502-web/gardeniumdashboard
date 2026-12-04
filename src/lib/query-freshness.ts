import type { QueryClient } from "@tanstack/react-query";

export const performanceQueryDefaults = { staleTime: 60_000, gcTime: 600_000, refetchOnWindowFocus: false };

/** Phase 1 safety: any existing post-save invalidation expires all dependent caches.
 * Broad refresh is intentionally retained until Phase 2 maps targeted dependencies.
 * Active screens refresh immediately; inactive screens read again on their next visit.
 */
export function installSaveFreshness(client: QueryClient) {
  const original = client.invalidateQueries.bind(client);
  // Also works when the saved list has not been loaded yet (there is no cache event then).
  client.invalidateQueries = (_filters, options) => original({ refetchType: "active" }, { ...options, cancelRefetch: false });
  return () => { client.invalidateQueries = original; };
}