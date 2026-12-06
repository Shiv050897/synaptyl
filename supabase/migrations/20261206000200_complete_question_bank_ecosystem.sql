-- ============================================================================
-- SYNAPTYL: COMPLETE GRADE 1–12 QUESTION BANK & ACADEMIC ECOSYSTEM MIGRATION
-- Extends existing K–12 tables (school_classes, subjects, topics, questions,
-- question_options, question_attempts, worlds, chapters, missions, worksheets)
-- safely without deleting or breaking existing production records.
-- ============================================================================

-- 1) Configurable Curricula & Syllabus Versions (CBSE, NCERT, ICSE, State, Custom)
create table if not exists public.curricula (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text not null default '',
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.curriculum_versions (
  id uuid primary key default gen_random_uuid(),
  curriculum_id uuid not null references public.curricula(id) on delete cascade,
  version_label text not null,
  academic_year text not null default '2025-26',
  is_current boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (curriculum_id, version_label)
);
create index if not exists curriculum_versions_curr_idx on public.curriculum_versions(curriculum_id);

-- 2) Subtopics & Learning Objectives (Bloom's Taxonomy aligned)
create table if not exists public.subtopics (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  name text not null,
  slug text not null,
  display_order integer not null default 1,
  created_at timestamptz not null default now(),
  unique (topic_id, slug)
);
create index if not exists subtopics_topic_idx on public.subtopics(topic_id, display_order);

create table if not exists public.learning_objectives (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  subtopic_id uuid references public.subtopics(id) on delete set null,
  curriculum_version_id uuid references public.curriculum_versions(id) on delete set null,
  code text not null default '',
  statement text not null,
  bloom_level text not null default 'understand' check (
    bloom_level in ('remember', 'understand', 'apply', 'analyze', 'evaluate', 'create')
  ),
  created_at timestamptz not null default now()
);
create index if not exists learning_objectives_topic_idx on public.learning_objectives(topic_id);

-- 3) Safely extend public.questions for full 20-format Question Bank & 5-state workflow
alter table public.questions
  add column if not exists curriculum_id uuid references public.curricula(id) on delete set null,
  add column if not exists curriculum_version_id uuid references public.curriculum_versions(id) on delete set null,
  add column if not exists chapter_id uuid references public.chapters(id) on delete set null,
  add column if not exists subtopic_id uuid references public.subtopics(id) on delete set null,
  add column if not exists learning_objective_id uuid references public.learning_objectives(id) on delete set null,
  add column if not exists bloom_level text not null default 'understand' check (
    bloom_level in ('remember', 'understand', 'apply', 'analyze', 'evaluate', 'create')
  ),
  add column if not exists difficulty_level smallint not null default 2 check (difficulty_level between 1 and 5),
  add column if not exists question_format text not null default 'single_mcq' check (
    question_format in (
      'single_mcq', 'multi_mcq', 'true_false', 'fill_blanks', 'numerical',
      'short_answer', 'long_answer', 'match_following', 'arrange_order',
      'identify_image', 'diagram_based', 'table_based', 'graph_interpretation',
      'passage_based', 'case_study', 'assertion_reason', 'statement_based',
      'drag_drop', 'interactive_math', 'audio_language'
    )
  ),
  add column if not exists workflow_status text not null default 'draft' check (
    workflow_status in ('draft', 'under_review', 'approved', 'published', 'archived')
  ),
  add column if not exists estimated_seconds integer not null default 60 check (estimated_seconds between 10 and 3600),
  add column if not exists hint text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists structured_payload jsonb not null default '{}'::jsonb,
  add column if not exists math_validation_meta jsonb not null default '{}'::jsonb,
  add column if not exists source_author text not null default '',
  add column if not exists is_competitive_category boolean not null default false,
  add column if not exists ai_generated boolean not null default false,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists version_number integer not null default 1;

-- Backfill workflow_status safely from existing status column
update public.questions
set workflow_status = case
  when status = 'published' then 'published'
  when status = 'archived' then 'archived'
  else 'draft'
end
where workflow_status = 'draft' and status in ('published', 'archived');

create index if not exists questions_curriculum_grade_idx on public.questions(curriculum_id, topic_id, workflow_status);
create index if not exists questions_format_diff_idx on public.questions(question_format, difficulty_level, bloom_level);
create index if not exists questions_tags_gin_idx on public.questions using gin(tags);

-- Enforce that AI-generated questions cannot be published without teacher/admin approval
create or replace function private.enforce_question_publish_approval()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if new.workflow_status = 'published' and new.ai_generated = true and new.approved_by is null then
    raise exception 'AI-generated questions require explicit teacher or admin approval before publishing.';
  end if;
  if new.workflow_status = 'published' and new.approved_at is null then
    new.approved_at := now();
  end if;
  if tg_op = 'UPDATE' and (
    new.prompt is distinct from old.prompt
    or new.question_format is distinct from old.question_format
    or new.difficulty_level is distinct from old.difficulty_level
    or new.structured_payload is distinct from old.structured_payload
    or new.workflow_status is distinct from old.workflow_status
  ) then
    new.version_number := coalesce(old.version_number, 1) + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_question_publish_approval on public.questions;
create trigger trg_enforce_question_publish_approval
  before insert or update on public.questions
  for each row execute function private.enforce_question_publish_approval();

-- 4) Question Media (diagrams, images, audio clips) & Version History
create table if not exists public.question_media (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  media_type text not null check (media_type in ('image', 'diagram', 'graph', 'audio')),
  storage_path text not null,
  alt_text text not null default '',
  caption text not null default '',
  display_order smallint not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists question_media_q_idx on public.question_media(question_id, display_order);

create table if not exists public.question_versions (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  version_number integer not null,
  workflow_status text not null,
  snapshot jsonb not null,
  change_summary text not null default '',
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (question_id, version_number)
);
create index if not exists question_versions_q_idx on public.question_versions(question_id, version_number desc);

create or replace function private.log_question_version()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  insert into public.question_versions (question_id, version_number, workflow_status, snapshot, change_summary, changed_by)
  values (
    new.id,
    coalesce(new.version_number, 1),
    new.workflow_status,
    jsonb_build_object(
      'prompt', new.prompt,
      'question_format', new.question_format,
      'difficulty_level', new.difficulty_level,
      'bloom_level', new.bloom_level,
      'marks', new.marks,
      'hint', new.hint,
      'tags', new.tags,
      'structured_payload', new.structured_payload
    ),
    case when tg_op = 'INSERT' then 'Initial version created' else 'Question updated' end,
    auth.uid()
  )
  on conflict (question_id, version_number) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_log_question_version on public.questions;
create trigger trg_log_question_version
  after insert or update on public.questions
  for each row execute function private.log_question_version();

-- 5) Student Assignments, Daily Practice Configs & Import Jobs
create table if not exists public.student_assignments (
  id uuid primary key default gen_random_uuid(),
  worksheet_id uuid references public.worksheets(id) on delete cascade,
  mission_id uuid references public.missions(id) on delete cascade,
  school_class_id uuid references public.school_classes(id) on delete set null,
  student_group_id uuid references public.student_groups(id) on delete set null,
  student_id uuid references auth.users(id) on delete cascade,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  title text not null,
  available_from timestamptz not null default now(),
  due_at timestamptz,
  passing_percentage numeric(5,2) not null default 70 check (passing_percentage between 0 and 100),
  max_retries integer check (max_retries is null or max_retries >= 1),
  xp_reward integer not null default 100 check (xp_reward >= 0),
  status text not null default 'active' check (status in ('scheduled', 'active', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_assignments_student_idx on public.student_assignments(student_id, due_at);
create index if not exists student_assignments_class_idx on public.student_assignments(school_class_id, status);

create table if not exists public.daily_practice_configs (
  id uuid primary key default gen_random_uuid(),
  school_class_id uuid references public.school_classes(id) on delete cascade,
  student_id uuid references auth.users(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete restrict,
  daily_question_target smallint not null default 10 check (daily_question_target between 3 and 50),
  allowed_subject_ids uuid[] not null default '{}',
  allowed_topic_ids uuid[] not null default '{}',
  min_difficulty smallint not null default 1 check (min_difficulty between 1 and 5),
  max_difficulty smallint not null default 4 check (max_difficulty between 1 and 5),
  assignment_frequency text not null default 'daily' check (assignment_frequency in ('daily', 'weekdays', 'three_per_week', 'weekly')),
  revision_ratio_pct smallint not null default 30 check (revision_ratio_pct between 0 and 100),
  updated_at timestamptz not null default now()
);

create table if not exists public.question_import_jobs (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete restrict,
  source_type text not null check (source_type in ('csv', 'xlsx', 'pdf', 'document', 'ai_draft')),
  file_name text not null default '',
  total_detected integer not null default 0,
  imported_count integer not null default 0,
  invalid_count integer not null default 0,
  duplicate_count integer not null default 0,
  status text not null default 'pending_review' check (status in ('pending_review', 'completed', 'failed')),
  validation_report jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists question_import_jobs_user_idx on public.question_import_jobs(created_by, created_at desc);

-- 6) Extend question_attempts for complete analytics & teacher subjective grading
alter table public.question_attempts
  add column if not exists attempt_number integer not null default 1,
  add column if not exists hint_used boolean not null default false,
  add column if not exists explanation_viewed boolean not null default false,
  add column if not exists time_taken_seconds integer not null default 0,
  add column if not exists review_status text not null default 'auto_graded' check (
    review_status in ('auto_graded', 'pending_teacher_review', 'teacher_graded')
  ),
  add column if not exists teacher_awarded_marks numeric(6,2),
  add column if not exists teacher_feedback text,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

-- 7) Row Level Security on all new tables
alter table public.curricula enable row level security;
alter table public.curriculum_versions enable row level security;
alter table public.subtopics enable row level security;
alter table public.learning_objectives enable row level security;
alter table public.question_media enable row level security;
alter table public.question_versions enable row level security;
alter table public.student_assignments enable row level security;
alter table public.daily_practice_configs enable row level security;
alter table public.question_import_jobs enable row level security;

-- Read access to active curricula, versions, subtopics, learning objectives
drop policy if exists curricula_read on public.curricula;
create policy curricula_read on public.curricula
  for select to authenticated using (is_active = true or private.current_user_is_teacher_or_admin());

drop policy if exists curricula_admin_manage on public.curricula;
create policy curricula_admin_manage on public.curricula
  for all to authenticated
  using (private.current_user_is_teacher_or_admin())
  with check (private.current_user_is_teacher_or_admin());

drop policy if exists curriculum_versions_read on public.curriculum_versions;
create policy curriculum_versions_read on public.curriculum_versions
  for select to authenticated using (true);

drop policy if exists curriculum_versions_manage on public.curriculum_versions;
create policy curriculum_versions_manage on public.curriculum_versions
  for all to authenticated
  using (private.current_user_is_teacher_or_admin())
  with check (private.current_user_is_teacher_or_admin());

drop policy if exists subtopics_read on public.subtopics;
create policy subtopics_read on public.subtopics
  for select to authenticated using (true);

drop policy if exists subtopics_manage on public.subtopics;
create policy subtopics_manage on public.subtopics
  for all to authenticated
  using (private.current_user_is_teacher_or_admin())
  with check (private.current_user_is_teacher_or_admin());

drop policy if exists learning_objectives_read on public.learning_objectives;
create policy learning_objectives_read on public.learning_objectives
  for select to authenticated using (true);

drop policy if exists learning_objectives_manage on public.learning_objectives;
create policy learning_objectives_manage on public.learning_objectives
  for all to authenticated
  using (private.current_user_is_teacher_or_admin())
  with check (private.current_user_is_teacher_or_admin());

drop policy if exists question_media_read on public.question_media;
create policy question_media_read on public.question_media
  for select to authenticated
  using (
    private.current_user_is_teacher_or_admin()
    or exists (
      select 1 from public.questions q
      where q.id = question_media.question_id and q.workflow_status = 'published'
    )
  );

drop policy if exists question_media_manage on public.question_media;
create policy question_media_manage on public.question_media
  for all to authenticated
  using (private.current_user_is_teacher_or_admin())
  with check (private.current_user_is_teacher_or_admin());

drop policy if exists question_versions_teacher_read on public.question_versions;
create policy question_versions_teacher_read on public.question_versions
  for select to authenticated using (private.current_user_is_teacher_or_admin());

drop policy if exists student_assignments_read on public.student_assignments;
create policy student_assignments_read on public.student_assignments
  for select to authenticated
  using (
    student_id = auth.uid()
    or assigned_by = auth.uid()
    or (school_class_id is not null and private.teacher_can_manage_class(school_class_id))
    or exists (
      select 1 from public.student_group_members gm
      where gm.group_id = student_assignments.student_group_id and gm.student_id = auth.uid()
    )
    or public.current_user_is_admin()
  );

drop policy if exists student_assignments_manage on public.student_assignments;
create policy student_assignments_manage on public.student_assignments
  for all to authenticated
  using (
    public.current_user_is_admin()
    or (school_class_id is not null and private.teacher_can_manage_class(school_class_id))
    or assigned_by = auth.uid()
  )
  with check (
    public.current_user_is_admin()
    or (school_class_id is not null and private.teacher_can_manage_class(school_class_id))
    or assigned_by = auth.uid()
  );

drop policy if exists daily_practice_configs_read on public.daily_practice_configs;
create policy daily_practice_configs_read on public.daily_practice_configs
  for select to authenticated
  using (
    student_id = auth.uid()
    or teacher_id = auth.uid()
    or public.current_user_is_admin()
  );

drop policy if exists daily_practice_configs_manage on public.daily_practice_configs;
create policy daily_practice_configs_manage on public.daily_practice_configs
  for all to authenticated
  using (private.current_user_is_teacher_or_admin())
  with check (private.current_user_is_teacher_or_admin());

drop policy if exists question_import_jobs_own on public.question_import_jobs;
create policy question_import_jobs_own on public.question_import_jobs
  for all to authenticated
  using (created_by = auth.uid() or public.current_user_is_admin())
  with check (created_by = auth.uid() or public.current_user_is_admin());

-- 8) Seed default configurable curriculum profiles & current versions
insert into public.curricula (code, name, description)
values
  ('cbse', 'CBSE', 'Central Board of Secondary Education structured K–12 curriculum.'),
  ('ncert', 'NCERT', 'National Council of Educational Research and Training core textbooks.'),
  ('icse', 'ICSE / ISC', 'Council for the Indian School Certificate Examinations syllabus.'),
  ('state', 'State Boards', 'Configurable state board school syllabus profiles.'),
  ('custom', 'Custom / International', 'Custom school-defined curriculum and bridge syllabus.')
on conflict (code) do nothing;

insert into public.curriculum_versions (curriculum_id, version_label, academic_year, is_current)
select id, '2025-26 Standard', '2025-26', true
from public.curricula
on conflict (curriculum_id, version_label) do nothing;
