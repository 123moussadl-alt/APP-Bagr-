-- Cachet numérique circulaire : configuration légère (texte JSON) par profil.
-- Aucune image n'est stockée : uniquement les textes des arcs, le titre
-- central, l'état d'activation et la couleur d'encre.
--
-- La colonne est optionnelle : l'application conserve aussi la configuration
-- en localStorage et fonctionne si cette migration n'est pas appliquée.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS stamp_config text;
