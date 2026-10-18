import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/hooks/daily-analysis")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!token) return new Response("Unauthorized", { status: 401 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data } = await supabaseAdmin.from("cron_config").select("token").eq("name", "daily-analysis").maybeSingle();
        const { timingSafeEqual } = await import("node:crypto");
        if (!data || data.token.length !== token.length || !timingSafeEqual(Buffer.from(data.token), Buffer.from(token))) {
          return new Response("Unauthorized", { status: 401 });
        }
        const { runAnalysis } = await import("@/lib/pipeline.server");
        const result = await runAnalysis("scheduled", { drive: true, driveBudget: 60 });
        return Response.json(result, { status: result.ok ? 200 : 500 });
      },
    },
  },
});
