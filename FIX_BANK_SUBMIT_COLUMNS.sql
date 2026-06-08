-- ====================================================================
-- FIX: SUBMIT PAYMENT DETAILS (TRANSACTIONS TABLE COLUMNS ADDITION)
-- ====================================================================
-- This SQL script adds all the missing admin banking and payment columns 
-- to the 'transactions' table in your Supabase database and refreshes the cache.
--
-- INSTRUCTIONS (কিভাবে ব্যবহার করবেন):
-- 1. Copy the entire code below. (নিচের সম্পূর্ণ কোডটি কপি করুন)
-- 2. Go to your Supabase Dashboard (https://supabase.com). (Supabase ড্যাশবোর্ডে যান)
-- 3. Click on "SQL Editor" in the left sidebar. (বাম দিকের SQL Editor-এ ক্লিক করুন)
-- 4. Click "+" to open a new SQL query. (নতুন কোয়েরি খুলতে "+" চাপুন)
-- 5. Paste the code and click "Run". (কোডটি পেস্ট করে "Run" বাটনে ক্লিক করুন)
-- ====================================================================

DO $$ 
BEGIN
    -- 1. Add admin banking columns if they do not exist
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_bank_name') THEN
        ALTER TABLE transactions ADD COLUMN admin_bank_name TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_account_holder') THEN
        ALTER TABLE transactions ADD COLUMN admin_account_holder TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_account_number') THEN
        ALTER TABLE transactions ADD COLUMN admin_account_number TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_transaction_message') THEN
        ALTER TABLE transactions ADD COLUMN admin_transaction_message TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_payment_qr') THEN
        ALTER TABLE transactions ADD COLUMN admin_payment_qr TEXT;
    END IF;

    -- 2. Add timestamp/info provided columns if they do not exist
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'payment_info_provided_at') THEN
        ALTER TABLE transactions ADD COLUMN payment_info_provided_at TIMESTAMP WITH TIME ZONE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_payment_info_submitted_at') THEN
        ALTER TABLE transactions ADD COLUMN admin_payment_info_submitted_at TIMESTAMP WITH TIME ZONE;
    END IF;

    -- 3. Add admin_proof column if it does not exist (for receipt upload verification)
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'admin_proof') THEN
        ALTER TABLE transactions ADD COLUMN admin_proof TEXT;
    END IF;
END $$;

-- ====================================================================
-- FORCE REFRESH SUPABASE SCHEMA CACHE (পোস্টগ্রেস ক্যাশ রিলোড করা)
-- ====================================================================
-- This tells Supabase PostgREST api to reload the tables and detect new columns immediately.
COMMENT ON TABLE transactions IS 'Transactions table for TukTak Exchange with active operator banking options - Updated June 2026';
NOTIFY pgrst, 'reload schema';
