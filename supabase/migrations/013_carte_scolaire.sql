-- ============================================================================
-- CARTE D'IDENTITÉ SCOLAIRE (CM2) — colonnes élèves optionnelles
-- photo_url : photo portrait 150x180 JPEG compressée (< 15 Ko, data URL)
-- numero_pv : numéro du procès-verbal / liste d'examen
-- contact_urgence : personne à prévenir (« Nom — Téléphone »)
-- ============================================================================
alter table public.students add column if not exists photo_url text;
alter table public.students add column if not exists numero_pv text;
alter table public.students add column if not exists contact_urgence text;
alter table public.students add column if not exists lieu_naissance text;
