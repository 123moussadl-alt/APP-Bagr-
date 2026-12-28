-- ============================================================================
-- Personne à prévenir sur la carte scolaire CM2
-- personne_prevenir_nom : nom de la personne à prévenir en cas de besoin
-- personne_prevenir_tel : contact téléphonique de cette personne
-- ============================================================================
alter table public.students add column if not exists personne_prevenir_nom text;
alter table public.students add column if not exists personne_prevenir_tel text;
