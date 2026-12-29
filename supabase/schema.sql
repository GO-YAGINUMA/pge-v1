-- PGE Phase 0 のデータの置き場所（Supabase の SQL Editor に全部貼って、1回実行する）
--
-- ・もう一度実行しても、入っているデータは消えない
-- ・読み書きできるのはサーバー（Vercel に置いた秘密の鍵＝service_role）だけ。
--   公開用の鍵（anon / authenticated）には何も許可しない
-- ・列の意味は lib/types.ts を見る

create table if not exists public.categories (
  category_id text primary key,
  name text not null,
  short_name text not null,
  color text not null,
  sort_order integer not null
);

create table if not exists public.lanes (
  lane_id text primary key,
  category_id text not null references public.categories on delete cascade,
  name text not null,
  code text not null default '',
  sort_order integer not null
);

create table if not exists public.members (
  member_id text primary key,
  name text not null,
  affiliation text not null default '',
  sort_order integer not null
);

create table if not exists public.initiatives (
  initiative_id text primary key,
  title text not null,
  description text not null default '',
  lead_category_id text not null references public.categories,
  lane_id text not null references public.lanes,
  collaborator_category_ids text[] not null default '{}',
  status text not null check (status in ('not_started', 'in_progress', 'waiting', 'on_hold', 'done')),
  ball_holder_id text references public.members,
  start_date date not null,
  end_date date not null,
  sort_order integer not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  phase text
);

create table if not exists public.initiative_tasks (
  task_id text primary key,
  initiative_id text not null references public.initiatives on delete cascade,
  title text not null,
  status text not null check (status in ('not_started', 'in_progress', 'waiting', 'on_hold', 'done')),
  ball_holder_id text references public.members,
  due_date date,
  sort_order integer not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists public.milestones (
  milestone_id text primary key,
  title text not null,
  date date not null,
  category_id text not null references public.categories,
  lane_id text references public.lanes,
  note text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null
);

-- 1行だけの表（「自分」と最終保存の日時）
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  me_member_id text references public.members on delete set null,
  saved_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

create index if not exists initiative_tasks_initiative_id_idx on public.initiative_tasks (initiative_id);

-- ─── 全部を一度に読む ─────────────────────────────

create or replace function public.pge_load() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'categories', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.category_id), '[]') from public.categories t),
    'lanes', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.lane_id), '[]') from public.lanes t),
    'members', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.member_id), '[]') from public.members t),
    'initiatives', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.initiative_id), '[]') from public.initiatives t),
    'initiative_tasks', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.task_id), '[]') from public.initiative_tasks t),
    'milestones', (select coalesce(jsonb_agg(to_jsonb(t) order by t.date, t.milestone_id), '[]') from public.milestones t),
    'me_member_id', (select me_member_id from public.app_settings where id = 1),
    'saved_at', (select saved_at from public.app_settings where id = 1)
  );
$$;

-- ─── 変わった分だけをまとめて書く（途中で失敗したら、全部なかったことになる） ───────────
-- p_changes = {
--   "upserts": { "initiatives": [ {行}, … ], … },   足す・書き換える行
--   "deletes": { "initiatives": [ "id", … ], … },   消す行
--   "me_member_id": "…" または null,                 変わったときだけ入れる
--   "replace": true,                                 全部を入れ替える（取り込み・初期化）
--   "expect_empty": true                             空のときだけ入れる（初めの取り込み）
-- }

create or replace function public.pge_apply(p_changes jsonb) returns timestamptz
language plpgsql set search_path = '' as $$
declare
  u jsonb := coalesce(p_changes -> 'upserts', '{}');
  d jsonb := coalesce(p_changes -> 'deletes', '{}');
  v_saved timestamptz;
begin
  -- 同時に来た保存は順番に処理する
  perform 1 from public.app_settings where id = 1 for update;

  if coalesce((p_changes ->> 'expect_empty')::boolean, false) and exists (select 1 from public.categories) then
    raise exception 'pge_not_empty';
  end if;

  if coalesce((p_changes ->> 'replace')::boolean, false) then
    delete from public.initiative_tasks where task_id is not null;
    delete from public.milestones where milestone_id is not null;
    delete from public.initiatives where initiative_id is not null;
    delete from public.lanes where lane_id is not null;
    delete from public.categories where category_id is not null;
    delete from public.members where member_id is not null;
  end if;

  insert into public.categories
    select * from jsonb_populate_recordset(null::public.categories, coalesce(u -> 'categories', '[]'))
    on conflict (category_id) do update set
      name = excluded.name, short_name = excluded.short_name, color = excluded.color, sort_order = excluded.sort_order;

  insert into public.lanes
    select * from jsonb_populate_recordset(null::public.lanes, coalesce(u -> 'lanes', '[]'))
    on conflict (lane_id) do update set
      category_id = excluded.category_id, name = excluded.name, code = excluded.code, sort_order = excluded.sort_order;

  insert into public.members
    select * from jsonb_populate_recordset(null::public.members, coalesce(u -> 'members', '[]'))
    on conflict (member_id) do update set
      name = excluded.name, affiliation = excluded.affiliation, sort_order = excluded.sort_order;

  insert into public.initiatives
    select * from jsonb_populate_recordset(null::public.initiatives, coalesce(u -> 'initiatives', '[]'))
    on conflict (initiative_id) do update set
      title = excluded.title, description = excluded.description, lead_category_id = excluded.lead_category_id,
      lane_id = excluded.lane_id, collaborator_category_ids = excluded.collaborator_category_ids, status = excluded.status,
      ball_holder_id = excluded.ball_holder_id, start_date = excluded.start_date, end_date = excluded.end_date,
      sort_order = excluded.sort_order, updated_at = excluded.updated_at, phase = excluded.phase;

  insert into public.initiative_tasks
    select * from jsonb_populate_recordset(null::public.initiative_tasks, coalesce(u -> 'initiative_tasks', '[]'))
    on conflict (task_id) do update set
      initiative_id = excluded.initiative_id, title = excluded.title, status = excluded.status,
      ball_holder_id = excluded.ball_holder_id, due_date = excluded.due_date, sort_order = excluded.sort_order,
      updated_at = excluded.updated_at;

  insert into public.milestones
    select * from jsonb_populate_recordset(null::public.milestones, coalesce(u -> 'milestones', '[]'))
    on conflict (milestone_id) do update set
      title = excluded.title, date = excluded.date, category_id = excluded.category_id, lane_id = excluded.lane_id,
      note = excluded.note, updated_at = excluded.updated_at;

  if p_changes ? 'me_member_id' then
    update public.app_settings set me_member_id = p_changes ->> 'me_member_id' where id = 1;
  end if;

  delete from public.initiative_tasks where task_id in (select jsonb_array_elements_text(coalesce(d -> 'initiative_tasks', '[]')));
  delete from public.milestones where milestone_id in (select jsonb_array_elements_text(coalesce(d -> 'milestones', '[]')));
  delete from public.initiatives where initiative_id in (select jsonb_array_elements_text(coalesce(d -> 'initiatives', '[]')));
  delete from public.lanes where lane_id in (select jsonb_array_elements_text(coalesce(d -> 'lanes', '[]')));
  delete from public.categories where category_id in (select jsonb_array_elements_text(coalesce(d -> 'categories', '[]')));
  delete from public.members where member_id in (select jsonb_array_elements_text(coalesce(d -> 'members', '[]')));

  update public.app_settings set saved_at = now() where id = 1 returning saved_at into v_saved;
  return v_saved;
end;
$$;

-- ─── 鍵ごとの許可 ─────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['categories', 'lanes', 'members', 'initiatives', 'initiative_tasks', 'milestones', 'app_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

revoke all on function public.pge_load() from public, anon, authenticated;
revoke all on function public.pge_apply(jsonb) from public, anon, authenticated;
grant execute on function public.pge_load() to service_role;
grant execute on function public.pge_apply(jsonb) to service_role;

notify pgrst, 'reload schema';

select '準備ができました' as result;
