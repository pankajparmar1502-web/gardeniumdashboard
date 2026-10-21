import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/hooks/drive-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runAnalysis } = await import("@/lib/pipeline.server");
        const result = await runAnalysis("scheduled", { drive: true, driveBudget: 60 });
        return Response.json(result, { status: result.ok ? 200 : 500 });
      },
    },
  },
});
