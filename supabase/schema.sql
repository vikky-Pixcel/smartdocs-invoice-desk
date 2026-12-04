create table public.desk_invoices(id text primary key, record jsonb not null);
create table public.desk_events(seq bigint generated always as identity primary key, event jsonb not null);
create table public.desk_revision(singleton boolean primary key check(singleton), revision bigint not null);
insert into public.desk_revision values(true,0);
create table public.desk_uploads(id uuid primary key, owner_hash text not null, network_hash text not null, file_hash text not null, created_at timestamptz not null default now());
create index desk_uploads_network_time on public.desk_uploads(network_hash,created_at);
create index desk_uploads_owner on public.desk_uploads(owner_hash);
create table public.desk_clerks(user_id uuid primary key references auth.users(id));
alter table public.desk_invoices enable row level security;
alter table public.desk_events enable row level security;
alter table public.desk_revision enable row level security;
alter table public.desk_uploads enable row level security;
alter table public.desk_clerks enable row level security;
revoke all on public.desk_invoices,public.desk_events,public.desk_revision,public.desk_uploads,public.desk_clerks from anon,authenticated,public;
grant select,insert,update on public.desk_invoices,public.desk_events,public.desk_revision,public.desk_uploads,public.desk_clerks to service_role;
grant usage on sequence public.desk_events_seq_seq to service_role;
create function public.desk_snapshot() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('revision', revision,'records',coalesce((select jsonb_agg(record order by record->>'at',id) from public.desk_invoices),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(event order by seq) from public.desk_events),'[]'::jsonb)) from public.desk_revision where singleton
$$;
create function public.desk_commit(expected bigint, changes jsonb, additions jsonb) returns boolean language plpgsql set search_path='' as $$
begin
 update public.desk_revision set revision=revision+1 where singleton and revision=expected;
 if not found then return false; end if;
 insert into public.desk_invoices(id,record) select value->>'id',value from jsonb_array_elements(changes)
 on conflict(id) do update set record=excluded.record;
 insert into public.desk_events(event) select value from jsonb_array_elements(additions);
 return true;
end $$;
create function public.desk_reserve(doc uuid, owner_key text, network_key text, fingerprint text) returns integer language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(network_key,0));
 if exists(select 1 from public.desk_uploads where id=doc and owner_hash=owner_key and file_hash=fingerprint) then return 200; end if;
 if (select count(*) from public.desk_uploads where network_hash=network_key and created_at>now()-interval '1 hour')>=20 then return 429; end if;
 insert into public.desk_uploads(id,owner_hash,network_hash,file_hash) values(doc,owner_key,network_key,fingerprint) on conflict do nothing;
 if not found then return 409; end if;
 return 201;
end $$;
revoke all on function public.desk_snapshot(),public.desk_commit(bigint,jsonb,jsonb),public.desk_reserve(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.desk_snapshot(),public.desk_commit(bigint,jsonb,jsonb),public.desk_reserve(uuid,text,text,text) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('invoice-originals','invoice-originals',false,10485760,array['application/pdf','image/png','image/jpeg']);
create table public.desk_backend_keys(hash text primary key);
alter table public.desk_backend_keys enable row level security;
revoke all on public.desk_backend_keys from public,anon,authenticated;
grant select on public.desk_backend_keys to service_role;
