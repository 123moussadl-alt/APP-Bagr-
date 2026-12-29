-- ============================================================================
-- 024 — Signature tactile de l'élève (titulaire de la carte scolaire CM2)
-- ============================================================================
-- Script idempotent et NON DESTRUCTIF.
-- signature_eleve : signature manuscrite de l'élève (data URL PNG, pavé tactile
--   du formulaire de préparation de la carte).
-- ============================================================================

alter table public.students add column if not exists signature_eleve text;

comment on column public.students.signature_eleve is
  'Signature tactile de l''élève (data URL PNG) pour la Carte d''Identité Scolaire CM2';
