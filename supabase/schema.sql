-- =====================================================================
--  Voicy — full database schema
--  Paste this whole file into Supabase → SQL Editor → Run. Run it once
--  on a new project. It is safe to run again: it only creates what is missing.
-- =====================================================================

-- ---------- profiles ----------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text,
  bio text,
  avatar_url text,
  followers_count int not null default 0,
  following_count int not null default 0,
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  constraint username_format check (username ~ '^[a-z0-9_.]{3,24}$')
);

-- ---------- voices (posts and 24h moments) ----------
create table if not exists public.voice_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  kind text not null default 'post' check (kind in ('post', 'moment')),
  audio_url text not null,
  duration int not null check (duration between 1 and 300),
  title text check (char_length(title) <= 120),
  transcript text check (char_length(transcript) <= 4000),
  tags text[] not null default '{}',
  likes_count int not null default 0,
  replies_count int not null default 0,
  reports_count int not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists voice_posts_created on public.voice_posts (created_at desc);
create index if not exists voice_posts_user on public.voice_posts (user_id, created_at desc);
create index if not exists voice_posts_tags on public.voice_posts using gin (tags);

create table if not exists public.voice_replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.voice_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  audio_url text not null,
  duration int not null check (duration between 1 and 300),
  transcript text check (char_length(transcript) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists voice_replies_post on public.voice_replies (post_id, created_at);

create table if not exists public.post_likes (
  post_id uuid not null references public.voice_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_likes_user on public.post_likes (user_id);

create table if not exists public.followers (
  follower_id uuid not null references public.profiles(user_id) on delete cascade,
  following_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index if not exists followers_following on public.followers (following_id);

create table if not exists public.bookmarks (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  post_id uuid not null references public.voice_posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.post_plays (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  post_id uuid not null references public.voice_posts(id) on delete cascade,
  position_seconds int not null default 0,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  actor_id uuid not null references public.profiles(user_id) on delete cascade,
  type text not null,
  post_id uuid references public.voice_posts(id) on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on public.notifications (user_id, created_at desc);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  participant_1 uuid not null references public.profiles(user_id) on delete cascade,
  participant_2 uuid not null references public.profiles(user_id) on delete cascade,
  last_message_at timestamptz not null default now(),
  last_message_text text,
  created_at timestamptz not null default now(),
  unique (participant_1, participant_2),
  check (participant_1 < participant_2)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(user_id) on delete cascade,
  type text not null default 'text' check (type in ('text', 'voice')),
  content text check (char_length(content) <= 1000),
  audio_url text,
  duration int,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists messages_conv on public.messages (conversation_id, created_at);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(user_id) on delete cascade,
  blocked_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(user_id) on delete cascade,
  post_id uuid references public.voice_posts(id) on delete cascade,
  reported_user_id uuid references public.profiles(user_id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (reporter_id, post_id)
);

-- =====================================================================
--  Triggers
-- =====================================================================

-- New account → profile with a temporary username
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, username, display_name, avatar_url)
  values (
    new.id,
    'voice_' || substr(replace(new.id::text, '-', ''), 1, 10),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, ''), '@', 1)),
    nullif(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture', ''), '')
  )
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Likes: count + notification
create or replace function public.on_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if tg_op = 'INSERT' then
    update voice_posts set likes_count = likes_count + 1 where id = new.post_id returning user_id into owner;
    if owner is not null and owner <> new.user_id then
      insert into notifications (user_id, actor_id, type, post_id) values (owner, new.user_id, 'like', new.post_id);
    end if;
    return new;
  else
    update voice_posts set likes_count = greatest(0, likes_count - 1) where id = old.post_id;
    return old;
  end if;
end $$;
drop trigger if exists trg_like on public.post_likes;
create trigger trg_like after insert or delete on public.post_likes for each row execute function public.on_like();

-- Replies: count + notification
create or replace function public.on_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if tg_op = 'INSERT' then
    update voice_posts set replies_count = replies_count + 1 where id = new.post_id returning user_id into owner;
    if owner is not null and owner <> new.user_id then
      insert into notifications (user_id, actor_id, type, post_id) values (owner, new.user_id, 'reply', new.post_id);
    end if;
    return new;
  else
    update voice_posts set replies_count = greatest(0, replies_count - 1) where id = old.post_id;
    return old;
  end if;
end $$;
drop trigger if exists trg_reply on public.voice_replies;
create trigger trg_reply after insert or delete on public.voice_replies for each row execute function public.on_reply();

-- Follows: counts + notification
create or replace function public.on_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update profiles set followers_count = followers_count + 1 where user_id = new.following_id;
    update profiles set following_count = following_count + 1 where user_id = new.follower_id;
    insert into notifications (user_id, actor_id, type) values (new.following_id, new.follower_id, 'follow');
    return new;
  else
    update profiles set followers_count = greatest(0, followers_count - 1) where user_id = old.following_id;
    update profiles set following_count = greatest(0, following_count - 1) where user_id = old.follower_id;
    return old;
  end if;
end $$;
drop trigger if exists trg_follow on public.followers;
create trigger trg_follow after insert or delete on public.followers for each row execute function public.on_follow();

-- Messages: keep the conversation list fresh
create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update conversations
     set last_message_at = new.created_at,
         last_message_text = case when new.type = 'voice' then '🎙️ הודעה קולית' else left(new.content, 80) end
   where id = new.conversation_id;
  return new;
end $$;
drop trigger if exists trg_message on public.messages;
create trigger trg_message after insert on public.messages for each row execute function public.on_message();

-- Reports: three different people → the voice is hidden until reviewed
create or replace function public.on_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.post_id is not null then
    update voice_posts set reports_count = reports_count + 1,
           hidden = hidden or reports_count + 1 >= 3
     where id = new.post_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_report on public.reports;
create trigger trg_report after insert on public.reports for each row execute function public.on_report();

-- Users may only change these profile fields themselves
create or replace function public.guard_profile() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.followers_count := old.followers_count;
    new.following_count := old.following_count;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_profile on public.profiles;
create trigger trg_guard_profile before update on public.profiles for each row execute function public.guard_profile();

create or replace function public.guard_post() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.likes_count := old.likes_count;
    new.replies_count := old.replies_count;
    new.reports_count := old.reports_count;
    new.hidden := old.hidden;
    new.user_id := old.user_id;
    new.audio_url := old.audio_url;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_post on public.voice_posts;
create trigger trg_guard_post before update on public.voice_posts for each row execute function public.guard_post();

-- =====================================================================
--  Row level security
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.voice_posts enable row level security;
alter table public.voice_replies enable row level security;
alter table public.post_likes enable row level security;
alter table public.followers enable row level security;
alter table public.bookmarks enable row level security;
alter table public.post_plays enable row level security;
alter table public.notifications enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.user_blocks enable row level security;
alter table public.reports enable row level security;

do $$ begin
  -- profiles
  drop policy if exists "profiles read" on public.profiles;
  create policy "profiles read" on public.profiles for select using (true);
  drop policy if exists "profiles update own" on public.profiles;
  create policy "profiles update own" on public.profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

  -- voices
  drop policy if exists "posts read" on public.voice_posts;
  create policy "posts read" on public.voice_posts for select using (not hidden or auth.uid() = user_id);
  drop policy if exists "posts insert own" on public.voice_posts;
  create policy "posts insert own" on public.voice_posts for insert with check (auth.uid() = user_id);
  drop policy if exists "posts update own" on public.voice_posts;
  create policy "posts update own" on public.voice_posts for update using (auth.uid() = user_id);
  drop policy if exists "posts delete own" on public.voice_posts;
  create policy "posts delete own" on public.voice_posts for delete using (auth.uid() = user_id);

  -- replies (the voice's owner may also remove replies on it)
  drop policy if exists "replies read" on public.voice_replies;
  create policy "replies read" on public.voice_replies for select using (true);
  drop policy if exists "replies insert own" on public.voice_replies;
  create policy "replies insert own" on public.voice_replies for insert with check (auth.uid() = user_id);
  drop policy if exists "replies delete" on public.voice_replies;
  create policy "replies delete" on public.voice_replies for delete using (
    auth.uid() = user_id or auth.uid() = (select p.user_id from public.voice_posts p where p.id = post_id));

  -- likes / follows: public, written by yourself
  drop policy if exists "likes read" on public.post_likes;
  create policy "likes read" on public.post_likes for select using (true);
  drop policy if exists "likes write own" on public.post_likes;
  create policy "likes write own" on public.post_likes for insert with check (auth.uid() = user_id);
  drop policy if exists "likes delete own" on public.post_likes;
  create policy "likes delete own" on public.post_likes for delete using (auth.uid() = user_id);

  drop policy if exists "follows read" on public.followers;
  create policy "follows read" on public.followers for select using (true);
  drop policy if exists "follows write own" on public.followers;
  create policy "follows write own" on public.followers for insert with check (auth.uid() = follower_id);
  drop policy if exists "follows delete own" on public.followers;
  create policy "follows delete own" on public.followers for delete using (auth.uid() = follower_id);

  -- private to their owner
  drop policy if exists "bookmarks own" on public.bookmarks;
  create policy "bookmarks own" on public.bookmarks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  drop policy if exists "plays own" on public.post_plays;
  create policy "plays own" on public.post_plays for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  drop policy if exists "blocks own" on public.user_blocks;
  create policy "blocks own" on public.user_blocks for all using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);
  drop policy if exists "notifications read own" on public.notifications;
  create policy "notifications read own" on public.notifications for select using (auth.uid() = user_id);
  drop policy if exists "notifications update own" on public.notifications;
  create policy "notifications update own" on public.notifications for update using (auth.uid() = user_id);

  drop policy if exists "reports insert own" on public.reports;
  create policy "reports insert own" on public.reports for insert with check (auth.uid() = reporter_id);
  drop policy if exists "reports read own" on public.reports;
  create policy "reports read own" on public.reports for select using (auth.uid() = reporter_id);

  -- conversations and messages: only the two people in them
  drop policy if exists "convs member" on public.conversations;
  create policy "convs member" on public.conversations for select using (auth.uid() in (participant_1, participant_2));
  drop policy if exists "convs create" on public.conversations;
  create policy "convs create" on public.conversations for insert with check (auth.uid() in (participant_1, participant_2));

  drop policy if exists "messages read" on public.messages;
  create policy "messages read" on public.messages for select using (
    exists (select 1 from public.conversations c where c.id = conversation_id and auth.uid() in (c.participant_1, c.participant_2)));
  drop policy if exists "messages send" on public.messages;
  create policy "messages send" on public.messages for insert with check (
    auth.uid() = sender_id and exists (
      select 1 from public.conversations c where c.id = conversation_id and auth.uid() in (c.participant_1, c.participant_2)
        and not exists (select 1 from public.user_blocks b where b.blocker_id in (c.participant_1, c.participant_2) and b.blocked_id = auth.uid())));
  -- only the recipient may mark a message as read (and change nothing else: see the grant below)
  drop policy if exists "messages mark read" on public.messages;
  create policy "messages mark read" on public.messages for update to authenticated
    using (auth.uid() <> sender_id and exists (
      select 1 from public.conversations c where c.id = conversation_id and auth.uid() in (c.participant_1, c.participant_2)))
    with check (auth.uid() <> sender_id and exists (
      select 1 from public.conversations c where c.id = conversation_id and auth.uid() in (c.participant_1, c.participant_2)));
end $$;

revoke update on public.messages from anon, authenticated;
grant update (read) on public.messages to authenticated;

-- =====================================================================
--  Storage: public buckets for voices and avatars, each person writes
--  only inside their own folder and sees only their own folder.
--  Voice messages go to the private "dm" bucket, dm/<conversation id>/...,
--  which only the two people in the conversation can open.
-- =====================================================================
insert into storage.buckets (id, name, public) values ('voices', 'voices', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dm', 'dm', false, 10485760, array['audio/wav']) on conflict (id) do nothing;

do $$ begin
  drop policy if exists "voicy media read" on storage.objects;
  drop policy if exists "voicy media read own" on storage.objects;
  create policy "voicy media read own" on storage.objects for select to authenticated
    using (bucket_id in ('voices', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "dm read members" on storage.objects;
  create policy "dm read members" on storage.objects for select to authenticated
    using (bucket_id = 'dm' and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1] and auth.uid() in (c.participant_1, c.participant_2)));
  drop policy if exists "dm upload members" on storage.objects;
  create policy "dm upload members" on storage.objects for insert to authenticated
    with check (bucket_id = 'dm' and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1] and auth.uid() in (c.participant_1, c.participant_2)));
  drop policy if exists "voicy media upload own" on storage.objects;
  create policy "voicy media upload own" on storage.objects for insert to authenticated
    with check (bucket_id in ('voices', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "voicy media update own" on storage.objects;
  create policy "voicy media update own" on storage.objects for update to authenticated
    using (bucket_id in ('voices', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "voicy media delete own" on storage.objects;
  create policy "voicy media delete own" on storage.objects for delete to authenticated
    using (bucket_id in ('voices', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);
end $$;

-- =====================================================================
--  Realtime for messages and notifications
-- =====================================================================
do $$ begin
  begin alter publication supabase_realtime add table public.messages; exception when others then null; end;
  begin alter publication supabase_realtime add table public.notifications; exception when others then null; end;
  begin alter publication supabase_realtime add table public.conversations; exception when others then null; end;
end $$;
