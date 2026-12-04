-- Banco do app "Meus gastos".
-- Cada lançamento fica guardado CIFRADO (só abre com a sua senha, no seu aparelho).
-- Ninguém lê nem grava nas tabelas direto: só pelas funções ler/salvar, que exigem a chave tirada da senha.

create extension if not exists pgcrypto with schema extensions;

create sequence if not exists public.docs_versao;

create table if not exists public.docs (
  id text primary key check (length(id) <= 60),
  blob text not null check (length(blob) <= 200000),
  apagado boolean not null default false,
  versao bigint not null default nextval('public.docs_versao')
);

create table if not exists public.chave (
  id int primary key default 1 check (id = 1),
  hash text not null
);

alter table public.docs enable row level security;
alter table public.chave enable row level security;
-- sem nenhuma "policy": acesso direto às tabelas fica fechado para todo mundo

create or replace function public._gs_ok(token text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.chave where hash = encode(extensions.digest(token, 'sha256'), 'hex'));
$$;
revoke all on function public._gs_ok(text) from public, anon, authenticated;

-- primeira vez: grava a chave (só funciona enquanto não existe nenhuma)
create or replace function public.gs_iniciar(token text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(token) <> 64 then raise exception 'chave invalida'; end if;
  if exists (select 1 from public.chave) then return public._gs_ok(token); end if;
  insert into public.chave (id, hash) values (1, encode(extensions.digest(token, 'sha256'), 'hex'));
  return true;
end $$;

create or replace function public.gs_ler(token text, desde bigint default 0)
returns table (id text, blob text, apagado boolean, versao bigint)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public._gs_ok(token) then raise exception 'senha'; end if;
  return query select d.id, d.blob, d.apagado, d.versao from public.docs d where d.versao > coalesce(desde, 0) order by d.versao;
end $$;

create or replace function public.gs_salvar(token text, p_id text, p_blob text, p_apagado boolean default false)
returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v bigint;
begin
  if not public._gs_ok(token) then raise exception 'senha'; end if;
  insert into public.docs (id, blob, apagado, versao) values (p_id, p_blob, p_apagado, nextval('public.docs_versao'))
  on conflict (id) do update set blob = excluded.blob, apagado = excluded.apagado, versao = nextval('public.docs_versao')
  returning docs.versao into v;
  return v;
end $$;

revoke all on function public.gs_iniciar(text), public.gs_ler(text, bigint), public.gs_salvar(text, text, text, boolean) from public;
grant execute on function public.gs_iniciar(text), public.gs_ler(text, bigint), public.gs_salvar(text, text, text, boolean) to anon;
revoke all on public.docs, public.chave from anon, authenticated;
