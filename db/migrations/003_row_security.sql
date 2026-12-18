-- The migration owner remains privileged. Web runtime/auth logins must NOT own
-- tables, inherit the owner role, or have SUPERUSER/BYPASSRLS/CREATEROLE rights.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE FUNCTION public.kinlo_user_id() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('kinlo.user_id', true), '')
$$;
CREATE FUNCTION public.kinlo_workspace_id() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('kinlo.workspace_id', true), '')
$$;
CREATE FUNCTION public.kinlo_role(target text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT role FROM public.memberships WHERE workspace_id=target AND user_id=public.kinlo_user_id()
$$;
CREATE FUNCTION public.kinlo_can_read(target text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT target=public.kinlo_workspace_id() AND public.kinlo_role(target) IS NOT NULL
$$;
CREATE FUNCTION public.kinlo_can_write(target text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT target=public.kinlo_workspace_id() AND public.kinlo_role(target) IN ('admin','member')
$$;
CREATE FUNCTION public.kinlo_is_admin(target text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT target=public.kinlo_workspace_id() AND public.kinlo_role(target)='admin'
$$;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_read ON workspaces FOR SELECT USING (public.kinlo_role(id) IS NOT NULL);
CREATE POLICY workspace_update ON workspaces FOR UPDATE USING (public.kinlo_is_admin(id)) WITH CHECK (public.kinlo_is_admin(id));
CREATE POLICY workspace_delete ON workspaces FOR DELETE USING (public.kinlo_is_admin(id));
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_read ON memberships FOR SELECT USING (user_id=public.kinlo_user_id() OR public.kinlo_is_admin(workspace_id));
-- Membership INSERT/UPDATE/DELETE is only available through the audited routines below.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['companies','contacts','timeline_items','goals','commitments','deals','ai_suggestions'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING (public.kinlo_can_read(workspace_id))',t);
    EXECUTE format('CREATE POLICY tenant_insert ON public.%I FOR INSERT WITH CHECK (public.kinlo_can_write(workspace_id))',t);
    EXECUTE format('CREATE POLICY tenant_update ON public.%I FOR UPDATE USING (public.kinlo_can_write(workspace_id)) WITH CHECK (public.kinlo_can_write(workspace_id))',t);
    -- No runtime DELETE policy. Archival preserves conversation history.
  END LOOP;
END $$;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY invite_read ON invitations FOR SELECT USING (public.kinlo_is_admin(workspace_id));
CREATE POLICY invite_insert ON invitations FOR INSERT WITH CHECK (public.kinlo_is_admin(workspace_id) AND invited_by=public.kinlo_user_id());
CREATE POLICY invite_update ON invitations FOR UPDATE USING (public.kinlo_is_admin(workspace_id)) WITH CHECK (public.kinlo_is_admin(workspace_id));
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read ON audit_events FOR SELECT USING (public.kinlo_is_admin(workspace_id));
CREATE POLICY audit_insert ON audit_events FOR INSERT WITH CHECK (public.kinlo_can_read(workspace_id) AND actor=public.kinlo_user_id());
ALTER TABLE app_rate_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY rate_read ON app_rate_limits FOR SELECT USING (split_part(key,':',1)=public.kinlo_user_id());
CREATE POLICY rate_insert ON app_rate_limits FOR INSERT WITH CHECK (split_part(key,':',1)=public.kinlo_user_id());
CREATE POLICY rate_update ON app_rate_limits FOR UPDATE USING (split_part(key,':',1)=public.kinlo_user_id()) WITH CHECK (split_part(key,':',1)=public.kinlo_user_id());

-- Explicitly scoped identity metadata. Runtime cannot read auth_users/accounts,
-- password hashes, session tokens, or verification secrets directly.
CREATE FUNCTION public.kinlo_members(target text) RETURNS TABLE(id text,name text,email text,role text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT coalesce(public.kinlo_is_admin(target),false) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT u.id,u.name,u.email,m.role FROM public.memberships m JOIN public.auth_users u ON u.id=m.user_id WHERE m.workspace_id=target ORDER BY m.created_at,m.user_id;
END $$;
CREATE FUNCTION public.kinlo_create_workspace(target text, label text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor text:=public.kinlo_user_id();
BEGIN
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.auth_users WHERE id=actor) OR length(btrim(label)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  INSERT INTO public.workspaces(id,name) VALUES(target,btrim(label));
  INSERT INTO public.memberships(workspace_id,user_id,role) VALUES(target,actor,'admin');
  INSERT INTO public.audit_events(workspace_id,actor,action,target_id) VALUES(target,actor,'workspace.created',target);
END $$;
CREATE FUNCTION public.kinlo_change_member(target text, subject text, next_role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE old_role text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('membership:'||target,0));
  IF NOT coalesce(public.kinlo_is_admin(target),false) OR next_role NOT IN ('admin','member','viewer','remove') THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  SELECT role INTO old_role FROM public.memberships WHERE workspace_id=target AND user_id=subject;
  IF old_role IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  IF old_role='admin' AND next_role<>'admin' AND (SELECT count(*) FROM public.memberships WHERE workspace_id=target AND role='admin')<=1 THEN
    RAISE EXCEPTION 'A workspace must retain at least one administrator.' USING ERRCODE='P0001';
  END IF;
  IF next_role='remove' THEN DELETE FROM public.memberships WHERE workspace_id=target AND user_id=subject;
  ELSE UPDATE public.memberships SET role=next_role WHERE workspace_id=target AND user_id=subject; END IF;
  INSERT INTO public.audit_events(workspace_id,actor,action,target_id) VALUES(target,public.kinlo_user_id(),'membership.'||CASE WHEN next_role='remove' THEN 'removed' ELSE 'role.'||next_role END,subject);
END $$;
CREATE FUNCTION public.kinlo_accept_invitation(digest text, allow_unverified boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE candidate text; invite public.invitations%ROWTYPE; account public.auth_users%ROWTYPE;
BEGIN
  SELECT workspace_id INTO candidate FROM public.invitations WHERE token_hash=digest;
  IF candidate IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('membership:'||candidate,0));
  SELECT * INTO invite FROM public.invitations WHERE token_hash=digest FOR UPDATE;
  SELECT * INTO account FROM public.auth_users WHERE id=public.kinlo_user_id();
  IF account.id IS NULL OR lower(account.email)<>invite.email OR (NOT account."emailVerified" AND NOT allow_unverified) OR invite.accepted_at IS NOT NULL OR invite.revoked_at IS NOT NULL OR invite.expires_at<=now() THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.memberships(workspace_id,user_id,role) VALUES(invite.workspace_id,account.id,invite.role) ON CONFLICT DO NOTHING;
  UPDATE public.invitations SET accepted_at=now() WHERE id=invite.id;
  INSERT INTO public.audit_events(workspace_id,actor,action,target_id) VALUES(invite.workspace_id,account.id,'invitation.accepted',invite.id);
  RETURN invite.workspace_id;
END $$;
REVOKE ALL ON FUNCTION public.kinlo_role(text), public.kinlo_user_id(), public.kinlo_workspace_id(), public.kinlo_can_read(text), public.kinlo_can_write(text), public.kinlo_is_admin(text), public.kinlo_members(text), public.kinlo_create_workspace(text,text), public.kinlo_change_member(text,text,text), public.kinlo_accept_invitation(text,boolean) FROM PUBLIC;
