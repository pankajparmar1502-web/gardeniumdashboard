CREATE OR REPLACE FUNCTION public.claim_first_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT false $$;
REVOKE ALL ON FUNCTION public.claim_first_admin() FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.claim_first_admin() IS 'DEPRECATED: disabled; admin already assigned. Grant roles via admin-only setUserRole.';