# Gardenium — Final administrator security implementation plan

## Status and approved identity

**Planning only. Implementation requires explicit approval.** No application code, database records, permissions, accounts, or deployments have been changed during this preflight. Only this review document is being prepared.

Preserve the previously verified, now owner-confirmed account:

- Authentication UUID: `d3207e59-af84-4858-8f96-105218bd4297`
- Previously verified email: `evergreenagromall2908@gmail.com`
- Previously verified administrator count: **1**; email confirmed.

Identity is fixed to that UUID, not an email lookup, first sign-in, editable profile, or caller-supplied owner ID. Email changes must not change ownership. The earlier identity verification is the baseline, not a fresh account query today.

The owner reports that daily backups were reviewed, a full database export was downloaded, and Order Data / Payment Data backups are available. These preparations are accepted as reported; recovery has not been independently tested in this preflight.

Current source confirms automatic `claim_first_admin()` calls during sign-in and nontransactional delete-then-insert role changes. The schema inspection confirms role reads use the existing “own roles or admin” policy.

### Revised decision: implementation BLOCKED

- **Atomicity evidence now established at documented-contract level:** official [migration documentation](https://docs.lovable.dev/features/database#how-migrations-run) says all pending Drizzle migrations run together and statement failure discards every change. The loaded `lov_database--migration` schema explicitly says the tool manages the transaction and uses Drizzle's migrator over a privileged session. Inspected local Drizzle 0.45.3 PostgreSQL code executes migration SQL and each hash/timestamp history INSERT inside the same `session.transaction`. This supports atomic migration statements plus applied-history rows. The hosted runner source/version is not directly available, and no failure-injection test has been run: isolated empirical validation remains required. Migration-history schema/table creation occurs before the library transaction and can remain after first-run failure; that is infrastructure metadata, not partially committed security SQL. Client timeout does not prove rollback.
- **Login dependency verified only in source:** claiming returns no login data and its result is ignored. Removing just that call leaves `getSession`, `onAuthStateChange`, profile upsert, role SELECT and loading completion intact. Email/Google login remain unchanged. Initial login, token refresh and legacy-client behavior require isolated runtime tests; they are not confirmed here.
- **Role writers found:** `claim_first_admin()` and `setUserRole` are the only writers found in source and supplied function/trigger inventory. The first is deliberately disabled; the second moves to authenticated atomic RPC. `listUsers`, `has_role`, `is_staff` and login only read roles. No role writes found in Drive/pipeline, Gmail reports, Flipkart, settlements, Finance or attendance. External scripts, hosted automation and deployed-code parity remain unverified: inventory them before narrowing grants, rather than claiming exhaustive compatibility.
- **Managed authentication deletion unverified:** PostgreSQL hard-delete cascades should invoke the role guard, but this must pass through the real managed Auth API on an isolated database. Soft deletion, banning and provider changes may not invoke a cascade. No account-deletion endpoint is added; if full owner protection cannot be established within platform boundaries, stop and return the unresolved design requirement.
- **Business continuity not yet runtime-confirmed:** unchanged staff helpers/business policies support compatibility, but isolated regression tests and production read-only checks are mandatory.

## A. Exact migration plan

Use **one new, additive migration** through the managed migration tool. Never edit `drizzle/migrations/0000_migration.sql` or any other historical migration. The tool assigns the new numbered filename; inventing its number before generation would be inaccurate.

### 1. Atomic preconditions and locking

- Acquire a transaction-scoped advisory lock dedicated to administrator security and an exclusive write-blocking lock on `public.user_roles` before checking or modifying security state. Use bounded lock/statement timeouts; abort rather than wait indefinitely.
- Verify the exact approved UUID exists in authentication, has a confirmed email, and retains its existing admin row. Verify the expected administrator baseline; any additional/missing administrator requires review rather than choosing a different owner.
- Record the owner role row's ID, UUID, role and creation timestamp for preservation checks.
- Verify every existing role references a real authentication user before introducing the foreign key. Stop on orphan records; do not silently delete or repair them.
- If ownership already exists, accept only the same UUID with completed setup and the expected protection state; conflicting or incomplete state aborts. No overwrite/upsert to a different owner.

### 2. Create owner-bound, permanently sealed state

Create `public.app_ownership` with:

- `id`: singleton primary key constrained to `1`.
- `owner_user_id`: required UUID, stored without a foreign key to a managed authentication table.
- `setup_completed`: required boolean constrained to `true` for this already-initialized production app.
- `initialized_at`: required timestamp.

Immediately after CREATE TABLE: grant authenticated users only the SELECT privilege needed by the owner/admin read policy; grant the privileged service role SELECT only; enable RLS; create the owner/admin SELECT policy. Do not grant INSERT, UPDATE, DELETE or TRUNCATE to application roles and create no write policies.

Backfill the single ownership row inside this same additive schema migration with `INSERT INTO app_ownership SELECT ... FROM user_roles` restricted to the validated approved owner's existing admin row. This is schema backfill, not a standalone seed migration. Assert exactly one matching row; no arbitrary owner input. There is no browser initialization, signup initialization, public initializer, or general ownership recovery endpoint.

`guard_app_ownership()` rejects subsequent INSERT, UPDATE, DELETE and TRUNCATE, including changing the UUID or clearing the setup lock. Install its triggers after the initial row is inserted. Missing ownership state makes security mutation functions fail closed; it never reopens setup.

### 3. Permanently neutralize unrestricted claiming

- Replace `public.claim_first_admin()` in the new migration with a compatibility function that **always returns false and never writes**, regardless of caller or administrator count.
- Explicitly revoke execution from PUBLIC, anon and authenticated. No replacement public claiming function is introduced.
- Existing browser bundles may briefly receive a denied legacy RPC call, but it cannot assign roles. Current code proceeds to read roles after that call; verify this compatibility window before production rollout.

Owner-bound initialization is the privileged, UUID-validated transaction above—not an owner-only “first user wins” button. Recovery, if ever necessary, requires separately approved privileged maintenance bound to the same identity.

### 4. Protect original owner and serialize role changes

- Add a foreign key from `public.user_roles.user_id` to authentication users with `ON DELETE CASCADE`, only after all existing references validate. This changes no account or role values and uses an application-owned table.
- Create `public.guard_user_roles()` and triggers for role writes. Lock the singleton ownership row; require sealed state; reject deleting the owner's admin row or changing its role/UUID. Reject role mutations without a verified current administrator caller. Do not trust a supplied actor UUID or a client flag.
- Add a separate statement-level TRUNCATE guard for `user_roles`; revoke TRUNCATE and direct role-write grants from application/service roles. Keep authenticated SELECT and the existing role-read policy.
- The owner-role DELETE guard also blocks authentication-account deletion through the new cascading foreign key: the cascade attempts to delete the protected admin row and the transaction must fail. Test this specifically in isolation. No trigger or column is added directly to managed authentication tables.
- Treat that hard-delete behavior as a proposed control, not a verified result. A blanket caller check could also block legitimate non-owner managed cascades: test both paths and resolve the trusted mutation design before implementing. Never introduce a caller-supplied bypass flag.
- Keep `public.has_role()` and `public.is_staff()` signatures and staff authorization semantics unchanged. Ownership must not substitute for an admin role in general business access checks.

### 5. Transactional role-management function

Create `public.set_user_role(_target_user_id uuid, _new_role text)` as a tightly scoped SECURITY DEFINER function with a fixed trusted search path and schema-qualified references.

Execution is revoked from PUBLIC/anon and granted to authenticated callers. Inside the function:

1. Require `auth.uid()`; lock the singleton ownership row **before** checking the caller's current admin role, so concurrent demotion cannot pass a stale authorization check.
2. Require the sealed, expected ownership state and an existing target authentication account; allow only `admin`, `reviewer`, `none`.
3. Reject original-owner demotion/removal and non-admin self-demotion. An unchanged owner-admin request is a no-op, preserving the original row.
4. Insert the desired role first where applicable, then remove only obsolete roles. A `none` request deletes only an eligible non-owner target's rows. Check affected results; no ignored database errors.
5. Insert an audit entry in the **same transaction**, with the authenticated actor identity, target UUID and before/after roles. Audit failure rolls back the role change.
6. Return success only after all checks and writes succeed.

All legitimate role writes share the ownership-row lock. Unauthorized direct Data API writes remain denied by privileges/RLS; guards add defense against privileged application write paths. Existing administrators may continue deliberately granting staff/admin roles, but ordinary signed-in users can never promote themselves or recover ownership.

## B. Exact affected files and database objects

| File | Planned change |
|---|---|
| New tool-generated `drizzle/migrations/<next-number>_*.sql` | Complete additive security migration above; exact generated path reported after approval |
| `src/hooks/use-auth.tsx` | Remove automatic `claim_first_admin` call; retain existing session/profile/role loading |
| `src/routes/auth.tsx` | Remove only the obsolete first-account-admin statement; keep login/signup/providers unchanged |
| `src/lib/api.functions.ts` | Replace `setUserRole` privileged delete/insert with one authenticated `set_user_role` RPC; propagate errors; keep middleware and other business functions; include safe owner status in administrator user listing |
| `src/routes/_authenticated/users.tsx` | Mark the original owner; prevent demotion/removal controls for that row; preserve eligible staff role controls and show failures accurately |
| New `src/test/admin-security.test.ts` | Focused role/owner/server-function tests with explicit UUID and denial/failure assertions |
| New `tests/security/admin-security.sql` | Transaction/concurrency/privilege integration assertions for a disposable database only; never a production seed/test script |
| `AGENTS.md` | One concise architectural rule for sealed ownership and database-atomic role management |
| `roadmap.md` | Planning checklist now; implementation progress only after approval |
| `src/integrations/supabase/types.ts` | Tool-generated schema update only; no manual editing |

Database objects: new `app_ownership`; new `guard_app_ownership()`, `guard_user_roles()`, `guard_user_roles_truncate()`, `set_user_role(uuid,text)` and their protection triggers; new `user_roles` authentication foreign key; replacement/grants for `claim_first_admin()`; narrowed direct write grants for `user_roles`.

Unchanged: historical migrations, role enum, business tables and policies, `has_role()`, `is_staff()`, generated auth middleware/clients, `src/start.ts` bearer attachment and cross-site protection, authentication providers and credentials, manual Drive behavior.

## C. Transaction and rollback strategy

- Rehearse against an isolated copy before touching shared preview/production data. Destructive and concurrency tests must never run against the production backend.
- Inspect every pending journaled migration before rehearsal/production: the tool applies all pending files, not just this request. Stop for unknown pending SQL; never rewrite historical files. Check journal timestamps and actual schema after success because older timestamps can be silently skipped.
- The complete migration must apply as **one database transaction**. Confirm the migration runner's transaction behavior before execution; if unavailable, stop rather than split security-critical steps across commits.
- The documented transaction contract is now supported; do not add BEGIN/COMMIT/ROLLBACK, which the tool rejects. Use only transaction-compatible SQL: no concurrent index creation, external side effects, manual commits or exception swallowing. On timeout/disconnection, wait and inspect schema plus history before retrying—runs may complete after the client stops waiting.
- Any precondition, lock timeout, grant, constraint, trigger, initialization or final preservation assertion failure rolls back the entire transaction. The existing role/account remains untouched.
- Each later role change is one database RPC transaction; mutation and audit either both commit or both roll back. A disconnected caller may have an uncertain response; read back the current role before retrying, with same-state requests idempotent.
- Apply database protection before publishing code that depends on the new RPC. Verify owner access immediately after migration and after publication.
- Pre-change code baseline: `5acac86`. Record a fresh baseline if it changes before implementation. This version is not independently confirmed as the currently published version.
- Prefer a forward corrective migration for post-commit problems, keeping claiming disabled and ownership sealed. Code rollback must not restore unrestricted database claiming or bypass atomic role management; the old Users role-write path may fail safely under narrowed grants.
- Full backup restoration is a last resort requiring explicit approval, a fresh export, reconciliation of business data entered since the snapshot, and code/schema alignment. A pre-security restore reintroduces the vulnerability and requires immediate reapplication of security protection before access resumes.

## D. Existing owner preservation

Use only `d3207e59-af84-4858-8f96-105218bd4297`. Do not create another account, reassign ownership, reset credentials, delete/reinsert the owner's admin row, or alter verification/session settings.

Before commit, assert the original owner role ID, UUID, role and timestamp are unchanged, and all pre-existing role rows remain unchanged by initialization. After commit, sign in as that owner and verify administrator reads and authorized actions. No zero-risk guarantee is made before those tests pass.

## E. Existing staff regression checks

Compare pre/post role snapshots. Preserve every existing reviewer/admin assignment. The earlier audit found no assigned reviewers; confirm that baseline at implementation time.

In isolation, use an explicitly authorized representative reviewer account to verify sign-in/session refresh, Dashboard/Orders, review decisions, returns/exclusions, SKU/catalog, inventory, finance/settlement reads and normal staff actions. Verify Users/settings remain administrator-only. Verify a signed-in account without roles still receives no staff access and no auto-promotion. Test normal owner sign-in and manual Drive controls without launching unintended production ingestion.

After migration/publication, verify real owner access and existing staff read paths in production. Use reversible, approved representative actions for write checks; do not alter real financial entries for testing.

**Correction: production acceptance is read-only, not reversible-write testing.** No role changes, profile test writes, punches, reviews, expense edits, imports or syncs in production. Use an existing authorized session. Fresh login itself updates authentication bookkeeping and the current hook upserts profiles; get explicit permission for that normal behavior later, or report fresh-login verification as isolated-only.

| Area | Isolated synthetic-data tests | Production existing-data checks |
|---|---|---|
| Orders | Read/review/return/exclusion/undo | Read details/counts/statuses |
| SKU Mapping | Map/unmap/category resolution | Read mappings/category totals |
| Inventory | Movement/link/stock calculation | Read stock/history |
| Marketplace Settlement | Positive-only averages/mappings | Read filtered firm/SKU totals |
| Finance | Expense create/edit/delete/report | Read entries/summaries |
| Attendance | Synthetic punch/manual attendance | Read lists; never expose PINs |
| Staff | Roles/tasks/admin-only actions | Read authorized staff/tasks |

Run existing focused tests for routing, attendance, dashboard statistics, dispatch/date filters, inventory, SKU resolution, settlements, finance, returns and tasks, plus new admin-security tests. Run real concurrent-connection, rollback, deletion and privilege tests only on an explicitly isolated destination. A remix is not a populated/auth-configured clone. No tests have been executed during this planning review.

## F. Security test cases

**Before implementation:** capture owner/role baseline; inspect live function definitions, grants and dependencies using approved read-only queries; establish existing owner/staff behavior. Reproduce the zero-admin exploit only on an isolated copy.

**After implementation, on the isolated copy:**

1. Anonymous, no-role and reviewer callers cannot claim admin, insert roles, call successful role mutations, or create/edit/delete/truncate ownership.
2. Legacy claiming returns no promotion even with zero admin rows. Concurrent legacy claims never produce administrators.
3. Missing/conflicting ownership state denies role mutation; deleting admin rows does not reopen initialization.
4. Original owner demotion, role reassignment, role deletion, bulk deletion and role-table truncation fail.
5. Original owner authentication deletion fails through the cascading foreign key/role guard; non-owner account lifecycle behavior remains intentional and tested.
6. Authorized administrators can assign reviewer/admin or remove eligible non-owner access; no-role/reviewer callers cannot impersonate an actor.
7. Invalid target/role, insert failure and audit failure leave all original roles intact.
8. Concurrent role changes and concurrent caller demotion serialize, recheck authorization under the lock, and preserve the owner.
9. No-op/retried assignments preserve row identity where unchanged and do not cause delete/recreate owner behavior.
10. Owner and existing staff remain authenticated with unchanged access to business functions; signed-out protected pages still deny access.

Production acceptance: exact owner UUID/role preserved; setup permanently sealed; no public initializer; role RPC authorization and grants verified; business regression checks pass; no new application/runtime errors. Report tests not executed rather than treating source review as a pass.

### Secure owner recovery procedure

1. Independently verify the original owner and read the sealed UUID; distinguish lost credentials, missing role and missing authentication account. Never choose a replacement account by email.
2. If the account exists, recover its original mailbox/Google access or use a supported hosted password-reset process for the **same UUID**, with separately approved identity-verified account maintenance where necessary. No password-reset UI currently exists in the app; hosted recovery availability has not been verified here. If no supported recovery path exists, stop—not public claiming.
3. If only the admin row was lost through out-of-band damage, separately approve a privileged corrective migration that validates the existing sealed UUID/account and atomically repairs only that owner's role. Preserve the seal and reinstall/verify guards; no general recovery RPC or service bypass.
4. If the authentication account is absent, restore the original UUID through a verified supported recovery path. Daily restore is whole-database, in-place and loses later data—not automatic account-only recovery. If the original account cannot be recovered, stop and request a separately reviewed identity-verified transfer design; never silently change ownership.
5. Verify same-UUID owner access, staff roles and setup seal; audit without secrets, reset links or tokens. Recovery never reopens claiming.

### Exact recovery order without reopening claiming

1. Stop role-management actions; diagnose with reads while preserving the seal, disabled claim function and business data.
2. For code failure, release corrected code retaining removal of claiming and the atomic role RPC. Do not wholesale restore `5acac86`, whose Users action depends on now-denied direct writes.
3. For RPC/guard failure, apply a reviewed atomic corrective migration preserving the approved UUID, original owner row, setup lock and non-writing/non-public claim function. Failed corrections roll back; verify before resuming role changes.
4. If the first migration fails before commit, confirm no partial security state persisted and report the vulnerability as **not fixed**. Do not imply failed implementation is a secure rollback.
5. Full pre-security restore is last resort only: separately approve, export current state, reconcile post-snapshot data, establish a **verified complete block on app/Data API access and writes**, restore, immediately reapply reviewed protection to the restored schema, and test before reopening access. If that block and re-protection cannot be guaranteed, stop and do not use this procedure. No maintenance block is implemented here; a pre-security restore alone reintroduces the vulnerability.

## G. Remaining risks and boundaries

- A database superuser or operator able to disable triggers, alter schema or restore backups can bypass database protections. These controls protect application users and ordinary service API access, not a compromised hosting control plane.
- Compromise of the original owner's sign-in can still enable authorized admin actions. This fix does not add MFA or solve account recovery security.
- Losing owner credentials is not solved by reopening claiming. Recovery needs a separately approved identity-verified process.
- The proposed owner-auth-deletion guard must pass integration tests against the managed authentication delete path. If incompatible, stop and report the limitation rather than claim complete deletion protection.
- Narrowing service-role role writes can affect unknown external automation; inventory live dependencies before application. Existing source reveals no account-deletion function, but external control-plane paths are not established by source search.
- Full restore has not been tested here; shared preview/production means database changes affect both.
- Other audit findings (credentials, finance/payroll boundaries, attendance, dependencies, exports) remain out of scope and unresolved.

**Approval requested for this plan only. No implementation, account changes, SQL execution, migration or deployment will occur until explicit approval.**

## Atomicity investigation: evidence, isolated rehearsal and alternative

**Evidence:** [official migration contract](https://docs.lovable.dev/features/database#how-migrations-run), [failed-statement FAQ](https://docs.lovable.dev/features/database#does-a-failed-statement-undo-the-whole-migration), [timeout FAQ](https://docs.lovable.dev/features/database#does-a-timeout-mean-my-migration-was-not-applied), loaded migration-tool contract, local PostgreSQL migrator source, and [upstream Drizzle implementation](https://github.com/drizzle-team/drizzle-orm/blob/main/drizzle-orm/src/pg-core/dialect.ts). Upstream main is not proof of the hosted version. [PostgreSQL transaction semantics](https://www.postgresql.org/docs/current/tutorial-transactions.html) establish database rollback behavior, not which runner the platform uses.

**Partial outcomes:** transactional security statements and history-row INSERTs must commit together or roll back together under this documented path. Repository changes, generated types and database state are not a single distributed transaction; reconcile each after errors/timeouts. Migration infrastructure creation is outside the inspected library transaction. SQL editor multi-statement execution is explicitly not guaranteed atomic; do not substitute it.

**Isolated test procedure, only after separate permission:**

1. Establish an isolated managed draft/backend whose destination is explicitly reported by the tool. Verify it is not shared production before any write. Use synthetic business data and test authentication identities; preserve the production owner UUID as the production constant. A test owner fixture is not authorization to change production identity. For an exact restored-identity rehearsal, restore the already-downloaded export into a separately owned destination using the supported export/import workflow, with providers reconfigured and secrets kept out of logs. An external destination tests PostgreSQL behavior but does not by itself prove the managed runner.
2. Capture isolated owner/roles, schema and applied-history baseline. Check pending journal entries and destination before every migration call.
3. In a disposable atomicity probe, perform representative transactional table/function/grant changes and deliberately raise an uncaught exception at the end. Verify none of those objects/privileges or history rows persist; repository probe/journal cleanup must match the tool's failure contract. Do not execute this on production.
4. Restore the isolated baseline, apply the complete candidate successfully, verify exact expected objects, seal, owner row and history hash/timestamp. Test locks using simultaneous connections, current-role checks, fault injection during role insert/audit, legacy login, staff regression, and managed hard/soft account deletion.
5. Exercise corrective migration recovery and code compatibility in isolation, re-run security tests, and record concrete results. A local wrapped SQL test alone is insufficient to certify the managed tool. Stop if an isolated managed destination or safe account-delete facility is unavailable.

**Safer alternative if this contract fails testing or cannot be relied on:** with separate approval, first neutralize only `claim_first_admin()` in one transaction-compatible function-replacement statement returning false and performing no writes. This is a database-only containment step: it leaves existing owner/staff roles and role reads unchanged, so even zero admins cannot reopen claiming. Keep the legacy callable no-op briefly for compatibility, then remove the login call and revoke execution when tested. Do not use several SQL-editor statements or change owner records as containment. This does not finish owner-deletion protection or atomic role management; the complete fix remains blocked until a verified transactional execution path is available.

**Rollback verification limit:** transaction failure rollback is documented and supported by inspected source, not empirically demonstrated here. Post-commit recovery is a forward corrective migration preserving the sealed owner and disabled claiming, not a generic undo. No corrected migration payload or backup restore has been executed/tested, so no operational recovery procedure is labeled verified. Full pre-security restore remains prohibited without a verified complete access block and immediate re-protection. Never undo containment by reinstating the original claim body.