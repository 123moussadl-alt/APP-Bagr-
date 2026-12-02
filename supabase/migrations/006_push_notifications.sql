-- Additive migration for background Web Push + in-app notifications
-- Safe: creates new tables only; does not alter existing students/notes/classes/class_teachers/profiles data.

create extension if not exists pgcrypto;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text,
  school_id uuid references public.schools(id) on delete set null,
  subscription_json jsonb not null,
  endpoint text generated always as (coalesce(subscription_json->>'endpoint', '')) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create index if not exists idx_push_subscriptions_user_id on public.push_subscriptions(user_id);
create index if not exists idx_push_subscriptions_role on public.push_subscriptions(role);
create index if not exists idx_push_subscriptions_school_id on public.push_subscriptions(school_id);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid references auth.users(id) on delete cascade,
  recipient_role text,
  school_id uuid references public.schools(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  url text default '/',
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient_user on public.notifications(recipient_user_id, created_at desc);
create index if not exists idx_notifications_recipient_role on public.notifications(recipient_role, created_at desc);
create index if not exists idx_notifications_school on public.notifications(school_id, created_at desc);
create index if not exists idx_notifications_unread on public.notifications(recipient_user_id, read_at);

alter table public.push_subscriptions enable row level security;
alter table public.notifications enable row level security;

-- push_subscriptions: users manage their own subscriptions
drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid() = user_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (auth.uid() = user_id);

-- notifications: recipient can read/update own; admins/directors can read role-targeted notifications via role/school logic in app, but keep RLS simple and safe.
drop policy if exists "notifications_select_recipient" on public.notifications;
create policy "notifications_select_recipient" on public.notifications
  for select using (
    auth.uid() = recipient_user_id
    or (
      recipient_user_id is null and recipient_role is not null and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = recipient_role
          and (notifications.school_id is null or p.school_id = notifications.school_id or p.ecole_id = notifications.school_id)
      )
    )
  );

drop policy if exists "notifications_update_recipient" on public.notifications;
create policy "notifications_update_recipient" on public.notifications
  for update using (
    auth.uid() = recipient_user_id
    or (
      recipient_user_id is null and recipient_role is not null and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = recipient_role
          and (notifications.school_id is null or p.school_id = notifications.school_id or p.ecole_id = notifications.school_id)
      )
    )
  ) with check (
    auth.uid() = recipient_user_id
    or (
      recipient_user_id is null and recipient_role is not null and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = recipient_role
          and (notifications.school_id is null or p.school_id = notifications.school_id or p.ecole_id = notifications.school_id)
      )
    )
  );

-- Allow authenticated users to insert notifications (app-driven). Edge Function uses service role.
drop policy if exists "notifications_insert_authenticated" on public.notifications;
create policy "notifications_insert_authenticated" on public.notifications
  for insert to authenticated with check (true);
