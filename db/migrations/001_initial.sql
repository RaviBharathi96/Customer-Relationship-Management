CREATE TABLE workspaces (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  ai_enabled boolean NOT NULL DEFAULT true,
  inactivity_days integer NOT NULL DEFAULT 30 CHECK (inactivity_days BETWEEN 1 AND 365),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE companies (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  industry text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Lead' CHECK (status IN ('Lead','Active customer','Inactive','Former customer')),
  owner text NOT NULL DEFAULT 'Unassigned',
  initials text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT 'lavender',
  tags text NOT NULL DEFAULT '',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id)
);
CREATE TABLE contacts (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  company_id text,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  email text NOT NULL CHECK (length(email) <= 320),
  title text NOT NULL DEFAULT '',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, company_id) REFERENCES companies(workspace_id, id)
);
CREATE TABLE timeline_items (
  workspace_id text NOT NULL,
  id text NOT NULL,
  company_id text NOT NULL,
  type text NOT NULL CHECK (type IN ('Note','Meeting','Email')),
  author text NOT NULL,
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 20000),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  analyzed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, company_id, id),
  FOREIGN KEY (workspace_id, company_id) REFERENCES companies(workspace_id, id) ON DELETE CASCADE
);
CREATE TABLE ai_suggestions (
  workspace_id text NOT NULL,
  id text NOT NULL,
  company_id text NOT NULL,
  source_id text NOT NULL,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 4000),
  confidence double precision NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_at timestamptz,
  reviewer text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, company_id, id),
  UNIQUE (workspace_id, source_id),
  FOREIGN KEY (workspace_id, company_id, source_id) REFERENCES timeline_items(workspace_id, company_id, id) ON DELETE CASCADE,
  CHECK ((status = 'pending' AND reviewed_at IS NULL AND reviewer IS NULL) OR
         (status <> 'pending' AND reviewed_at IS NOT NULL AND reviewer IS NOT NULL))
);
CREATE TABLE commitments (
  workspace_id text NOT NULL,
  id text NOT NULL,
  company_id text NOT NULL,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 4000),
  owner text NOT NULL DEFAULT 'Unassigned',
  due date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','canceled')),
  source_id text,
  suggestion_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, suggestion_id),
  FOREIGN KEY (workspace_id, company_id) REFERENCES companies(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, company_id, source_id) REFERENCES timeline_items(workspace_id, company_id, id),
  FOREIGN KEY (workspace_id, company_id, suggestion_id) REFERENCES ai_suggestions(workspace_id, company_id, id)
);
CREATE TABLE deals (
  workspace_id text NOT NULL,
  id text NOT NULL,
  company_id text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  value numeric(14,2) CHECK (value >= 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  stage text NOT NULL DEFAULT 'Lead' CHECK (stage IN ('Lead','Qualified','Proposal','Negotiation','Won','Lost')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, company_id) REFERENCES companies(workspace_id, id) ON DELETE CASCADE
);
CREATE TABLE goals (
  workspace_id text NOT NULL,
  id text NOT NULL,
  company_id text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Achieved','Paused','Canceled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, company_id) REFERENCES companies(workspace_id, id) ON DELETE CASCADE
);
CREATE TABLE audit_events (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  target_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX companies_search_idx ON companies(workspace_id, lower(name));
CREATE INDEX contacts_email_idx ON contacts(workspace_id, lower(email));
CREATE INDEX contacts_company_idx ON contacts(workspace_id, company_id);
CREATE INDEX timeline_company_date_idx ON timeline_items(workspace_id, company_id, occurred_at DESC);
CREATE INDEX timeline_search_idx ON timeline_items USING gin(to_tsvector('english', content));
CREATE INDEX suggestions_review_idx ON ai_suggestions(workspace_id, status, created_at);
CREATE INDEX commitments_due_idx ON commitments(workspace_id, status, due);
CREATE INDEX commitments_company_idx ON commitments(workspace_id, company_id);
CREATE INDEX deals_pipeline_idx ON deals(workspace_id, stage, company_id);
CREATE INDEX goals_company_idx ON goals(workspace_id, company_id);
CREATE INDEX audit_workspace_idx ON audit_events(workspace_id, created_at DESC);
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['workspaces','companies','contacts','timeline_items','ai_suggestions','commitments','deals','goals'] LOOP
    EXECUTE format('CREATE TRIGGER updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t);
  END LOOP;
END $$;
