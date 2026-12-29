-- ============================================================================
-- 023 — Forfait Accès École (activation globale d'une école)
-- ============================================================================
-- Script idempotent et NON DESTRUCTIF.
-- acces_ecole_active : true = toute l'école est payée/activée pour l'année
--   annee_acces_ecole. Les profils rattachés sont activés automatiquement et
--   les nouvelles inscriptions avec le Code École sont activées d'office.
-- cartes_cm2_active reste l'option Pro des Cartes scolaires CM2 (incluse dans
--   le pack ou activable plus tard séparément).
-- ============================================================================

alter table public.schools
  add column if not exists acces_ecole_active boolean not null default false;

alter table public.schools
  add column if not exists annee_acces_ecole text;

comment on column public.schools.acces_ecole_active is
  'Forfait Accès École : true = accès payé pour toute l''école (profils activés automatiquement)';

comment on column public.schools.annee_acces_ecole is
  'Année scolaire couverte par le Forfait Accès École (ex. 2026-2027)';
