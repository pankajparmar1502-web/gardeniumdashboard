<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- PDF reading and risk scoring are pure modules (src/lib/parser.ts, src/lib/risk.ts); all DB writes happen in src/lib/pipeline.server.ts — keeps engines testable.
- Gmail is read only inside the configured label via the builder Gmail connector; dedupe by message id + attachment id, then file hash — prevents double processing.
- Daily run is pg_cron → /api/public/hooks/daily-analysis, authenticated with a token stored in public.cron_config (service-role only) and guarded by a job_locks lease — single-flight, no public trigger.
- Risk output is advisory only (GREEN/YELLOW/RED); humans record decisions on orders — never auto-declare fraud.
