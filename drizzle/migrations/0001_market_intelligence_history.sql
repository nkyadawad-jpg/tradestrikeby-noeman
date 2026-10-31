CREATE TABLE public.mii_snapshots (owner_key text NOT NULL, snapshot_key text NOT NULL, captured_at timestamptz NOT NULL DEFAULT now(), snapshot jsonb NOT NULL, PRIMARY KEY (owner_key, snapshot_key));
GRANT ALL ON public.mii_snapshots TO service_role;
ALTER TABLE public.mii_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY mii_server_only ON public.mii_snapshots FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX mii_snapshots_owner_date ON public.mii_snapshots(owner_key, captured_at DESC);
CREATE TABLE public.mii_ai_access (owner_key text PRIMARY KEY, blocked_status integer NOT NULL, reason text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.mii_ai_access TO service_role;
ALTER TABLE public.mii_ai_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY mii_ai_server_only ON public.mii_ai_access FOR ALL TO service_role USING (true) WITH CHECK (true);