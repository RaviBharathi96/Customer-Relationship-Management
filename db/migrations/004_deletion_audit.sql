-- Minimal event survives workspace deletion, without names or message content.
CREATE TABLE security_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor text NOT NULL,
 action text NOT NULL CHECK (action='workspace.deleted'),
 target_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_events_actor_idx ON security_events(actor,created_at DESC);
ALTER TABLE security_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY event_read ON security_events FOR SELECT USING (actor=public.kinlo_user_id());
CREATE POLICY event_insert ON security_events FOR INSERT WITH CHECK (actor=public.kinlo_user_id() AND public.kinlo_is_admin(target_id));
