-- ============================================================================
-- PROPOSITION : colonne archived_from pour restaurer l'ancien statut
-- ============================================================================
-- Statut : PROPOSITION. A appliquer uniquement apres accord explicite.
--
-- Objectif : lors de l'archivage d'un eleve, conserver son statut precedent
-- (ex. 'Nouveau', 'Transfere') dans archived_from, pour que la restauration
-- remette ce statut au lieu de 'Nouveau' par defaut.
--
-- Application code (src/assistant/SchoolTools.js) tente d'ecrire/lire cette
-- colonne et retombe sur 'Nouveau' si elle est absente : l'application
-- continue de fonctionner sans cette migration, mais la restauration ne
-- retrouve pas l'ancien statut.
-- ============================================================================

alter table public.students
  add column if not exists archived_from text;

-- Optionnel : index pour retrouver rapidement les archives.
-- create index if not exists idx_students_archived on public.students (status) where status = 'A';