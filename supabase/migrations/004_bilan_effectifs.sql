-- ============================================================================
-- FICHE SYNTHÈSE / BILAN TRIMESTRIEL — effectifs saisis manuellement
-- Une ligne public.pai existe déjà par classe / trimestre.
-- Les colonnes restent NULL tant que l'utilisateur n'a rien saisi : les
-- effectifs sont alors calculés automatiquement depuis les élèves / notes.
-- ============================================================================

alter table public.pai
  add column if not exists effectif_debut_garcons integer,
  add column if not exists effectif_debut_filles integer,
  add column if not exists compose_garcons integer,
  add column if not exists compose_filles integer;
