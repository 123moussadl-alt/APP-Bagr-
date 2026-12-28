-- ============================================================================
-- Cartes Scolaires CM2 : PV, Contact & Choix de modèle
-- ============================================================================

-- Colonnes élèves : PV, contact urgence, photo, coordonnées naissance
alter table public.students add column if not exists numero_pv text;
alter table public.students add column if not exists contact_urgence text;
alter table public.students add column if not exists photo_url text;
alter table public.students add column if not exists lieu_naissance text;
alter table public.students add column if not exists personne_prevenir_nom text;
alter table public.students add column if not exists personne_prevenir_tel text;

-- Choix de modèle de carte par école (Directeur/Super Admin)
-- Valeurs possibles : 'classique-bleu', 'faso-dan-fani' (par défaut), 'prestige-dore'
alter table public.schools add column if not exists carte_model text default 'faso-dan-fani';