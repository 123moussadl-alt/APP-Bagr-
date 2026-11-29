-- Cachet numérique circulaire bleu — configuration par profil (Directeur / Chef CEB)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS stamp_enabled boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS stamp_center_label text,
  ADD COLUMN IF NOT EXISTS stamp_top_text text;

-- La configuration reste également disponible en localStorage côté client :
-- l'application continue de fonctionner si ces colonnes ne sont pas encore créées.
