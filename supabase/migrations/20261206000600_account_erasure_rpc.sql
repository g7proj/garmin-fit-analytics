-- Forward-only migration: Atomic Right to Erasure RPC for authenticated tenants
-- Zero service_role usage in request handlers; strictly bound to auth.uid().

CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    caller_uid UUID;
    deleted_id UUID;
BEGIN
    caller_uid := auth.uid();
    IF caller_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to delete account';
    END IF;

    -- Preserve invitation_tokens chk_invitation_redemption_pair while keeping redeemed tokens unusable
    UPDATE public.invitation_tokens
    SET redeemed_by_user_id = NULL,
        redeemed_at = NULL,
        expires_at = LEAST(expires_at, now() - interval '1 second')
    WHERE redeemed_by_user_id = caller_uid;

    DELETE FROM auth.users
    WHERE id = caller_uid
    RETURNING id INTO deleted_id;

    RETURN deleted_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

COMMENT ON FUNCTION public.delete_own_account() IS
  'Atomically erases the authenticated caller from auth.users (cascading all tenant health, workout, and biometric tables) under strict auth.uid() enforcement.';
