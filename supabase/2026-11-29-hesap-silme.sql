-- GazOnRide · Hesabımı sil (Google Play: in-app account deletion)
-- Run once in Supabase → SQL Editor. Safe to run again.
--
-- delete_my_account(): the signed-in member deletes their own account.
-- Removes every row in the public schema that belongs to the member (any
-- foreign key to auth.users or public.profiles, and uuid columns named
-- user_id / owner_id / author_id / created_by), their profile, and finally
-- the login itself (auth.users). Several passes, because rows can depend on
-- each other (e.g. comments on the member's own shared routes).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t record;
  pass int;
  left_over int;
begin
  if uid is null then
    raise exception 'Giriş yapılmamış';
  end if;

  for pass in 1..4 loop
    left_over := 0;
    for t in
      select distinct c.relname as tbl, a.attname as col
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
      where k.contype = 'f' and array_length(k.conkey, 1) = 1
        and k.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
        and c.relname <> 'profiles'
      union
      select c.relname, a.attname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid and c.relkind = 'r'
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      where a.attname in ('user_id', 'owner_id', 'author_id', 'created_by')
        and a.atttypid = 'uuid'::regtype and not a.attisdropped
        and c.relname <> 'profiles'
    loop
      begin
        execute format('delete from public.%I where %I = $1', t.tbl, t.col) using uid;
      exception when foreign_key_violation then
        left_over := left_over + 1;  -- something else still points at it: next pass
      end;
    end loop;
    exit when left_over = 0;
  end loop;

  delete from public.profiles where id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
