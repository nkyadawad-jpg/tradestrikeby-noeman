CREATE TABLE public.hhhl_history (
  owner_key text NOT NULL,
  setup_id text NOT NULL,
  snapshot jsonb NOT NULL,
  events jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_key, setup_id)
);
GRANT ALL ON public.hhhl_history TO service_role;
ALTER TABLE public.hhhl_history ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.hhhl_history IS 'Private Fyers-account strategy history. No browser role access; server verifies Fyers profile and scopes every operation to that verified account.';