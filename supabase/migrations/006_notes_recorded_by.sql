-- Ajout non destructif : auteur de la saisie d'une note.
-- Permet de verrouiller une note saisie par un autre enseignant/directeur.
alter table public.notes
  add column if not exists recorded_by uuid;

create index if not exists idx_notes_recorded_by on public.notes (recorded_by);
