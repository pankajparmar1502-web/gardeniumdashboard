import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { installSaveFreshness, performanceQueryDefaults } from "./lib/query-freshness";

export const getRouter = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: performanceQueryDefaults } });
  installSaveFreshness(queryClient);

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
