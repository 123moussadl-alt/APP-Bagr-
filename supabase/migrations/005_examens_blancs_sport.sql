-- ============================================================================
-- EXAMENS BLANCS — Épreuve de Sport (EPS), classes CM1 / CM2 uniquement.
-- La note /10 est calculée et injectée dans la colonne Sport / EPS ; seules
-- les performances brutes (vitesse en s, saut en m) sont persistées ici.
-- ============================================================================

create table if not exists public.notes_sport_examens_blancs (
  id uuid primary key default gen_random_uuid(),
  exam_blanc_id uuid references public.exam_blancs(id) on delete cascade,
  eleve_id uuid references public.students(id) on delete cascade,
  vitesse numeric,
  saut numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(exam_blanc_id, eleve_id)
);

alter table public.students
  add column if not exists age integer;
