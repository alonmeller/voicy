-- =====================================================================
--  Voicy — security fix, December 2026
--  Paste this whole file into Supabase → SQL Editor → Run, once.
--  It is safe to run again.
--
--  1. Voice messages move to a private bucket ("dm") that only the two
--     people in the conversation can open.
--  2. Nobody can list other people's files in the public buckets.
--  3. Only the person who received a message can mark it as read, and
--     nobody can change what someone else wrote.
-- =====================================================================

-- ---------- 1. private bucket for voice messages ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dm', 'dm', false, 10485760, array['audio/wav'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

do $$ begin
  -- ---------- 2. public buckets: each person sees only their own folder ----------
  drop policy if exists "voicy media read" on storage.objects;
  drop policy if exists "voicy media read own" on storage.objects;
  create policy "voicy media read own" on storage.objects for select to authenticated
    using (bucket_id in ('voices', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);

  -- voice messages live in dm/<conversation id>/<file>.wav
  drop policy if exists "dm read members" on storage.objects;
  create policy "dm read members" on storage.objects for select to authenticated
    using (bucket_id = 'dm' and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1]
         and auth.uid() in (c.participant_1, c.participant_2)));
  drop policy if exists "dm upload members" on storage.objects;
  create policy "dm upload members" on storage.objects for insert to authenticated
    with check (bucket_id = 'dm' and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1]
         and auth.uid() in (c.participant_1, c.participant_2)));
end $$;

-- ---------- 3. messages: the recipient may only mark them as read ----------
revoke update on public.messages from anon, authenticated;
grant update (read) on public.messages to authenticated;

do $$ begin
  drop policy if exists "messages mark read" on public.messages;
  create policy "messages mark read" on public.messages for update to authenticated
    using (auth.uid() <> sender_id and exists (
      select 1 from public.conversations c
       where c.id = conversation_id and auth.uid() in (c.participant_1, c.participant_2)))
    with check (auth.uid() <> sender_id and exists (
      select 1 from public.conversations c
       where c.id = conversation_id and auth.uid() in (c.participant_1, c.participant_2)));
end $$;

-- ---------- old voice messages ----------
-- Voice messages sent before this fix are still in the public "voices" bucket,
-- under <user>/dm/. Nobody can list them any more, but anyone who has the exact
-- address can still play them. This shows how many there are; delete them in
-- Storage → voices if you don't need them.
select count(*) as old_voice_messages
  from storage.objects
 where bucket_id = 'voices' and name like '%/dm/%';
