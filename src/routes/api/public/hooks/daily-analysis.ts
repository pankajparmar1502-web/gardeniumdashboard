import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/hooks/daily-analysis")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { runAnalysis } = await import("@/lib/pipeline.server");
        const result = await runAnalysis("scheduled");
        return Response.json(result, { status: result.ok ? 200 : 500 });
      },
    },
  },
});
