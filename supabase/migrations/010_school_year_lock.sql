-- Verrouillage d'une année scolaire (lecture seule).
-- Une année verrouillée reste consultable et exportable ; les modifications
-- de notes, d'élèves et de présences sont bloquées côté application.
alter table public.annees_scolaires
  add column if not exists is_locked boolean default false;
