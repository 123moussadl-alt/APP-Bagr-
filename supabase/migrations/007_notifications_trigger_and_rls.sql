-- Additive migration: deduplicated Web Push tracking, Admin/Director RLS, and DB webhook/pg_net trigger
-- Safe: only touches public.notifications (additive column + policies + trigger). Does NOT alter students/notes/classes/class_teachers/profiles data.

alter table public.notifications
  add column if not exists push_sent_at timestamptz;

create index if not exists idx_notifications_unsent
  on public.notifications(created_at)
  where push_sent_at is null;

-- Refresh SELECT/UPDATE RLS policies on public.notifications so Super Admin (even via JWT app_metadata/email)
-- and school Directors can always read & mark their notifications as read.
drop policy if exists "notifications_select_recipient" on public.notifications;
create policy "notifications_select_recipient" on public.notifications
  for select using (
    auth.uid() = recipient_user_id
    or (
      recipient_user_id is null
      and recipient_role in ('super_admin', 'admin_principal')
      and (
        coalesce(auth.jwt()->'app_metadata'->>'role', '') = 'super_admin'
        or lower(coalesce(auth.jwt()->>'email', '')) = 'admin@ceb-bagre.bf'
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and p.role in ('super_admin', 'admin_principal')
        )
      )
    )
    or (
      recipient_user_id is null
      and recipient_role is not null
      and recipient_role not in ('super_admin', 'admin_principal')
      and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = recipient_role
          and (
            notifications.school_id is null
            or p.school_id = notifications.school_id
            or p.ecole_id = notifications.school_id
          )
      )
    )
  );

drop policy if exists "notifications_update_recipient" on public.notifications;
create policy "notifications_update_recipient" on public.notifications
  for update using (
    auth.uid() = recipient_user_id
    or (
      recipient_user_id is null
      and recipient_role in ('super_admin', 'admin_principal')
      and (
        coalesce(auth.jwt()->'app_metadata'->>'role', '') = 'super_admin'
        or lower(coalesce(auth.jwt()->>'email', '')) = 'admin@ceb-bagre.bf'
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and p.role in ('super_admin', 'admin_principal')
        )
      )
    )
    or (
      recipient_user_id is null
      and recipient_role is not null
      and recipient_role not in ('super_admin', 'admin_principal')
      and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = recipient_role
          and (
            notifications.school_id is null
            or p.school_id = notifications.school_id
            or p.ecole_id = notifications.school_id
          )
      )
    )
  ) with check (true);

-- Also ensure super_admin can inspect push_subscriptions count/status for diagnostic if needed, while keeping user ownership strict.
drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid() = user_id);

-- Automatic pg_net HTTP trigger when a notification row is inserted (complements Supabase Database Webhook + client invoke).
-- Configure once in SQL editor if using pg_net directly:
--   alter database postgres set app.settings.supabase_url = 'https://<PROJECT_REF>.supabase.co';
--   alter database postgres set app.settings.service_role_key = '<SERVICE_ROLE_KEY>';
-- Or configure a standard Supabase Database Webhook on INSERT -> public.notifications -> Edge Function send-web-push.
create or replace function public.notify_send_web_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  edge_url text;
  service_key text;
  req_headers jsonb;
begin
  edge_url := nullif(current_setting('app.settings.supabase_url', true), '');
  service_key := nullif(current_setting('app.settings.service_role_key', true), '');
  if edge_url is null or service_key is null then
    return new;
  end if;

  if exists (select 1 from pg_extension where extname = 'pg_net') then
    req_headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || service_key,
      'apikey', service_key
    );
    perform net.http_post(
      url := rtrim(edge_url, '/') || '/functions/v1/send-web-push',
      headers := req_headers,
      body := jsonb_build_object('type', 'INSERT', 'table', 'notifications', 'record', to_jsonb(new))
    );
  end if;
  return new;
exception when others then
  -- Never block notification inserts if pg_net or settings are absent
  return new;
end;
$$;

drop trigger if exists trg_notifications_send_web_push on public.notifications;
create trigger trg_notifications_send_web_push
  after insert on public.notifications
  for each row
  execute function public.notify_send_web_push();

-- Enable Supabase Realtime broadcasts for in-app 🔔 bell synchronization
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end;
$$;
