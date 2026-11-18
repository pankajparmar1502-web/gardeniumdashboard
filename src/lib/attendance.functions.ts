import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SHOP, distanceM, istDate } from "./attendance";

const input = z.object({ name: z.string().min(1).max(60), pin: z.string().regex(/^\d{4}$/), lat: z.number(), lng: z.number(), action: z.enum(["in", "out"]) });

export const listPunchStaff = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("team_members").select("name").order("name");
  return (data ?? []).map((r) => r.name);
});

export const punch = createServerFn({ method: "POST" })
  .inputValidator((d) => input.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: m } = await supabaseAdmin.from("team_members").select("name, pin").eq("name", data.name).maybeSingle();
    if (!m || m.pin !== data.pin) return { ok: false as const, error: "Naam ya PIN galat hai." };
    const dist = distanceM(data.lat, data.lng, SHOP.lat, SHOP.lng);
    if (dist > SHOP.radiusM) return { ok: false as const, error: `Aap shop se ${dist} meter door hain. Shop pahunch kar punch karein.` };
    const day = istDate();
    const now = new Date().toISOString();
    const { data: row } = await supabaseAdmin.from("staff_attendance").select("id, in_at, out_at").eq("staff_name", m.name).eq("work_date", day).maybeSingle();
    if (data.action === "in") {
      if (row?.in_at) return { ok: false as const, error: "Aaj ka Punch In pehle se laga hua hai." };
      const { error } = row
        ? await supabaseAdmin.from("staff_attendance").update({ in_at: now, in_distance_m: dist, status: "Present" }).eq("id", row.id)
        : await supabaseAdmin.from("staff_attendance").insert({ staff_name: m.name, work_date: day, in_at: now, in_distance_m: dist, status: "Present" });
      if (error) return { ok: false as const, error: "Save nahi hua, dobara try karein." };
    } else {
      if (!row?.in_at) return { ok: false as const, error: "Pehle Punch In karein." };
      const { error } = await supabaseAdmin.from("staff_attendance").update({ out_at: now, out_distance_m: dist }).eq("id", row.id);
      if (error) return { ok: false as const, error: "Save nahi hua, dobara try karein." };
    }
    return { ok: true as const, at: now, dist };
  });
