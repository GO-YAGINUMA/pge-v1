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

-- Vol.15 で足した列（子タスクの開始日。任意）
alter table public.initiative_tasks add column if not exists start_date date;

-- 1行だけの表（「自分」と最終保存の日時）
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  me_member_id text references public.members on delete set null,
  saved_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- Vol.15 で足した列（滞留の判定ルール。設定の画面で変える）
alter table public.app_settings add column if not exists slowing_days integer not null default 5 check (slowing_days between 1 and 60);
alter table public.app_settings add column if not exists stalled_days integer not null default 7 check (stalled_days between 2 and 90);
alter table public.app_settings add column if not exists overdue_level text not null default 'stalled' check (overdue_level in ('stalled', 'slowing', 'none'));

-- Vol.17 で足した表（「今日」に入れたもの。子タスクを選んだものと、その場で書き足した用事）。変更ログには残さない
create table if not exists public.todos (
  todo_id text primary key,
  member_id text references public.members on delete cascade,
  task_id text references public.initiative_tasks on delete cascade,
  title text not null default '',
  added_on date not null,
  done_on date,
  sort_order integer not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index if not exists todos_member_id_idx on public.todos (member_id);
create index if not exists todos_task_id_idx on public.todos (task_id);

create index if not exists initiative_tasks_initiative_id_idx on public.initiative_tasks (initiative_id);

-- 変更ログ（いつ・何を・どう変えたか）。下の trigger が自動で書く。画面からは読むだけ
create table if not exists public.change_logs (
  log_id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  action text not null check (action in ('insert', 'update', 'delete', 'replace')),
  table_name text not null,
  row_id text,
  title text not null default '',
  -- プロジェクトと、その中のタスクの変更に入れる（消した後も読めるように、外部キーにはしない）
  initiative_id text,
  initiative_title text,
  category_id text,
  -- update は変わった列だけ。delete の before は消す前の行の全部、replace の before は入れ替える前の全データ
  before jsonb,
  after jsonb,
  -- before・after に出てくる ID の、そのときの名前
  names jsonb not null default '{}'
);
-- Vol.18 で足した表（変更理由の選択肢。設定の画面で変える）
create table if not exists public.reasons (
  reason_id text primary key,
  name text not null,
  has_note boolean not null default false,
  sort_order integer not null
);
-- はじめの9つ。1つでも入っていれば何もしない（消した選択肢を、もう一度実行しても戻さないため）
insert into public.reasons (reason_id, name, has_note, sort_order)
  select 'reason_' || v.n, v.name, v.n = 9, v.n from (values
    (1, '優先順位が変わった'), (2, '前の作業が遅れている'), (3, '確認・承認を待っている'),
    (4, '社外（取引先・制作会社など）の都合'), (5, '人手・時間が足りない'), (6, '作業の範囲や内容が変わった'),
    (7, '見積もりが甘かった'), (8, '予定より早く進んだ'), (9, 'その他')
  ) v (n, name) where not exists (select 1 from public.reasons);

-- Vol.18 で足した表（変更ログの1行ごとに付けた理由。変更ログそのものは書き換えない）
-- 選択肢の名前を後で変えても過去の記録が変わらないように、そのときの名前を入れる
create table if not exists public.change_reasons (
  log_id bigint primary key references public.change_logs,
  reason text not null,
  note text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists change_logs_initiative_id_idx on public.change_logs (initiative_id, log_id desc);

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
    'todos', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.todo_id), '[]') from public.todos t),
    'reasons', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.reason_id), '[]') from public.reasons t),
    'me_member_id', (select me_member_id from public.app_settings where id = 1),
    'stall_rule', (select jsonb_build_object('slowing_days', slowing_days, 'stalled_days', stalled_days, 'overdue_level', overdue_level) from public.app_settings where id = 1),
    'saved_at', (select saved_at from public.app_settings where id = 1)
  );
$$;

-- ─── 変更ログを書く・読む ─────────────────────────────

create or replace function public.pge_log_change() returns trigger
language plpgsql set search_path = '' as $$
declare
  -- 並び順と、画面が自動で付ける日時は記録しない
  c_skip constant text[] := array['sort_order', 'created_at', 'updated_at', 'phase'];
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_before jsonb;
  v_after jsonb;
  v_names jsonb;
  v_initiative_id text := r ->> 'initiative_id';
  v_initiative_title text;
  v_category_id text := coalesce(r ->> 'category_id', r ->> 'lead_category_id');
begin
  -- 全部を入れ替えるときは、pge_apply が1行だけ書く
  if current_setting('pge.skip_log', true) = 'on' then return null; end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(e.key, o -> e.key), jsonb_object_agg(e.key, e.value) into v_before, v_after
      from jsonb_each(n - c_skip) e where e.value is distinct from o -> e.key;
    if v_after is null then return null; end if;
  elsif tg_op = 'INSERT' then
    v_after := n - c_skip;
  else
    v_before := o;
  end if;

  if tg_table_name = 'initiatives' then
    v_initiative_title := r ->> 'title';
  elsif tg_table_name = 'initiative_tasks' then
    select i.title, i.lead_category_id into v_initiative_title, v_category_id
      from public.initiatives i where i.initiative_id = v_initiative_id;
  end if;

  select jsonb_object_agg(x.id, x.name) into v_names from (
    select member_id as id, name from public.members
    union all select category_id, name from public.categories
    union all select lane_id, name || case when code <> '' then '（' || code || '）' else '' end from public.lanes
  ) x where position(to_jsonb(x.id)::text in concat(v_before::text, v_after::text)) > 0;

  insert into public.change_logs (action, table_name, row_id, title, initiative_id, initiative_title, category_id, before, after, names)
    values (lower(tg_op), tg_table_name, r ->> tg_argv[0], coalesce(r ->> 'title', r ->> 'name', ''),
      v_initiative_id, v_initiative_title, v_category_id, v_before, v_after, coalesce(v_names, '{}'));
  return null;
end;
$$;

create or replace trigger pge_log after insert or update or delete on public.categories
  for each row execute function public.pge_log_change('category_id');
create or replace trigger pge_log after insert or update or delete on public.lanes
  for each row execute function public.pge_log_change('lane_id');
create or replace trigger pge_log after insert or update or delete on public.members
  for each row execute function public.pge_log_change('member_id');
create or replace trigger pge_log after insert or update or delete on public.initiatives
  for each row execute function public.pge_log_change('initiative_id');
create or replace trigger pge_log after insert or update or delete on public.initiative_tasks
  for each row execute function public.pge_log_change('task_id');
create or replace trigger pge_log after insert or update or delete on public.milestones
  for each row execute function public.pge_log_change('milestone_id');
create or replace trigger pge_log after insert or update or delete on public.reasons
  for each row execute function public.pge_log_change('reason_id');

-- 新しい順に p_limit 件。p_before はその log_id より前、p_initiative_id はそのプロジェクト（中のタスクも含む）だけ
create or replace function public.pge_logs(p_initiative_id text default null, p_before bigint default null, p_limit integer default 200) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
    case when l.action = 'replace' then to_jsonb(l) - 'before' else to_jsonb(l) end
      || jsonb_build_object('reason', c.reason, 'reason_note', c.note) order by l.log_id desc), '[]')
  from (
    select * from public.change_logs
    where (p_initiative_id is null or initiative_id = p_initiative_id) and (p_before is null or log_id < p_before)
    order by log_id desc limit least(greatest(p_limit, 1), 1001)
  ) l left join public.change_reasons c on c.log_id = l.log_id;
$$;

-- 変更ログに理由を付ける（p_reason が null なら外す）
create or replace function public.pge_set_reason(p_log_ids bigint[], p_reason text, p_note text default '') returns integer
language plpgsql set search_path = '' as $$
declare v_count integer;
begin
  if p_reason is null then
    delete from public.change_reasons where log_id = any (p_log_ids);
  else
    insert into public.change_reasons (log_id, reason, note)
      select l.log_id, p_reason, coalesce(p_note, '') from public.change_logs l where l.log_id = any (p_log_ids)
      on conflict (log_id) do update set reason = excluded.reason, note = excluded.note, updated_at = now();
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ─── 変わった分だけをまとめて書く（途中で失敗したら、全部なかったことになる） ───────────
-- p_changes = {
--   "upserts": { "initiatives": [ {行}, … ], … },   足す・書き換える行
--   "deletes": { "initiatives": [ "id", … ], … },   消す行
--   "me_member_id": "…" または null,                 変わったときだけ入れる
--   "stall_rule": { "slowing_days": 5, "stalled_days": 7, "overdue_level": "stalled" },  変わったときだけ入れる
--   "replace": true,                                 全部を入れ替える（取り込み・初期化）
--   "expect_empty": true                             空のときだけ入れる（初めの取り込み）
-- }

create or replace function public.pge_apply(p_changes jsonb) returns timestamptz
language plpgsql set search_path = '' as $$
declare
  u jsonb := coalesce(p_changes -> 'upserts', '{}');
  d jsonb := coalesce(p_changes -> 'deletes', '{}');
  r jsonb := p_changes -> 'stall_rule';
  v_old jsonb;
  v_saved timestamptz;
begin
  -- 同時に来た保存は順番に処理する
  perform 1 from public.app_settings where id = 1 for update;

  if coalesce((p_changes ->> 'expect_empty')::boolean, false) and exists (select 1 from public.categories) then
    raise exception 'pge_not_empty';
  end if;

  if coalesce((p_changes ->> 'replace')::boolean, false) then
    insert into public.change_logs (action, table_name, title, before, after) values ('replace', 'all', '全データ', public.pge_load(),
      jsonb_build_object('initiatives', jsonb_array_length(coalesce(u -> 'initiatives', '[]')),
        'initiative_tasks', jsonb_array_length(coalesce(u -> 'initiative_tasks', '[]')),
        'milestones', jsonb_array_length(coalesce(u -> 'milestones', '[]'))));
    perform set_config('pge.skip_log', 'on', true);
    delete from public.todos where todo_id is not null;
    delete from public.initiative_tasks where task_id is not null;
    delete from public.milestones where milestone_id is not null;
    delete from public.initiatives where initiative_id is not null;
    delete from public.lanes where lane_id is not null;
    delete from public.categories where category_id is not null;
    delete from public.members where member_id is not null;
    if u ? 'reasons' then delete from public.reasons where reason_id is not null; end if;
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
      ball_holder_id = excluded.ball_holder_id, start_date = excluded.start_date, due_date = excluded.due_date, sort_order = excluded.sort_order,
      updated_at = excluded.updated_at;

  insert into public.milestones
    select * from jsonb_populate_recordset(null::public.milestones, coalesce(u -> 'milestones', '[]'))
    on conflict (milestone_id) do update set
      title = excluded.title, date = excluded.date, category_id = excluded.category_id, lane_id = excluded.lane_id,
      note = excluded.note, updated_at = excluded.updated_at;

  -- ほかの PC で子タスクやメンバーが先に消えていたら、その分は入れない（ほかの変更の保存まで止めないため）
  insert into public.todos
    select t.* from jsonb_populate_recordset(null::public.todos, coalesce(u -> 'todos', '[]')) t
    where (t.task_id is null or exists (select 1 from public.initiative_tasks x where x.task_id = t.task_id))
      and (t.member_id is null or exists (select 1 from public.members m where m.member_id = t.member_id))
    on conflict (todo_id) do update set
      member_id = excluded.member_id, task_id = excluded.task_id, title = excluded.title, added_on = excluded.added_on,
      done_on = excluded.done_on, sort_order = excluded.sort_order, updated_at = excluded.updated_at;

  insert into public.reasons
    select * from jsonb_populate_recordset(null::public.reasons, coalesce(u -> 'reasons', '[]'))
    on conflict (reason_id) do update set name = excluded.name, has_note = excluded.has_note, sort_order = excluded.sort_order;

  if p_changes ? 'me_member_id' then
    update public.app_settings set me_member_id = p_changes ->> 'me_member_id' where id = 1;
  end if;

  if jsonb_typeof(r) = 'object' then
    v_old := public.pge_load() -> 'stall_rule';
    r := v_old || r;
    update public.app_settings set slowing_days = (r ->> 'slowing_days')::integer, stalled_days = (r ->> 'stalled_days')::integer,
      overdue_level = r ->> 'overdue_level' where id = 1;
    -- 全部の入れ替えのときは、入れ替えの1行に含める
    if r <> v_old and not coalesce((p_changes ->> 'replace')::boolean, false) then
      insert into public.change_logs (action, table_name, title, before, after)
        select 'update', 'stall_rule', '滞留の判定ルール', jsonb_object_agg(e.key, v_old -> e.key), jsonb_object_agg(e.key, e.value)
          from jsonb_each(r) e where e.value is distinct from v_old -> e.key;
    end if;
  end if;

  delete from public.todos where todo_id in (select jsonb_array_elements_text(coalesce(d -> 'todos', '[]')));
  delete from public.reasons where reason_id in (select jsonb_array_elements_text(coalesce(d -> 'reasons', '[]')));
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
  foreach t in array array['categories', 'lanes', 'members', 'initiatives', 'initiative_tasks', 'milestones', 'todos', 'reasons', 'change_reasons', 'app_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- 変更ログは足すことと読むことだけ（書き換え・削除はできない）
alter table public.change_logs enable row level security;
revoke all on public.change_logs from anon, authenticated, service_role;
grant select, insert on public.change_logs to service_role;

revoke all on function public.pge_load() from public, anon, authenticated;
revoke all on function public.pge_apply(jsonb) from public, anon, authenticated;
revoke all on function public.pge_logs(text, bigint, integer) from public, anon, authenticated;
revoke all on function public.pge_set_reason(bigint[], text, text) from public, anon, authenticated;
revoke all on function public.pge_log_change() from public, anon, authenticated;
grant execute on function public.pge_load() to service_role;
grant execute on function public.pge_logs(text, bigint, integer) to service_role;
grant execute on function public.pge_set_reason(bigint[], text, text) to service_role;
grant execute on function public.pge_apply(jsonb) to service_role;

notify pgrst, 'reload schema';

-- 新しい版が入ったかは、2つ目の列（はじめは9件）で確かめる
select '準備ができました' as result,
  (select count(*) from public.reasons) as "変更理由の選択肢の件数",
  (select count(*) from public.todos) as "「今日」の件数",
  (select count(*) from public.initiatives) as "プロジェクトの件数",
  (select count(*) from public.initiative_tasks) as "タスクの件数";
