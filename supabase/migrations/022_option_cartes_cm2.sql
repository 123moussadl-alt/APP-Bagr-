-- ============================================================================
-- 022 — Option Pro « Cartes scolaires CM2 » : activation par école
-- ============================================================================
-- Script idempotent et NON DESTRUCTIF.
-- Tant que cartes_cm2_active n'est pas true, les cartes d'identité scolaires
-- CM2 s'affichent avec un filigrane « SPÉCIMEN • APERÇU NON ACTIVÉ » et
-- l'impression / l'export PDF sont verrouillés (Titulaire CM2 et Directeur).
-- Le Super Admin voit toujours les cartes nettes et peut basculer l'option
-- en 1 clic depuis son espace.
-- ============================================================================

alter table public.schools
  add column if not exists cartes_cm2_active boolean not null default false;

comment on column public.schools.cartes_cm2_active is
  'Option Pro Cartes scolaires CM2 : true = filigrane retiré et impression/export PDF débloqués pour l''école';
