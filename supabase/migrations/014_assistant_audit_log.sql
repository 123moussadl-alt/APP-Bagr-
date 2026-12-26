-- ============================================================================
-- LOT 3D — Journal d'audit persistant de l'assistant IA
-- Table: assistant_audit_log
-- Cette migration est FOURNIE mais NON APPLIQUEE a la production.
-- Appliquer uniquement apres validation explicite.
-- ============================================================================

create table if not exists public.assistant_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  role text,
  table_name text not null,
  operation text not null,
  target_ids text[] not null default '{}',
  before_summary jsonb,
  after_summary jsonb,
  status text not null,
  error_type text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_assistant_audit_log_user
  on public.assistant_audit_log(user_id);
create index if not exists idx_assistant_audit_log_table
  on public.assistant_audit_log(table_name);
create index if not exists idx_assistant_audit_log_status
  on public.assistant_audit_log(status);
create index if not exists idx_assistant_audit_log_created
  on public.assistant_audit_log(created_at desc);

alter table public.assistant_audit_log enable row level security;

-- Lecture : l'utilisateur voit ses propres journaux ; les administrateurs
-- voient tous les journaux (perimetre gerance).
drop policy if exists assistant_audit_log_select on public.assistant_audit_log;
create policy assistant_audit_log_select on public.assistant_audit_log
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('chef_ceb', 'super_admin', 'chef_personnel')
    )
  );

-- Insertion : uniquement pour l'utilisateur authentifie, au nom de lui-meme.
drop policy if exists assistant_audit_log_insert on public.assistant_audit_log;
create policy assistant_audit_log_insert on public.assistant_audit_log
  for insert to authenticated
  with check (user_id = auth.uid() or user_id is null);

-- Aucune politique UPDATE ni DELETE : modification et suppression interdites
-- par defaut (RLS). La trace est immuable.

-- Protection contre les ecritures directes non autorisees via service role
-- reste a la charge de l'application et des cles utilisees.