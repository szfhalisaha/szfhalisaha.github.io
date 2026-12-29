create table public.szf_weekly_award_votes_v480 (
 match_id uuid not null references public.szf_matches(id) on delete cascade,
 voter_id uuid not null references auth.users(id) on delete cascade,
 category text not null check (category in ('goal','assist')),
 event_id uuid not null references public.szf_match_events_v53(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(match_id,voter_id,category)
);
alter table public.szf_weekly_award_votes_v480 enable row level security;
revoke all on public.szf_weekly_award_votes_v480 from public, anon, authenticated;
create index szf_weekly_award_votes_event_v480 on public.szf_weekly_award_votes_v480(event_id);
create or replace function public.szf_weekly_awards_state_v480(p_match uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); m public.szf_matches%rowtype; mv jsonb; k text; n integer; best integer; winners jsonb; result jsonb:='{}'; opened boolean; ended boolean;
begin
 if uid is null then raise exception 'Giriş yapmalısın'; end if;
 select * into m from public.szf_matches where id=p_match;
 if not found or m.match_date < timestamptz '2026-12-29 00:00:00+03' then return '{}'::jsonb; end if;
 mv:=public.szf_mvp_state_v130(p_match);
 opened:=coalesce((mv->>'open')::boolean,false) and m.status='completed';
 ended:=coalesce((mv->>'finished')::boolean,false);
 foreach k in array array['goal','assist'] loop
  select count(*)::integer into n from public.szf_weekly_award_votes_v480 where match_id=p_match and category=k;
  winners:='[]'::jsonb;
  if ended then
   with tally as (select event_id,count(*) votes from public.szf_weekly_award_votes_v480 where match_id=p_match and category=k group by event_id)
   select coalesce(jsonb_agg(event_id order by event_id),'[]'::jsonb) into winners from tally where votes=(select max(votes) from tally);
  end if;
  result:=result||jsonb_build_object(k,jsonb_build_object('voted',exists(select 1 from public.szf_weekly_award_votes_v480 where match_id=p_match and category=k and voter_id=uid),'vote_count',n,'winners',winners));
 end loop;
 return result||jsonb_build_object('enabled',true,'open',opened,'finished',ended,'eligible',coalesce((mv->>'eligible')::boolean,false),'deadline',mv->'deadline','eligible_count',mv->'eligible_count');
end $$;
create or replace function public.szf_weekly_awards_cast_v480(p_match uuid,p_category text,p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); st jsonb; e public.szf_match_events_v53%rowtype;
begin
 if uid is null then raise exception 'Giriş yapmalısın'; end if;
 if p_category is null or p_category not in ('goal','assist') then raise exception 'Geçersiz kategori'; end if;
 st:=public.szf_weekly_awards_state_v480(p_match);
 if not coalesce((st->>'open')::boolean,false) then raise exception 'Oylama açık değil'; end if;
 if not coalesce((st->>'eligible')::boolean,false) then raise exception 'Yalnızca maçın katılımcıları oy verebilir'; end if;
 select * into e from public.szf_match_events_v53 where id=p_event and match_id=p_match and kind=p_category;
 if not found then raise exception 'Geçersiz gol veya asist'; end if;
 if e.player_id=uid or exists(select 1 from public.szf_guest_players_v53 where id=e.guest_id and match_id=p_match and linked_user_id=uid) then raise exception 'Kendi golüne veya asistine oy veremezsin'; end if;
 insert into public.szf_weekly_award_votes_v480(match_id,voter_id,category,event_id) values(p_match,uid,p_category,p_event)
 on conflict(match_id,voter_id,category) do nothing;
 if not found then raise exception 'Bu kategoride zaten oy kullandın'; end if;
end $$;
revoke all on function public.szf_weekly_awards_state_v480(uuid) from public, anon, authenticated;
revoke all on function public.szf_weekly_awards_cast_v480(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.szf_weekly_awards_state_v480(uuid) to authenticated;
grant execute on function public.szf_weekly_awards_cast_v480(uuid,text,uuid) to authenticated;