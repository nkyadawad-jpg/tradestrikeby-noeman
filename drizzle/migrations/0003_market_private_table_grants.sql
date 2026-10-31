REVOKE ALL ON TABLE public.mii_snapshots, public.mii_ai_access FROM anon, authenticated;
GRANT ALL ON TABLE public.mii_snapshots, public.mii_ai_access TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.mii_exchange_daily FROM anon, authenticated;
GRANT SELECT ON TABLE public.mii_exchange_daily TO anon, authenticated;
GRANT ALL ON TABLE public.mii_exchange_daily TO service_role;