CREATE TABLE public.mii_exchange_daily (report_date date PRIMARY KEY, captured_at timestamptz NOT NULL DEFAULT now(), cash jsonb NOT NULL DEFAULT '[]'::jsonb, positions jsonb NOT NULL DEFAULT '[]'::jsonb, indices jsonb NOT NULL DEFAULT '[]'::jsonb, sources jsonb NOT NULL DEFAULT '{}'::jsonb);
GRANT SELECT ON public.mii_exchange_daily TO anon, authenticated;
GRANT ALL ON public.mii_exchange_daily TO service_role;
ALTER TABLE public.mii_exchange_daily ENABLE ROW LEVEL SECURITY;
CREATE POLICY mii_exchange_public_read ON public.mii_exchange_daily FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY mii_exchange_server_write ON public.mii_exchange_daily FOR ALL TO service_role USING (true) WITH CHECK (true);