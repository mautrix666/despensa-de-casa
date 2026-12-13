-- Despensa de Casa compartilhada
create extension if not exists pgcrypto;

create table if not exists public.despensa_casas (
  id uuid primary key default gen_random_uuid(),
  codigo_hash text not null unique,
  nome text not null default 'Minha casa',
  created_at timestamptz not null default now()
);

create table if not exists public.despensa_itens (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.despensa_casas(id) on delete cascade,
  nome text not null,
  nome_norm text not null,
  quantidade numeric not null default 1,
  unidade text not null default 'un',
  status text not null default 'tem' check (status in ('tem','pouco','acabou')),
  preco numeric,
  loja text,
  qtd_comprar numeric not null default 1,
  atualizado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (casa_id, nome_norm)
);

create table if not exists public.despensa_notas (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.despensa_casas(id) on delete cascade,
  chave text not null,
  loja text,
  emitida_em text,
  total numeric,
  itens jsonb not null default '[]'::jsonb,
  importada_por text,
  created_at timestamptz not null default now(),
  unique (casa_id, chave)
);

alter table public.despensa_casas enable row level security;
alter table public.despensa_itens enable row level security;
alter table public.despensa_notas enable row level security;
-- Sem policies: anon/authenticated nao acessam as tabelas direto.
-- Todo acesso passa pelas funcoes abaixo, que exigem o codigo da casa.
revoke all on public.despensa_casas, public.despensa_itens, public.despensa_notas from anon, authenticated;

create or replace function public.despensa_hash(p_codigo text)
returns text language sql immutable as
$$ select encode(extensions.digest(convert_to(lower(trim(p_codigo)), 'UTF8'), 'sha256'), 'hex') $$;

create or replace function public.despensa_norm(p_nome text)
returns text language sql immutable as
$$ select regexp_replace(lower(trim(p_nome)), '\s+', ' ', 'g') $$;

create or replace function public.despensa_casa_id(p_codigo text)
returns uuid language sql stable security definer set search_path = public as
$$ select id from public.despensa_casas where codigo_hash = public.despensa_hash(p_codigo) $$;

create or replace function public.despensa_criar_casa(p_codigo text, p_nome text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if length(trim(coalesce(p_codigo,''))) < 6 then
    return jsonb_build_object('ok', false, 'erro', 'O código precisa ter pelo menos 6 caracteres.');
  end if;
  insert into public.despensa_casas (codigo_hash, nome)
  values (public.despensa_hash(p_codigo), coalesce(nullif(trim(p_nome),''), 'Minha casa'))
  on conflict (codigo_hash) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('ok', false, 'erro', 'Esse código já existe. Use Entrar, ou escolha outro código.');
  end if;
  return jsonb_build_object('ok', true, 'casa_id', v_id);
end $$;

create or replace function public.despensa_estado(p_codigo text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_casa public.despensa_casas%rowtype;
begin
  select * into v_casa from public.despensa_casas
   where codigo_hash = public.despensa_hash(p_codigo);
  if not found then
    return jsonb_build_object('ok', false, 'erro', 'Código da casa não encontrado.');
  end if;
  return jsonb_build_object(
    'ok', true,
    'casa', jsonb_build_object('nome', v_casa.nome),
    'itens', coalesce((select jsonb_agg(to_jsonb(i) - 'casa_id' - 'nome_norm' order by i.nome)
                         from public.despensa_itens i where i.casa_id = v_casa.id), '[]'::jsonb),
    'notas', coalesce((select jsonb_agg(to_jsonb(n) - 'casa_id' order by n.created_at desc)
                         from public.despensa_notas n where n.casa_id = v_casa.id), '[]'::jsonb)
  );
end $$;

create or replace function public.despensa_salvar_item(p_codigo text, p_item jsonb, p_usuario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_casa uuid; v_id uuid;
begin
  v_casa := public.despensa_casa_id(p_codigo);
  if v_casa is null then return jsonb_build_object('ok', false, 'erro', 'Código inválido.'); end if;
  if nullif(trim(coalesce(p_item->>'nome','')),'') is null then
    return jsonb_build_object('ok', false, 'erro', 'Item sem nome.');
  end if;
  insert into public.despensa_itens
    (id, casa_id, nome, nome_norm, quantidade, unidade, status, preco, loja, qtd_comprar, atualizado_por, updated_at)
  values (
    coalesce(nullif(p_item->>'id','')::uuid, gen_random_uuid()),
    v_casa, trim(p_item->>'nome'), public.despensa_norm(p_item->>'nome'),
    coalesce((p_item->>'quantidade')::numeric, 1),
    coalesce(nullif(p_item->>'unidade',''), 'un'),
    coalesce(nullif(p_item->>'status',''), 'tem'),
    nullif(p_item->>'preco','')::numeric,
    nullif(p_item->>'loja',''),
    coalesce((p_item->>'qtd_comprar')::numeric, 1),
    p_usuario, now())
  on conflict (casa_id, nome_norm) do update set
    nome = excluded.nome,
    quantidade = excluded.quantidade,
    unidade = excluded.unidade,
    status = excluded.status,
    preco = coalesce(excluded.preco, public.despensa_itens.preco),
    loja = coalesce(excluded.loja, public.despensa_itens.loja),
    qtd_comprar = excluded.qtd_comprar,
    atualizado_por = excluded.atualizado_por,
    updated_at = now()
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.despensa_excluir_itens(p_codigo text, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_casa uuid; v_n int;
begin
  v_casa := public.despensa_casa_id(p_codigo);
  if v_casa is null then return jsonb_build_object('ok', false, 'erro', 'Código inválido.'); end if;
  delete from public.despensa_itens where casa_id = v_casa and id = any(p_ids);
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'excluidos', v_n);
end $$;

create or replace function public.despensa_importar_nota(p_codigo text, p_nota jsonb, p_itens jsonb, p_usuario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_casa uuid; v_nota uuid; it jsonb;
begin
  v_casa := public.despensa_casa_id(p_codigo);
  if v_casa is null then return jsonb_build_object('ok', false, 'erro', 'Código inválido.'); end if;
  insert into public.despensa_notas (casa_id, chave, loja, emitida_em, total, itens, importada_por)
  values (v_casa, p_nota->>'chave', nullif(p_nota->>'loja',''), nullif(p_nota->>'emitida_em',''),
          nullif(p_nota->>'total','')::numeric, coalesce(p_itens,'[]'::jsonb), p_usuario)
  on conflict (casa_id, chave) do nothing
  returning id into v_nota;
  if v_nota is null then
    return jsonb_build_object('ok', false, 'erro', 'Essa nota já foi importada.');
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens,'[]'::jsonb)) loop
    insert into public.despensa_itens
      (casa_id, nome, nome_norm, quantidade, unidade, status, preco, loja, qtd_comprar, atualizado_por, updated_at)
    values (v_casa, trim(it->>'nome'), public.despensa_norm(it->>'nome'),
      coalesce((it->>'quantidade')::numeric,1), coalesce(nullif(it->>'unidade',''),'un'), 'tem',
      nullif(it->>'preco','')::numeric, nullif(p_nota->>'loja',''), 1, p_usuario, now())
    on conflict (casa_id, nome_norm) do update set
      quantidade = public.despensa_itens.quantidade + excluded.quantidade,
      status = 'tem',
      preco = coalesce(excluded.preco, public.despensa_itens.preco),
      loja = coalesce(excluded.loja, public.despensa_itens.loja),
      atualizado_por = excluded.atualizado_por,
      updated_at = now();
  end loop;
  return jsonb_build_object('ok', true, 'nota_id', v_nota);
end $$;

revoke all on function public.despensa_hash(text), public.despensa_norm(text), public.despensa_casa_id(text) from public, anon, authenticated;
grant execute on function public.despensa_criar_casa(text,text) to anon, authenticated;
grant execute on function public.despensa_estado(text) to anon, authenticated;
grant execute on function public.despensa_salvar_item(text,jsonb,text) to anon, authenticated;
grant execute on function public.despensa_excluir_itens(text,uuid[]) to anon, authenticated;
grant execute on function public.despensa_importar_nota(text,jsonb,jsonb,text) to anon, authenticated;
