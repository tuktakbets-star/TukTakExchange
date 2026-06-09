-- VIDEO SETTINGS & ADMIN SETTINGS DB FIXES
-- Run this script in your Supabase SQL Editor (https://supabase.com) if you suspect the admin_settings table is missing or has incorrect columns.

-- 1. Create 'admin_settings' table
CREATE TABLE IF NOT EXISTS public.admin_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key TEXT UNIQUE NOT NULL,
    value JSONB DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Seed initial keys if they do not exist
INSERT INTO public.admin_settings (key, value)
VALUES ('add_money_settings', '{"how_to_pay_video_url": "", "banks": [], "instructions": "", "systemType": "system1"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.admin_settings (key, value)
VALUES ('cash_in_settings', '{"how_to_pay_video_url": "", "banks": [], "instructions": ""}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;

-- 4. Drop old duplicate policies to prevent conflicts
DROP POLICY IF EXISTS "Public select all" ON public.admin_settings;
DROP POLICY IF EXISTS "Public insert all" ON public.admin_settings;
DROP POLICY IF EXISTS "Public update all" ON public.admin_settings;
DROP POLICY IF EXISTS "Public Read Settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Admin All Settings" ON public.admin_settings;

-- 5. Set up clean public access policies
CREATE POLICY "Public Read Settings" ON public.admin_settings 
    FOR SELECT USING (true);

CREATE POLICY "Admin All Settings" ON public.admin_settings 
    FOR ALL USING (true);

-- 6. Add to Realtime Publication if not already added
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND tablename = 'admin_settings'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_settings;
    END IF;
EXCEPTION WHEN others THEN 
    RAISE NOTICE 'Skipping publication setup';
END $$;
