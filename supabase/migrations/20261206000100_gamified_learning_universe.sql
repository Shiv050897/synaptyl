-- SYNAPTYL Game-Based Learning Engine Migration
-- Safely extends existing K-12 learning tables without modifying or dropping existing records.
-- Hierarchy: Grade (school_classes) -> Subject -> World -> Chapter -> Topic -> Mission -> Level -> Worksheet -> Questions

-- 1) Extend roles safely to support teachers alongside admins
alter table private.user_roles
  drop constraint if exists user_roles_role_check;
alter table private.user_roles
  add constraint user_roles_role_check check (role in ('admin', 'teacher'));

create or replace function private.is_teacher()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from private.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role in ('teacher', 'admin')
  );
$$;
revoke all on function private.is_teacher() from public, anon;
grant execute on function private.is_teacher() to authenticated;

create or replace function public.current_user_is_teacher()
returns boolean language sql stable security definer set search_path = ''
as $$ select private.is_teacher(); $$;
revoke all on function public.current_user_is_teacher() from public, anon;
grant execute on function public.current_user_is_teacher() to authenticated;

-- Teacher scoping: teachers only manage their assigned classes & student groups
create table if not exists public.teacher_class_assignments (
  teacher_id uuid not null references auth.users(id) on delete cascade,
  school_class_id uuid not null references public.school_classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (teacher_id, school_class_id)
);

create table if not exists public.student_groups (
  id uuid primary key default gen_random_uuid(),
  school_class_id uuid not null references public.school_classes(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.student_group_members (
  group_id uuid not null references public.student_groups(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, student_id)
);

create or replace function private.teacher_can_manage_class(p_class_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1 from public.teacher_class_assignments tca
    where tca.teacher_id = (select auth.uid()) and tca.school_class_id = p_class_id
  );
$$;
revoke all on function private.teacher_can_manage_class(uuid) from public, anon;
grant execute on function private.teacher_can_manage_class(uuid) to authenticated;

-- 2) Worlds & Chapters (extending existing Grade -> Subject -> Topic hierarchy)
create table if not exists public.worlds (
  id uuid primary key default gen_random_uuid(),
  school_class_id uuid not null references public.school_classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  slug text not null,
  name text not null,
  tagline text not null default '',
  description text not null default '',
  theme_key text not null default 'numerica' check (theme_key in ('numerica', 'aether', 'lexicon', 'chronicle', 'foundry')),
  artwork_key text not null default 'numerica',
  accent_color text not null default '#4338ca',
  unlock_order smallint not null default 1,
  required_xp integer not null default 0 check (required_xp >= 0),
  required_world_id uuid references public.worlds(id) on delete set null,
  is_published boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subject_id, slug)
);
create index if not exists worlds_class_subject_idx on public.worlds(school_class_id, subject_id);

create table if not exists public.chapters (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  name text not null,
  slug text not null,
  description text,
  display_order smallint not null default 1,
  created_at timestamptz not null default now(),
  unique (world_id, slug)
);

-- Link existing topics to chapters safely without breaking existing rows
alter table public.topics
  add column if not exists chapter_id uuid references public.chapters(id) on delete set null;

-- 3) Missions, Levels, Worksheets & Worksheet Questions
create table if not exists public.achievement_definitions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text not null,
  category text not null check (category in (
    'first_mission', 'accuracy', 'perfect_score', 'consistency',
    'revision', 'mastery', 'improvement', 'boss_battle'
  )),
  badge_icon text not null default 'trophy',
  tier text not null default 'bronze' check (tier in ('bronze', 'silver', 'gold', 'mythic')),
  xp_reward integer not null default 50 check (xp_reward >= 0),
  points_reward integer not null default 25 check (points_reward >= 0),
  trigger_config jsonb not null default '{}'::jsonb,
  is_repeatable boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds(id) on delete cascade,
  chapter_id uuid references public.chapters(id) on delete set null,
  topic_id uuid not null references public.topics(id) on delete restrict,
  slug text not null,
  title text not null,
  description text not null default '',
  mission_type text not null default 'standard'
    check (mission_type in ('standard', 'boss_battle', 'revision', 'daily_quest', 'weekly_challenge')),
  difficulty_tier text not null default 'beginner'
    check (difficulty_tier in ('beginner', 'intermediate', 'advanced', 'boss')),
  map_x smallint not null default 20 check (map_x between 0 and 100),
  map_y smallint not null default 50 check (map_y between 0 and 100),
  sort_order smallint not null default 1,
  xp_bonus integer not null default 100 check (xp_bonus >= 0),
  badge_definition_id uuid references public.achievement_definitions(id) on delete set null,
  required_mission_id uuid references public.missions(id) on delete set null,
  is_published boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (world_id, slug)
);
create index if not exists missions_world_order_idx on public.missions(world_id, sort_order);

create table if not exists public.mission_assignments (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  school_class_id uuid references public.school_classes(id) on delete cascade,
  group_id uuid references public.student_groups(id) on delete cascade,
  student_id uuid references auth.users(id) on delete cascade,
  available_from timestamptz not null default now(),
  due_at timestamptz,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint mission_assignments_target_check check (
    school_class_id is not null or group_id is not null or student_id is not null
  )
);

create table if not exists public.mission_levels (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  level_number smallint not null check (level_number >= 1),
  title text not null,
  difficulty_tier text not null default 'beginner'
    check (difficulty_tier in ('beginner', 'intermediate', 'advanced', 'boss')),
  passing_percentage numeric(5,2) not null default 70 check (passing_percentage between 0 and 100),
  min_questions_attempted integer not null default 3 check (min_questions_attempted >= 1),
  required_accuracy numeric(5,2) not null default 70 check (required_accuracy between 0 and 100),
  require_previous_level boolean not null default true,
  previous_level_id uuid references public.mission_levels(id) on delete set null,
  max_retries integer check (max_retries is null or max_retries >= 1),
  xp_reward integer not null default 75 check (xp_reward >= 0),
  achievement_definition_id uuid references public.achievement_definitions(id) on delete set null,
  is_boss_level boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (mission_id, level_number)
);
create index if not exists mission_levels_mission_idx on public.mission_levels(mission_id, level_number);

create table if not exists public.worksheets (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  level_id uuid not null references public.mission_levels(id) on delete cascade,
  title text not null,
  instructions text not null default '',
  mode text not null default 'practice' check (mode in ('practice', 'challenge', 'boss')),
  hints_enabled boolean not null default true,
  time_limit_seconds integer check (time_limit_seconds is null or time_limit_seconds >= 30),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (mission_id, level_id)
);

create table if not exists public.worksheet_questions (
  worksheet_id uuid not null references public.worksheets(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete restrict,
  sort_order smallint not null default 1,
  hint_text text,
  xp_value integer not null default 20 check (xp_value >= 0),
  primary key (worksheet_id, question_id)
);

-- 4) Student Progression, Attempts, Verified XP Ledger, Achievements, Streaks & Mastery
create table if not exists public.challenge_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  level_id uuid not null references public.mission_levels(id) on delete cascade,
  worksheet_id uuid not null references public.worksheets(id) on delete cascade,
  practice_session_id uuid references public.practice_sessions(id) on delete set null,
  attempt_number integer not null default 1 check (attempt_number >= 1),
  status text not null default 'in_progress' check (status in ('in_progress', 'passed', 'failed')),
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  accuracy_pct numeric(5,2) not null default 0,
  score_pct numeric(5,2) not null default 0,
  time_spent_seconds integer not null default 0 check (time_spent_seconds >= 0),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists challenge_attempts_user_level_idx on public.challenge_attempts(user_id, level_id, started_at desc);

create table if not exists public.student_level_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  level_id uuid not null references public.mission_levels(id) on delete cascade,
  status text not null default 'locked' check (status in ('locked', 'unlocked', 'in_progress', 'completed')),
  attempts_count integer not null default 0 check (attempts_count >= 0),
  best_score_pct numeric(5,2) not null default 0,
  best_accuracy_pct numeric(5,2) not null default 0,
  unlocked_at timestamptz,
  last_attempt_at timestamptz,
  completed_at timestamptz,
  primary key (user_id, level_id)
);

create table if not exists public.student_mission_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  status text not null default 'locked' check (status in ('locked', 'unlocked', 'in_progress', 'completed')),
  levels_completed integer not null default 0,
  total_levels integer not null default 0,
  best_accuracy_pct numeric(5,2) not null default 0,
  boss_defeated boolean not null default false,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, mission_id)
);

create table if not exists public.xp_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null check (source_type in (
    'level_completion', 'boss_victory', 'daily_quest', 'weekly_challenge',
    'achievement', 'revision_mission', 'streak_bonus'
  )),
  source_id uuid,
  idempotency_key text not null,
  xp_delta integer not null check (xp_delta >= 0),
  achievement_points_delta integer not null default 0 check (achievement_points_delta >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index if not exists xp_transactions_user_created_idx on public.xp_transactions(user_id, created_at desc);

create table if not exists public.student_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  achievement_id uuid not null references public.achievement_definitions(id) on delete cascade,
  attempt_id uuid references public.challenge_attempts(id) on delete set null,
  context jsonb not null default '{}'::jsonb,
  awarded_at timestamptz not null default now()
);
create unique index if not exists student_achievements_once_idx
  on public.student_achievements(user_id, achievement_id);

create table if not exists public.student_streaks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_streak integer not null default 0 check (current_streak >= 0),
  longest_streak integer not null default 0 check (longest_streak >= 0),
  last_active_date date,
  daily_questions_today integer not null default 0 check (daily_questions_today >= 0),
  weekly_xp integer not null default 0 check (weekly_xp >= 0),
  week_start_date date,
  updated_at timestamptz not null default now()
);

create table if not exists public.mastery_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  mastery_score numeric(5,2) not null default 0 check (mastery_score between 0 and 100),
  accuracy_pct numeric(5,2) not null default 0 check (accuracy_pct between 0 and 100),
  total_attempts integer not null default 0 check (total_attempts >= 0),
  correct_attempts integer not null default 0 check (correct_attempts >= 0),
  repeated_mistakes integer not null default 0 check (repeated_mistakes >= 0),
  avg_time_seconds numeric(8,2) not null default 0,
  current_difficulty text not null default 'easy' check (current_difficulty in ('easy', 'medium', 'hard')),
  improvement_delta numeric(5,2) not null default 0,
  needs_revision boolean not null default false,
  last_practised_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id)
);

-- 5) Strict Row-Level Security (zero direct client writes to progression/XP/achievements)
alter table public.teacher_class_assignments enable row level security;
alter table public.student_groups enable row level security;
alter table public.student_group_members enable row level security;
alter table public.worlds enable row level security;
alter table public.chapters enable row level security;
alter table public.achievement_definitions enable row level security;
alter table public.missions enable row level security;
alter table public.mission_assignments enable row level security;
alter table public.mission_levels enable row level security;
alter table public.worksheets enable row level security;
alter table public.worksheet_questions enable row level security;
alter table public.challenge_attempts enable row level security;
alter table public.student_level_progress enable row level security;
alter table public.student_mission_progress enable row level security;
alter table public.xp_transactions enable row level security;
alter table public.student_achievements enable row level security;
alter table public.student_streaks enable row level security;
alter table public.mastery_records enable row level security;

-- Read policies for curriculum & game definitions
create policy worlds_read_published on public.worlds
  for select to authenticated using (is_published or private.teacher_can_manage_class(school_class_id));
create policy worlds_teacher_manage on public.worlds
  for all to authenticated
  using (private.teacher_can_manage_class(school_class_id))
  with check (private.teacher_can_manage_class(school_class_id));

create policy chapters_read on public.chapters
  for select to authenticated using (true);
create policy chapters_teacher_manage on public.chapters
  for all to authenticated
  using (exists (select 1 from public.worlds w where w.id = world_id and private.teacher_can_manage_class(w.school_class_id)))
  with check (exists (select 1 from public.worlds w where w.id = world_id and private.teacher_can_manage_class(w.school_class_id)));

create policy achievements_read on public.achievement_definitions
  for select to authenticated using (is_active or private.is_admin());
create policy achievements_admin_manage on public.achievement_definitions
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

create policy missions_read on public.missions
  for select to authenticated using (
    is_published or exists (select 1 from public.worlds w where w.id = world_id and private.teacher_can_manage_class(w.school_class_id))
  );
create policy missions_teacher_manage on public.missions
  for all to authenticated
  using (exists (select 1 from public.worlds w where w.id = world_id and private.teacher_can_manage_class(w.school_class_id)))
  with check (exists (select 1 from public.worlds w where w.id = world_id and private.teacher_can_manage_class(w.school_class_id)));

create policy mission_levels_read on public.mission_levels
  for select to authenticated using (true);
create policy mission_levels_teacher_manage on public.mission_levels
  for all to authenticated
  using (exists (select 1 from public.missions m join public.worlds w on w.id = m.world_id where m.id = mission_id and private.teacher_can_manage_class(w.school_class_id)))
  with check (exists (select 1 from public.missions m join public.worlds w on w.id = m.world_id where m.id = mission_id and private.teacher_can_manage_class(w.school_class_id)));

create policy worksheets_read on public.worksheets
  for select to authenticated using (true);
create policy worksheets_teacher_manage on public.worksheets
  for all to authenticated
  using (exists (select 1 from public.missions m join public.worlds w on w.id = m.world_id where m.id = mission_id and private.teacher_can_manage_class(w.school_class_id)))
  with check (exists (select 1 from public.missions m join public.worlds w on w.id = m.world_id where m.id = mission_id and private.teacher_can_manage_class(w.school_class_id)));

create policy worksheet_questions_read on public.worksheet_questions
  for select to authenticated using (true);
create policy worksheet_questions_teacher_manage on public.worksheet_questions
  for all to authenticated
  using (exists (
    select 1 from public.worksheets ws
    join public.missions m on m.id = ws.mission_id
    join public.worlds w on w.id = m.world_id
    where ws.id = worksheet_id and private.teacher_can_manage_class(w.school_class_id)
  ))
  with check (exists (
    select 1 from public.worksheets ws
    join public.missions m on m.id = ws.mission_id
    join public.worlds w on w.id = m.world_id
    where ws.id = worksheet_id and private.teacher_can_manage_class(w.school_class_id)
  ));

create policy teacher_assignments_select on public.teacher_class_assignments
  for select to authenticated using (teacher_id = (select auth.uid()) or private.is_admin());
create policy teacher_assignments_admin on public.teacher_class_assignments
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

create policy student_groups_manage on public.student_groups
  for all to authenticated
  using (teacher_id = (select auth.uid()) or private.is_admin())
  with check (teacher_id = (select auth.uid()) or private.is_admin());

create policy student_group_members_read on public.student_group_members
  for select to authenticated using (
    student_id = (select auth.uid()) or private.is_admin()
    or exists (select 1 from public.student_groups sg where sg.id = group_id and sg.teacher_id = (select auth.uid()))
  );

create policy mission_assignments_read on public.mission_assignments
  for select to authenticated using (
    student_id = (select auth.uid())
    or exists (select 1 from public.student_group_members sgm where sgm.group_id = mission_assignments.group_id and sgm.student_id = (select auth.uid()))
    or private.teacher_can_manage_class(school_class_id)
    or private.is_admin()
  );

-- Student progress & reward ledger: READ-ONLY for authenticated clients (mutations happen only in SECURITY DEFINER RPCs)
create policy challenge_attempts_read_own on public.challenge_attempts
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
create policy student_level_progress_read_own on public.student_level_progress
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
create policy student_mission_progress_read_own on public.student_mission_progress
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
create policy xp_transactions_read_own on public.xp_transactions
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
create policy student_achievements_read_own on public.student_achievements
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
create policy student_streaks_read_own on public.student_streaks
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());
create policy mastery_records_read_own on public.mastery_records
  for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

-- Explicit privilege tightening: revoke write privileges on reward & progression tables
grant select on public.worlds, public.chapters, public.achievement_definitions, public.missions,
  public.mission_assignments, public.mission_levels, public.worksheets, public.worksheet_questions,
  public.teacher_class_assignments, public.student_groups, public.student_group_members,
  public.challenge_attempts, public.student_level_progress, public.student_mission_progress,
  public.xp_transactions, public.student_achievements, public.student_streaks, public.mastery_records
  to authenticated;

revoke insert, update, delete on public.challenge_attempts, public.student_level_progress,
  public.student_mission_progress, public.xp_transactions, public.student_achievements,
  public.student_streaks, public.mastery_records from authenticated, anon, public;

-- 6) Server-Side Validated Game Progression RPCs
create or replace function public.start_level_challenge(p_level_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_level public.mission_levels%rowtype;
  v_worksheet public.worksheets%rowtype;
  v_prev_status text;
  v_attempts_count integer := 0;
  v_session_id uuid;
  v_attempt_id uuid;
begin
  if v_uid is null then raise exception 'Sign-in required' using errcode = '42501'; end if;
  if not private.has_active_learner_access() then
    raise exception 'Guardian verification is required before starting missions' using errcode = '42501';
  end if;

  select * into v_level from public.mission_levels where id = p_level_id;
  if not found then raise exception 'Level not found'; end if;

  -- Enforce previous-level completion lock on the server
  if v_level.require_previous_level and v_level.previous_level_id is not null then
    select status into v_prev_status
    from public.student_level_progress
    where user_id = v_uid and level_id = v_level.previous_level_id;
    if coalesce(v_prev_status, 'locked') <> 'completed' then
      raise exception 'Complete the previous level first to unlock this challenge' using errcode = '42501';
    end if;
  end if;

  -- Enforce teacher-configured retry limit
  select coalesce(attempts_count, 0) into v_attempts_count
  from public.student_level_progress
  where user_id = v_uid and level_id = p_level_id;

  if v_level.max_retries is not null and v_attempts_count >= v_level.max_retries then
    raise exception 'Maximum retries reached for this level';
  end if;

  select * into v_worksheet from public.worksheets
  where mission_id = v_level.mission_id and level_id = v_level.id;
  if not found then raise exception 'No worksheet is linked to this level yet'; end if;

  insert into public.practice_sessions (user_id, track, session_type)
  values (v_uid, 'k12', case when v_level.is_boss_level then 'mock_test' else 'practice' end)
  returning id into v_session_id;

  insert into public.challenge_attempts (
    user_id, mission_id, level_id, worksheet_id, practice_session_id, attempt_number, status
  ) values (
    v_uid, v_level.mission_id, v_level.id, v_worksheet.id, v_session_id, v_attempts_count + 1, 'in_progress'
  ) returning id into v_attempt_id;

  insert into public.student_level_progress (user_id, level_id, status, unlocked_at, last_attempt_at)
  values (v_uid, p_level_id, 'in_progress', now(), now())
  on conflict (user_id, level_id) do update set
    status = case when public.student_level_progress.status = 'completed' then 'completed' else 'in_progress' end,
    last_attempt_at = now();

  return jsonb_build_object(
    'attempt_id', v_attempt_id,
    'session_id', v_session_id,
    'worksheet_id', v_worksheet.id,
    'attempt_number', v_attempts_count + 1
  );
end;
$$;
revoke all on function public.start_level_challenge(uuid) from public, anon;
grant execute on function public.start_level_challenge(uuid) to authenticated;

create or replace function public.complete_level_challenge(
  p_attempt_id uuid,
  p_time_spent_seconds integer default 0
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.challenge_attempts%rowtype;
  v_level public.mission_levels%rowtype;
  v_mission public.missions%rowtype;
  v_total_ws_questions integer := 0;
  v_attempted integer := 0;
  v_correct integer := 0;
  v_accuracy numeric(5,2) := 0;
  v_score numeric(5,2) := 0;
  v_passed boolean := false;
  v_xp_earned integer := 0;
  v_prev_best_accuracy numeric(5,2) := 0;
  v_next_level_id uuid;
  v_levels_total integer := 0;
  v_levels_done integer := 0;
  v_today date := current_date;
  v_streak public.student_streaks%rowtype;
  v_awarded_badges jsonb := '[]'::jsonb;
  v_ach record;
begin
  if v_uid is null then raise exception 'Sign-in required' using errcode = '42501'; end if;
  if not private.has_active_learner_access() then
    raise exception 'Learning access is not enabled' using errcode = '42501';
  end if;

  select * into v_attempt from public.challenge_attempts
  where id = p_attempt_id and user_id = v_uid;
  if not found then raise exception 'Challenge attempt not found'; end if;
  if v_attempt.status <> 'in_progress' then
    raise exception 'This attempt has already been finalized';
  end if;

  select * into v_level from public.mission_levels where id = v_attempt.level_id;
  select * into v_mission from public.missions where id = v_attempt.mission_id;

  -- Compute verified results strictly from graded question_attempts in this session
  select count(*) into v_total_ws_questions
  from public.worksheet_questions where worksheet_id = v_attempt.worksheet_id;

  select
    count(distinct qa.question_id),
    count(distinct qa.question_id) filter (where g.is_correct = true)
  into v_attempted, v_correct
  from public.question_attempts qa
  join public.worksheet_questions wq
    on wq.worksheet_id = v_attempt.worksheet_id and wq.question_id = qa.question_id
  left join private.question_attempt_grades g on g.attempt_id = qa.id
  where qa.session_id = v_attempt.practice_session_id and qa.user_id = v_uid;

  v_accuracy := case when v_attempted > 0 then round((v_correct::numeric / v_attempted::numeric) * 100, 2) else 0 end;
  v_score := case when v_total_ws_questions > 0 then round((v_correct::numeric / v_total_ws_questions::numeric) * 100, 2) else v_accuracy end;

  -- Enforce ALL teacher-configured passing rules (opening a worksheet never unlocks a level!)
  v_passed := (
    v_attempted >= v_level.min_questions_attempted
    and v_accuracy >= v_level.required_accuracy
    and v_score >= v_level.passing_percentage
  );

  select coalesce(best_accuracy_pct, 0) into v_prev_best_accuracy
  from public.student_level_progress where user_id = v_uid and level_id = v_level.id;

  -- Idempotent XP transaction (cannot duplicate XP via repeated completions)
  if v_passed then
    insert into public.xp_transactions (user_id, source_type, source_id, idempotency_key, xp_delta, metadata)
    values (
      v_uid,
      case when v_level.is_boss_level then 'boss_victory'
           when v_mission.mission_type = 'revision' then 'revision_mission'
           else 'level_completion' end,
      v_level.id,
      'level_first_pass:' || v_level.id::text,
      v_level.xp_reward,
      jsonb_build_object('attempt_id', v_attempt.id, 'accuracy_pct', v_accuracy, 'score_pct', v_score)
    )
    on conflict (user_id, idempotency_key) do nothing;

    if found then
      v_xp_earned := v_level.xp_reward;
    end if;
  end if;

  update public.challenge_attempts set
    status = case when v_passed then 'passed' else 'failed' end,
    questions_attempted = v_attempted,
    questions_correct = v_correct,
    accuracy_pct = v_accuracy,
    score_pct = v_score,
    time_spent_seconds = greatest(0, coalesce(p_time_spent_seconds, 0)),
    xp_awarded = v_xp_earned,
    completed_at = now()
  where id = v_attempt.id;

  update public.practice_sessions set completed_at = now() where id = v_attempt.practice_session_id;

  -- Update level progress & unlock next level ONLY when passed
  insert into public.student_level_progress (
    user_id, level_id, status, attempts_count, best_score_pct, best_accuracy_pct, unlocked_at, last_attempt_at, completed_at
  ) values (
    v_uid, v_level.id,
    case when v_passed then 'completed' else 'in_progress' end,
    1, v_score, v_accuracy, now(), now(), case when v_passed then now() else null end
  )
  on conflict (user_id, level_id) do update set
    status = case when public.student_level_progress.status = 'completed' or v_passed then 'completed' else 'in_progress' end,
    attempts_count = public.student_level_progress.attempts_count + 1,
    best_score_pct = greatest(public.student_level_progress.best_score_pct, v_score),
    best_accuracy_pct = greatest(public.student_level_progress.best_accuracy_pct, v_accuracy),
    last_attempt_at = now(),
    completed_at = coalesce(public.student_level_progress.completed_at, case when v_passed then now() else null end);

  if v_passed then
    select id into v_next_level_id
    from public.mission_levels
    where mission_id = v_level.mission_id and level_number = v_level.level_number + 1;

    if v_next_level_id is not null then
      insert into public.student_level_progress (user_id, level_id, status, unlocked_at)
      values (v_uid, v_next_level_id, 'unlocked', now())
      on conflict (user_id, level_id) do update set
        status = case when public.student_level_progress.status = 'locked' then 'unlocked' else public.student_level_progress.status end,
        unlocked_at = coalesce(public.student_level_progress.unlocked_at, now());
    end if;
  end if;

  -- Update mission progress
  select count(*) into v_levels_total from public.mission_levels where mission_id = v_mission.id;
  select count(*) into v_levels_done
  from public.student_level_progress slp
  join public.mission_levels ml on ml.id = slp.level_id
  where slp.user_id = v_uid and ml.mission_id = v_mission.id and slp.status = 'completed';

  insert into public.student_mission_progress (
    user_id, mission_id, status, levels_completed, total_levels, best_accuracy_pct, boss_defeated, completed_at, updated_at
  ) values (
    v_uid, v_mission.id,
    case when v_levels_total > 0 and v_levels_done >= v_levels_total then 'completed' else 'in_progress' end,
    v_levels_done, v_levels_total, v_accuracy, (v_passed and v_level.is_boss_level),
    case when v_levels_total > 0 and v_levels_done >= v_levels_total then now() else null end,
    now()
  )
  on conflict (user_id, mission_id) do update set
    status = case when v_levels_total > 0 and v_levels_done >= v_levels_total then 'completed' else 'in_progress' end,
    levels_completed = v_levels_done,
    total_levels = v_levels_total,
    best_accuracy_pct = greatest(public.student_mission_progress.best_accuracy_pct, v_accuracy),
    boss_defeated = public.student_mission_progress.boss_defeated or (v_passed and v_level.is_boss_level),
    completed_at = coalesce(public.student_mission_progress.completed_at,
      case when v_levels_total > 0 and v_levels_done >= v_levels_total then now() else null end),
    updated_at = now();

  -- Update adaptive topic mastery record
  insert into public.mastery_records (
    user_id, topic_id, mastery_score, accuracy_pct, total_attempts, correct_attempts,
    repeated_mistakes, avg_time_seconds, current_difficulty, improvement_delta, needs_revision, last_practised_at, updated_at
  ) values (
    v_uid, v_mission.topic_id, v_accuracy, v_accuracy, v_attempted, v_correct,
    greatest(0, v_attempted - v_correct),
    case when v_attempted > 0 then round(greatest(0, coalesce(p_time_spent_seconds, 0))::numeric / v_attempted, 2) else 0 end,
    case when v_accuracy >= 85 then 'hard' when v_accuracy >= 65 then 'medium' else 'easy' end,
    round(v_accuracy - v_prev_best_accuracy, 2),
    (v_accuracy < 70),
    now(), now()
  )
  on conflict (user_id, topic_id) do update set
    total_attempts = public.mastery_records.total_attempts + v_attempted,
    correct_attempts = public.mastery_records.correct_attempts + v_correct,
    accuracy_pct = round(((public.mastery_records.correct_attempts + v_correct)::numeric / greatest(1, public.mastery_records.total_attempts + v_attempted)) * 100, 2),
    mastery_score = round((public.mastery_records.mastery_score * 0.45) + (v_accuracy * 0.55), 2),
    repeated_mistakes = public.mastery_records.repeated_mistakes + greatest(0, v_attempted - v_correct),
    current_difficulty = case when v_accuracy >= 85 then 'hard' when v_accuracy >= 65 then 'medium' else 'easy' end,
    improvement_delta = round(v_accuracy - public.mastery_records.accuracy_pct, 2),
    needs_revision = (round((public.mastery_records.mastery_score * 0.45) + (v_accuracy * 0.55), 2) < 70),
    last_practised_at = now(),
    updated_at = now();

  -- Update daily streak (only when meaningful verified attempts occurred)
  if v_attempted > 0 then
    select * into v_streak from public.student_streaks where user_id = v_uid;
    if not found then
      insert into public.student_streaks (user_id, current_streak, longest_streak, last_active_date, daily_questions_today, weekly_xp, week_start_date)
      values (v_uid, 1, 1, v_today, v_attempted, v_xp_earned, date_trunc('week', v_today)::date);
    else
      update public.student_streaks set
        current_streak = case
          when last_active_date = v_today then current_streak
          when last_active_date = v_today - 1 then current_streak + 1
          else 1 end,
        longest_streak = greatest(longest_streak, case
          when last_active_date = v_today then current_streak
          when last_active_date = v_today - 1 then current_streak + 1
          else 1 end),
        daily_questions_today = case when last_active_date = v_today then daily_questions_today + v_attempted else v_attempted end,
        weekly_xp = case when week_start_date = date_trunc('week', v_today)::date then weekly_xp + v_xp_earned else v_xp_earned end,
        week_start_date = date_trunc('week', v_today)::date,
        last_active_date = v_today,
        updated_at = now()
      where user_id = v_uid;
    end if;
  end if;

  -- Evaluate verified achievement triggers (never awarded on random clicking)
  if v_passed then
    for v_ach in
      select * from public.achievement_definitions where is_active = true
    loop
      if (
        (v_ach.category = 'first_mission' and v_levels_done >= 1)
        or (v_ach.category = 'perfect_score' and v_score = 100 and v_attempted >= v_level.min_questions_attempted)
        or (v_ach.category = 'accuracy' and v_accuracy >= coalesce((v_ach.trigger_config->>'min_accuracy')::numeric, 85))
        or (v_ach.category = 'boss_battle' and v_level.is_boss_level)
        or (v_ach.category = 'revision' and v_mission.mission_type = 'revision')
        or (v_ach.category = 'improvement' and v_prev_best_accuracy > 0 and (v_accuracy - v_prev_best_accuracy) >= 15)
        or (v_ach.category = 'mastery' and v_accuracy >= 90 and v_levels_done >= v_levels_total)
      ) then
        insert into public.student_achievements (user_id, achievement_id, attempt_id, context)
        values (v_uid, v_ach.id, v_attempt.id, jsonb_build_object('accuracy_pct', v_accuracy, 'score_pct', v_score))
        on conflict (user_id, achievement_id) do nothing;

        if found then
          insert into public.xp_transactions (user_id, source_type, source_id, idempotency_key, xp_delta, achievement_points_delta)
          values (v_uid, 'achievement', v_ach.id, 'achievement:' || v_ach.id::text, v_ach.xp_reward, v_ach.points_reward)
          on conflict (user_id, idempotency_key) do nothing;

          v_xp_earned := v_xp_earned + v_ach.xp_reward;
          v_awarded_badges := v_awarded_badges || jsonb_build_array(jsonb_build_object(
            'id', v_ach.id, 'code', v_ach.code, 'title', v_ach.title, 'tier', v_ach.tier, 'xp_reward', v_ach.xp_reward
          ));
        end if;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'passed', v_passed,
    'questions_attempted', v_attempted,
    'questions_correct', v_correct,
    'accuracy_pct', v_accuracy,
    'score_pct', v_score,
    'xp_earned', v_xp_earned,
    'next_level_unlocked', (v_passed and v_next_level_id is not null),
    'awarded_achievements', v_awarded_badges
  );
end;
$$;
revoke all on function public.complete_level_challenge(uuid, integer) from public, anon;
grant execute on function public.complete_level_challenge(uuid, integer) to authenticated;

-- Teacher / Admin Mission Creator & Bulk Import RPCs
create or replace function public.teacher_save_mission_bundle(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_world_id uuid := (p_payload->>'world_id')::uuid;
  v_class_id uuid;
  v_mission_id uuid;
  v_lvl jsonb;
  v_level_id uuid;
  v_prev_level_id uuid := null;
  v_worksheet_id uuid;
  v_qid uuid;
  v_q_idx integer;
begin
  if v_uid is null then raise exception 'Sign-in required' using errcode = '42501'; end if;
  select school_class_id into v_class_id from public.worlds where id = v_world_id;
  if v_class_id is null then raise exception 'World not found'; end if;
  if not private.teacher_can_manage_class(v_class_id) then
    raise exception 'You are not authorised to manage missions for this class' using errcode = '42501';
  end if;

  insert into public.missions (
    world_id, chapter_id, topic_id, slug, title, description, mission_type, difficulty_tier,
    map_x, map_y, sort_order, xp_bonus, is_published, created_by
  ) values (
    v_world_id,
    nullif(p_payload->>'chapter_id', '')::uuid,
    (p_payload->>'topic_id')::uuid,
    coalesce(nullif(trim(p_payload->>'slug'), ''), 'mission-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    trim(p_payload->>'title'),
    coalesce(p_payload->>'description', ''),
    coalesce(p_payload->>'mission_type', 'standard'),
    coalesce(p_payload->>'difficulty_tier', 'beginner'),
    coalesce((p_payload->>'map_x')::smallint, 30),
    coalesce((p_payload->>'map_y')::smallint, 50),
    coalesce((p_payload->>'sort_order')::smallint, 1),
    coalesce((p_payload->>'xp_bonus')::integer, 100),
    coalesce((p_payload->>'is_published')::boolean, true),
    v_uid
  ) returning id into v_mission_id;

  for v_lvl in select value from jsonb_array_elements(coalesce(p_payload->'levels', '[]'::jsonb)) loop
    insert into public.mission_levels (
      mission_id, level_number, title, difficulty_tier, passing_percentage,
      min_questions_attempted, required_accuracy, require_previous_level,
      previous_level_id, max_retries, xp_reward, is_boss_level
    ) values (
      v_mission_id,
      (v_lvl->>'level_number')::smallint,
      trim(v_lvl->>'title'),
      coalesce(v_lvl->>'difficulty_tier', 'beginner'),
      coalesce((v_lvl->>'passing_percentage')::numeric, 70),
      coalesce((v_lvl->>'min_questions_attempted')::integer, 3),
      coalesce((v_lvl->>'required_accuracy')::numeric, 70),
      coalesce((v_lvl->>'require_previous_level')::boolean, v_prev_level_id is not null),
      v_prev_level_id,
      nullif(v_lvl->>'max_retries', '')::integer,
      coalesce((v_lvl->>'xp_reward')::integer, 75),
      coalesce((v_lvl->>'is_boss_level')::boolean, false)
    ) returning id into v_level_id;

    insert into public.worksheets (mission_id, level_id, title, instructions, mode, hints_enabled, created_by)
    values (
      v_mission_id, v_level_id,
      coalesce(nullif(trim(v_lvl->>'worksheet_title'), ''), trim(v_lvl->>'title') || ' Worksheet'),
      coalesce(v_lvl->>'worksheet_instructions', ''),
      case when coalesce((v_lvl->>'is_boss_level')::boolean, false) then 'boss' else 'practice' end,
      coalesce((v_lvl->>'hints_enabled')::boolean, true),
      v_uid
    ) returning id into v_worksheet_id;

    v_q_idx := 1;
    for v_qid in select (value#>>'{}')::uuid from jsonb_array_elements(coalesce(v_lvl->'question_ids', '[]'::jsonb)) loop
      insert into public.worksheet_questions (worksheet_id, question_id, sort_order)
      values (v_worksheet_id, v_qid, v_q_idx) on conflict do nothing;
      v_q_idx := v_q_idx + 1;
    end loop;

    v_prev_level_id := v_level_id;
  end loop;

  if nullif(p_payload->>'assign_class_id', '') is not null or nullif(p_payload->>'assign_group_id', '') is not null then
    insert into public.mission_assignments (mission_id, school_class_id, group_id, available_from, due_at, assigned_by)
    values (
      v_mission_id,
      nullif(p_payload->>'assign_class_id', '')::uuid,
      nullif(p_payload->>'assign_group_id', '')::uuid,
      coalesce(nullif(p_payload->>'available_from', '')::timestamptz, now()),
      nullif(p_payload->>'due_at', '')::timestamptz,
      v_uid
    );
  end if;

  return jsonb_build_object('mission_id', v_mission_id);
end;
$$;
revoke all on function public.teacher_save_mission_bundle(jsonb) from public, anon;
grant execute on function public.teacher_save_mission_bundle(jsonb) to authenticated;

-- 7) Seed Verified Achievement Definitions
insert into public.achievement_definitions (code, title, description, category, badge_icon, tier, xp_reward, points_reward, trigger_config)
values
  ('first_mission', 'First Footstep', 'Complete your first verified learning level.', 'first_mission', 'compass', 'bronze', 50, 25, '{"min_levels": 1}'::jsonb),
  ('sharp_mind_85', 'Sharp Aim', 'Reach at least 85% accuracy on a verified level.', 'accuracy', 'target', 'silver', 80, 40, '{"min_accuracy": 85}'::jsonb),
  ('flawless_100', 'Flawless Scholar', 'Earn a 100% perfect score on any level worksheet.', 'perfect_score', 'crown', 'gold', 120, 60, '{"min_score": 100}'::jsonb),
  ('streak_3', 'Steady Spark', 'Practise verified questions 3 days in a row.', 'consistency', 'flame', 'bronze', 75, 35, '{"min_streak": 3}'::jsonb),
  ('revision_hero', 'Mistake Master', 'Complete an adaptive revision mission to close knowledge gaps.', 'revision', 'refresh', 'silver', 90, 45, '{"revision_required": true}'::jsonb),
  ('topic_master', 'Topic Sovereign', 'Achieve 90%+ mastery across all levels of a topic mission.', 'mastery', 'award', 'gold', 150, 80, '{"min_accuracy": 90}'::jsonb),
  ('growth_leap', 'Rising Star', 'Improve your accuracy by at least 15% over a previous attempt.', 'improvement', 'trending', 'silver', 85, 40, '{"min_delta": 15}'::jsonb),
  ('boss_slayer', 'Guardian Vanquisher', 'Defeat a unit Boss Battle under challenge rules.', 'boss_battle', 'shield', 'mythic', 200, 100, '{"boss": true}'::jsonb)
on conflict (code) do nothing;
