-- Migration 008 — lås behörighetskolumner.
-- Tidigare kunde en inloggad användare uppdatera alla kolumner i sin egen
-- profil, även is_global_admin, role och org_id. Nu får appen bara ändra
-- de fält som formulären faktiskt använder. Allt annat går via
-- security definer-funktioner (skapa/gå med i firma, update_org_identity,
-- admin_*), som kontrollerar behörighet själva.
revoke update on public.profiles from anon, authenticated;
grant update (full_name, phone, email) on public.profiles to authenticated;
revoke update on public.organizations from anon, authenticated;
grant update (invite_code, details) on public.organizations to authenticated;
revoke insert on public.profiles from anon, authenticated;
revoke insert on public.organizations from anon, authenticated;
