-- The deletion ledger is written by the database, not by application callers.
DROP POLICY event_insert ON public.security_events;

CREATE FUNCTION public.kinlo_audit_workspace_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO public.security_events (actor, action, target_id)
  VALUES (
    coalesce(public.kinlo_user_id(), 'db-role:' || session_user::text),
    'workspace.deleted',
    OLD.id
  );
  RETURN OLD;
END
$$;
REVOKE EXECUTE ON FUNCTION public.kinlo_audit_workspace_deletion() FROM PUBLIC;

CREATE TRIGGER kinlo_workspace_deletion_audit
BEFORE DELETE ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION public.kinlo_audit_workspace_deletion();
