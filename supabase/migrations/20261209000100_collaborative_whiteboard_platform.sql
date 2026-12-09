-- ============================================================================
-- SYNAPTYL Real-Time Collaborative Whiteboard Platform
-- Complete PostgreSQL Schema, Transactions, RLS Policies, Realtime & Storage
-- Covers all 13 core tables:
--   1. profiles (extends existing public.profiles safely)
--   2. rooms
--   3. room_members
--   4. room_invitations
--   5. whiteboard_pages
--   6. whiteboard_objects
--   7. drawing_operations
--   8. room_sessions
--   9. room_permissions
--  10. whiteboard_versions
--  11. uploaded_files
--  12. notifications
--  13. activity_logs
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. PROFILES (create if fresh DB, or extend existing SYNAPTYL profiles table)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text not null default 'User',
  email text,
  avatar_url text,
  bio text not null default '',
  email_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists email_verified boolean not null default false;
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- 2. ROOMS
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  room_code text not null unique check (room_code ~ '^[A-Z0-9-]{6,20}$'),
  name text not null check (char_length(trim(name)) between 1 and 140),
  description text not null default '',
  subject_category text not null default 'General',
  room_type text not null default 'code' check (room_type in ('private', 'code', 'public')),
  default_permission text not null default 'draw' check (default_permission in ('view', 'draw', 'full')),
  editing_enabled boolean not null default true,
  guest_access_enabled boolean not null default true,
  is_locked boolean not null default false,
  is_closed boolean not null default false,
  auto_save_history boolean not null default true,
  password_hash text,
  expires_at timestamptz,
  last_activity_at timestamptz not null default now(),
  last_saved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rooms_owner on public.rooms(owner_id, last_activity_at desc);
create index if not exists idx_rooms_code on public.rooms(room_code);
create index if not exists idx_rooms_public on public.rooms(room_type, is_closed) where room_type = 'public';

-- 3. ROOM MEMBERS
create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  guest_token text,
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  cursor_color text not null default '#4338ca',
  role text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
  is_guest boolean not null default false,
  is_removed boolean not null default false,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint room_members_identity_chk check (user_id is not null or guest_token is not null),
  constraint room_members_unique_user unique (room_id, user_id)
);

create index if not exists idx_room_members_room on public.room_members(room_id, is_removed);
create index if not exists idx_room_members_user on public.room_members(user_id, last_seen_at desc);

-- 4. ROOM INVITATIONS
create table if not exists public.room_invitations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  invite_code text not null unique,
  invited_email text,
  granted_permission text not null default 'draw' check (granted_permission in ('view', 'draw', 'full')),
  max_uses integer check (max_uses is null or max_uses > 0),
  use_count integer not null default 0 check (use_count >= 0),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_room_invitations_room on public.room_invitations(room_id);
create index if not exists idx_room_invitations_code on public.room_invitations(invite_code);

-- 5. WHITEBOARD PAGES
create table if not exists public.whiteboard_pages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  title text not null default 'Page 1' check (char_length(trim(title)) between 1 and 100),
  page_order integer not null default 0 check (page_order >= 0),
  background_color text not null default '#ffffff',
  background_style text not null default 'grid' check (background_style in ('plain', 'grid', 'dots', 'ruled', 'coordinate')),
  snapshot_json jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wb_pages_room_order on public.whiteboard_pages(room_id, page_order);

-- 6. WHITEBOARD OBJECTS
create table if not exists public.whiteboard_objects (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  page_id uuid not null references public.whiteboard_pages(id) on delete cascade,
  object_type text not null check (object_type in (
    'pen', 'pencil', 'highlighter', 'line', 'arrow', 'rectangle', 'circle',
    'triangle', 'text', 'sticky', 'image', 'equation', 'graph',
    'coordinate_plane', 'number_line', 'geometry'
  )),
  z_index integer not null default 0,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wb_objects_page on public.whiteboard_objects(page_id, is_deleted, z_index);
create index if not exists idx_wb_objects_room on public.whiteboard_objects(room_id, updated_at desc);

-- 7. DRAWING OPERATIONS (event log for conflict-safe ordering & undo/redo replay)
create table if not exists public.drawing_operations (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  page_id uuid not null references public.whiteboard_pages(id) on delete cascade,
  object_id uuid,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default 'Participant',
  op_type text not null check (op_type in ('create', 'update', 'delete', 'clear', 'restore')),
  op_payload jsonb not null default '{}'::jsonb,
  client_op_id text not null,
  created_at timestamptz not null default now(),
  constraint drawing_ops_idempotency unique (room_id, client_op_id)
);

create index if not exists idx_drawing_ops_room_seq on public.drawing_operations(room_id, id desc);
create index if not exists idx_drawing_ops_page_seq on public.drawing_operations(page_id, id desc);

-- 8. ROOM SESSIONS
create table if not exists public.room_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  started_by uuid references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  peak_participants integer not null default 1 check (peak_participants >= 1),
  total_operations integer not null default 0 check (total_operations >= 0)
);

create index if not exists idx_room_sessions_room on public.room_sessions(room_id, started_at desc);

-- 9. ROOM PERMISSIONS
create table if not exists public.room_permissions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid not null references public.room_members(id) on delete cascade,
  can_view boolean not null default true,
  can_draw boolean not null default true,
  can_upload boolean not null default true,
  can_manage_pages boolean not null default false,
  can_clear_canvas boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint room_permissions_member_unique unique (room_id, member_id)
);

-- 10. WHITEBOARD VERSIONS (periodic & manual snapshots for instant restore)
create table if not exists public.whiteboard_versions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  label text not null default 'Autosave Snapshot',
  snapshot_data jsonb not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint wb_versions_unique_num unique (room_id, version_number)
);

create index if not exists idx_wb_versions_room on public.whiteboard_versions(room_id, version_number desc);

-- 11. UPLOADED FILES
create table if not exists public.uploaded_files (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  page_id uuid references public.whiteboard_pages(id) on delete set null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  file_name text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
  byte_size integer not null check (byte_size > 0 and byte_size <= 10485760),
  storage_path text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_uploaded_files_room on public.uploaded_files(room_id, created_at desc);

-- 12. NOTIFICATIONS
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete cascade,
  kind text not null default 'info' check (kind in ('invite', 'join', 'permission', 'room_update', 'version', 'info')),
  title text not null,
  body text not null default '',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications(user_id, is_read, created_at desc);

-- 13. ACTIVITY LOGS
create table if not exists public.activity_logs (
  id bigserial primary key,
  room_id uuid references public.rooms(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default 'System',
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_room on public.activity_logs(room_id, created_at desc);
create index if not exists idx_activity_logs_user on public.activity_logs(user_id, created_at desc);

-- ============================================================================
-- HELPER FUNCTIONS & TRANSACTIONAL ROOM CREATION RPC
-- ============================================================================

create or replace function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rooms r
    where r.id = p_room_id
      and (
        r.owner_id = auth.uid()
        or r.room_type = 'public'
        or exists (
          select 1 from public.room_members m
          where m.room_id = r.id
            and m.user_id = auth.uid()
            and m.is_removed = false
        )
      )
  );
$$;

create or replace function public.can_edit_room(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rooms r
    where r.id = p_room_id
      and r.is_closed = false
      and (r.expires_at is null or r.expires_at > now())
      and (
        r.owner_id = auth.uid()
        or (
          r.is_locked = false
          and r.editing_enabled = true
          and exists (
            select 1 from public.room_members m
            where m.room_id = r.id
              and m.user_id = auth.uid()
              and m.is_removed = false
              and m.role in ('owner', 'editor')
          )
        )
      )
  );
$$;

create or replace function public.create_whiteboard_room_tx(
  p_name text,
  p_description text default '',
  p_subject_category text default 'Mathematics',
  p_room_type text default 'code',
  p_default_permission text default 'draw',
  p_editing_enabled boolean default true,
  p_guest_access_enabled boolean default true,
  p_auto_save_history boolean default true,
  p_password text default null,
  p_expires_at timestamptz default null
)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prefix text;
  v_code text;
  v_room public.rooms;
  v_member_id uuid;
  v_display text;
begin
  if v_uid is null then
    raise exception 'Authentication required to create a whiteboard room.';
  end if;

  select coalesce(display_name, 'Host') into v_display from public.profiles where id = v_uid;
  v_prefix := upper(regexp_replace(left(coalesce(p_subject_category, 'SYNC'), 4), '[^A-Z]', '', 'g'));
  if char_length(v_prefix) < 3 then v_prefix := 'SYNC'; end if;

  loop
    v_code := v_prefix || '-' || upper(substring(encode(gen_random_bytes(4), 'hex') from 1 for 6));
    exit when not exists (select 1 from public.rooms where room_code = v_code);
  end loop;

  insert into public.rooms (
    owner_id, room_code, name, description, subject_category, room_type,
    default_permission, editing_enabled, guest_access_enabled, auto_save_history,
    password_hash, expires_at
  )
  values (
    v_uid, v_code, trim(p_name), coalesce(p_description, ''), coalesce(p_subject_category, 'General'),
    p_room_type, p_default_permission, p_editing_enabled, p_guest_access_enabled, p_auto_save_history,
    case when p_password is not null and trim(p_password) <> '' then crypt(trim(p_password), gen_salt('bf')) else null end,
    p_expires_at
  )
  returning * into v_room;

  insert into public.room_members (room_id, user_id, display_name, role, is_guest)
  values (v_room.id, v_uid, coalesce(v_display, 'Host'), 'owner', false)
  returning id into v_member_id;

  insert into public.room_permissions (room_id, member_id, can_view, can_draw, can_upload, can_manage_pages, can_clear_canvas, updated_by)
  values (v_room.id, v_member_id, true, true, true, true, true, v_uid);

  insert into public.whiteboard_pages (room_id, title, page_order, background_color, background_style, created_by)
  values (v_room.id, 'Page 1', 0, '#ffffff', 'grid', v_uid);

  insert into public.room_sessions (room_id, started_by)
  values (v_room.id, v_uid);

  insert into public.activity_logs (room_id, user_id, actor_name, action, metadata)
  values (v_room.id, v_uid, coalesce(v_display, 'Host'), 'room_created', jsonb_build_object('room_code', v_code, 'name', v_room.name));

  return v_room;
end;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_invitations enable row level security;
alter table public.whiteboard_pages enable row level security;
alter table public.whiteboard_objects enable row level security;
alter table public.drawing_operations enable row level security;
alter table public.room_sessions enable row level security;
alter table public.room_permissions enable row level security;
alter table public.whiteboard_versions enable row level security;
alter table public.uploaded_files enable row level security;
alter table public.notifications enable row level security;
alter table public.activity_logs enable row level security;

-- Rooms policies
drop policy if exists rooms_select_policy on public.rooms;
create policy rooms_select_policy on public.rooms for select
  using (owner_id = auth.uid() or room_type in ('public', 'code') or public.is_room_member(id));

drop policy if exists rooms_insert_policy on public.rooms;
create policy rooms_insert_policy on public.rooms for insert
  with check (owner_id = auth.uid());

drop policy if exists rooms_update_owner_policy on public.rooms;
create policy rooms_update_owner_policy on public.rooms for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists rooms_delete_owner_policy on public.rooms;
create policy rooms_delete_owner_policy on public.rooms for delete
  using (owner_id = auth.uid());

-- Room members policies
drop policy if exists room_members_select on public.room_members;
create policy room_members_select on public.room_members for select
  using (public.is_room_member(room_id));

drop policy if exists room_members_manage_owner on public.room_members;
create policy room_members_manage_owner on public.room_members for all
  using (exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid()));

-- Whiteboard pages, objects, operations, versions, files
drop policy if exists wb_pages_select on public.whiteboard_pages;
create policy wb_pages_select on public.whiteboard_pages for select using (public.is_room_member(room_id));

drop policy if exists wb_pages_write on public.whiteboard_pages;
create policy wb_pages_write on public.whiteboard_pages for all
  using (public.can_edit_room(room_id)) with check (public.can_edit_room(room_id));

drop policy if exists wb_objects_select on public.whiteboard_objects;
create policy wb_objects_select on public.whiteboard_objects for select using (public.is_room_member(room_id));

drop policy if exists wb_objects_write on public.whiteboard_objects;
create policy wb_objects_write on public.whiteboard_objects for all
  using (public.can_edit_room(room_id)) with check (public.can_edit_room(room_id));

drop policy if exists drawing_ops_select on public.drawing_operations;
create policy drawing_ops_select on public.drawing_operations for select using (public.is_room_member(room_id));

drop policy if exists drawing_ops_insert on public.drawing_operations;
create policy drawing_ops_insert on public.drawing_operations for insert
  with check (public.can_edit_room(room_id));

drop policy if exists wb_versions_select on public.whiteboard_versions;
create policy wb_versions_select on public.whiteboard_versions for select using (public.is_room_member(room_id));

drop policy if exists wb_versions_insert on public.whiteboard_versions;
create policy wb_versions_insert on public.whiteboard_versions for insert
  with check (public.can_edit_room(room_id));

drop policy if exists uploaded_files_select on public.uploaded_files;
create policy uploaded_files_select on public.uploaded_files for select using (public.is_room_member(room_id));

drop policy if exists uploaded_files_insert on public.uploaded_files;
create policy uploaded_files_insert on public.uploaded_files for insert
  with check (public.can_edit_room(room_id));

-- Notifications & Activity logs
drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists activity_logs_select on public.activity_logs;
create policy activity_logs_select on public.activity_logs for select
  using (user_id = auth.uid() or (room_id is not null and public.is_room_member(room_id)));

-- ============================================================================
-- SUPABASE REALTIME PUBLICATION & STORAGE BUCKET CONFIGURATION
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.rooms';
    execute 'alter publication supabase_realtime add table public.room_members';
    execute 'alter publication supabase_realtime add table public.whiteboard_pages';
    execute 'alter publication supabase_realtime add table public.whiteboard_objects';
    execute 'alter publication supabase_realtime add table public.drawing_operations';
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
exception when duplicate_object then
  null;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'whiteboard-uploads',
  'whiteboard-uploads',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'application/pdf']
)
on conflict (id) do nothing;
