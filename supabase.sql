-- Libra: tabela de sincronização (só blocos criptografados)
create table if not exists public.libra_sync (
  id text primary key,
  ver bigint not null default 0,
  data text not null,
  updated_at timestamptz not null default now()
);
alter table public.libra_sync enable row level security;
revoke all on table public.libra_sync from anon, authenticated;

-- buscar (precisa do código)
create or replace function public.libra_get(p_id text)
returns table(ver bigint, data text, updated_at timestamptz)
language sql security definer set search_path = public as $$
  select ver, data, updated_at from libra_sync
  where id = p_id and length(p_id) >= 32;
$$;

-- salvar (com controle de versão contra conflito)
create or replace function public.libra_put(p_id text, p_data text, p_ver bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare cur bigint;
begin
  if length(p_id) < 32 or length(p_data) > 5000000 then
    raise exception 'invalid';
  end if;
  select ver into cur from libra_sync where id = p_id for update;
  if cur is null then
    insert into libra_sync(id, ver, data) values (p_id, 1, p_data);
    return 1;
  end if;
  if cur <> p_ver then return -cur; end if;  -- conflito
  update libra_sync set ver = cur + 1, data = p_data, updated_at = now()
  where id = p_id;
  return cur + 1;
end $$;

grant execute on function public.libra_get(text) to anon;
grant execute on function public.libra_put(text, text, bigint) to anon;
