-- Preserve all existing wallet and legacy bet integers as tenths of the new point.
-- New coupons use the same ledger units. No existing balance or history is rewritten.
create table public.szf_coupons_v359 (
 id bigint generated always as identity primary key,
 user_id uuid not null references public.profiles(id) on delete cascade,
 match_id uuid references public.szf_matches(id) on delete set null,
 selections text[] not null,
 labels text[] not null,
 stake bigint not null check(stake>=1000),
 odds numeric not null,
 subset_odds jsonb not null,
 payout bigint,
 status text not null default 'pending' check(status in ('pending','won','lost','void')),
 placed_at timestamptz not null default now(),
 unique(user_id,match_id,selections)
);
alter table public.szf_coupons_v359 enable row level security;
revoke all on public.szf_coupons_v359 from public, anon, authenticated;
grant select(id,match_id,labels,stake,odds,payout,status,placed_at) on public.szf_coupons_v359 to authenticated;
create policy coupon_read_v359 on public.szf_coupons_v359 for select to authenticated using(user_id=(select auth.uid()));
create index szf_coupon_pending_v359 on public.szf_coupons_v359(match_id,id) where status='pending';

create function public.szf_score_pick_v359(k text,r integer,w integer)
returns boolean language sql immutable set search_path='' as $$
 select case split_part(k,':',1)
 when 'red' then r>w when 'white' then w>r when 'draw' then w=r
 when 'rd' then r>=w when 'wd' then w>=r when 'rw' then r<>w
 when 'over' then r+w>split_part(k,':',2)::int when 'under' then r+w<=split_part(k,':',2)::int
 when 'ro' then r>split_part(k,':',2)::int when 'ru' then r<=split_part(k,':',2)::int
 when 'wo' then w>split_part(k,':',2)::int when 'wu' then w<=split_part(k,':',2)::int
 when 'rm' then r-w between split_part(k,':',2)::int and split_part(k,':',3)::int
 when 'wm' then w-r between split_part(k,':',2)::int and split_part(k,':',3)::int
 when 'score' then r=split_part(k,':',2)::int and w=split_part(k,':',3)::int
 else false end
$$;

create function public.szf_bet_roster_v359(m uuid)
returns table(actor text, person text, team text, identity_key text, keeper boolean)
language sql stable set search_path='' as $$
 select 'p:'||p.player_id, f.display_name,p.team_color,'p:'||p.player_id,
 exists(select 1 from public.szf_match_goalkeepers g where g.match_id=m and g.player_id=p.player_id and g.team_color=p.team_color)
 from public.szf_participants p join public.profiles f on f.id=p.player_id where p.match_id=m and p.team_color in ('red','white')
 union all
 select 'g:'||g.id,g.display_name,g.team_color,coalesce('p:'||g.linked_user_id,'n:'||lower(trim(g.display_name))),false
 from public.szf_guest_players_v53 g where g.match_id=m and g.team_color in ('red','white')
 and not exists(select 1 from public.szf_participants p where p.match_id=m and p.player_id=g.linked_user_id and p.team_color in ('red','white'))
$$;

create function public.szf_bet_prop_v359(m uuid,k text)
returns boolean language sql stable set search_path='' as $$
 with choice as(select split_part(k,':',1) t,substring(k from position(':' in k)+1) a),
 roster as(select b.* from public.szf_bet_roster_v359(m) b,choice c where b.actor=c.a),
 events as(select count(*) filter(where e.kind='goal') g,count(*) filter(where e.kind='assist') a
 from public.szf_match_events_v53 e,roster b where e.match_id=m and
 (coalesce('p:'||e.player_id,'g:'||e.guest_id)=b.actor
 or (b.actor like 'p:%' and exists(select 1 from public.szf_guest_players_v53 x where x.id=e.guest_id and 'p:'||x.linked_user_id=b.actor)))),
 ballot as(select 'p:'||target_id actor from public.szf_mvp_votes_v53 where match_id=m union all select 'g:'||guest_id from public.szf_mvp_guest_votes_v109 where match_id=m),
 tally as(select actor,count(*) n from ballot group by actor)
 select case c.t
 when 'g1' then e.g>=1 when 'g2' then e.g>=2 when 'g3' then e.g>=3
 when 'a1' then e.a>=1 when 'a2' then e.a>=2 when 'ga' then e.g+e.a>=1
 when 'mvp' then case when exists(select 1 from tally) then exists(select 1 from tally z where z.actor=b.actor and z.n=(select max(n) from tally)) end
 when 'ko2' then b.keeper and a.conceded>2 when 'ku2' then b.keeper and a.conceded<=2
 when 'ko4' then b.keeper and a.conceded>4 when 'ku4' then b.keeper and a.conceded<=4
 when 'ko6' then b.keeper and a.conceded>6 when 'ku6' then b.keeper and a.conceded<=6
 when 'clean' then b.keeper and a.conceded=0 end
 from choice c cross join roster b cross join events e
 join lateral (select case b.team when 'red' then x.white_score else x.red_score end conceded from public.szf_matches x where id=m) a on true
$$;

create function public.szf_bet_grid_v359(m uuid)
returns table(r int,w int,p numeric) language sql stable set search_path='' as $$
 with h as(select red_score r,white_score w from public.szf_matches
 where id<>m and status='completed' and red_score>=0 and white_score>=0
 and match_date<(select match_date from public.szf_matches where id=m)
 order by match_date desc limit 20),
 strength as(select coalesce(avg(pc.overall_rating) filter(where b.team='red')-avg(pc.overall_rating) filter(where b.team='white'),0) d
 from public.szf_bet_roster_v359(m) b left join public.player_cards pc on 'p:'||pc.id=b.actor),
 weights as(select gr.r,gw.w,coalesce(sum(exp(-((gr.r-h.r-strength.d/6)^2+(gw.w-h.w+strength.d/6)^2)/8.0)),0)
 +0.32*exp(-((gr.r-6.5-strength.d/6)^2+(gw.w-6.5+strength.d/6)^2)/18.0) wt
 from generate_series(0,24) gr(r) cross join generate_series(0,24) gw(w) cross join strength left join h on true group by gr.r,gw.w,strength.d)
 select r,w,wt/sum(wt) over() from weights
$$;

create function public.szf_bet_markets_v359(m uuid)
returns table(key text,label text,category text,actor text,team text,prob numeric)
language sql stable set search_path='' as $$
 with scores as (
 select * from (values ('red','Kırmızılar kazanır','Maç sonucu'),('white','Beyazlar kazanır','Maç sonucu'),('draw','Beraberlik','Maç sonucu'),
 ('rd','Kırmızılar kaybetmez','Maç sonucu'),('wd','Beyazlar kaybetmez','Maç sonucu'),('rw','Beraberlik olmaz','Maç sonucu')) v(k,l,c)
 union all select d||':'||n, 'Toplam '||n||',5 '||case when d='over' then 'üst' else 'alt' end,'Toplam gol'
 from unnest(array['over','under']) d cross join unnest(array[9,11,13,15,17]) n
 union all select d||':'||n,case when left(d,1)='r' then 'Kırmızılar ' else 'Beyazlar ' end||n||',5 '||case when right(d,1)='o' then 'üst' else 'alt' end,'Takım golü'
 from unnest(array['ro','ru','wo','wu']) d cross join unnest(array[3,5,7]) n
 union all select d||':'||lo||':'||hi,case when d='rm' then 'Kırmızılar ' else 'Beyazlar ' end||l||' farkla kazanır','Galibiyet farkı'
 from unnest(array['rm','wm']) d cross join (values(1,1,'1'),(2,2,'2'),(3,4,'3–4'),(5,30,'5+')) f(lo,hi,l)
 union all select 'score:'||r||':'||w, 'Kırmızı '||r||' – '||w||' Beyaz','Doğru skor' from (
 select g.r,g.w from public.szf_bet_grid_v359(m) g order by p desc,r,w limit 20) s
 ), rr as materialized (select * from public.szf_bet_roster_v359(m)),
 history as materialized (
 select b.*,h.id mid from public.szf_matches h cross join lateral public.szf_bet_roster_v359(h.id) b
 where h.status='completed' and h.match_date<(select match_date from public.szf_matches where id=m)
 ),
 props as (
 select b.actor,b.person,b.team,d.t,d.l,d.c,d.pr
 from rr b cross join (values
 ('g1','gol atar','Oyuncu',0.38),('g2','en az 2 gol','Oyuncu',0.17),('g3','hat-trick','Oyuncu',0.08),
 ('a1','asist yapar','Oyuncu',0.30),('a2','en az 2 asist','Oyuncu',0.12),('ga','gol veya asist','Oyuncu',0.49),
 ('mvp','maçın adamı','Maçın adamı',0.075),
 ('ku2','2,5 alt gol yer','Kaleci',0.13),('ko2','2,5 üst gol yer','Kaleci',0.87),('ku4','4,5 alt gol yer','Kaleci',0.28),('ko4','4,5 üst gol yer','Kaleci',0.72),
 ('ku6','6,5 alt gol yer','Kaleci',0.48),('ko6','6,5 üst gol yer','Kaleci',0.52),('clean','gol yemez','Kaleci',0.025)
 ) d(t,l,c,pr) where d.c<>'Kaleci' or b.keeper)
 select s.k,s.l,s.c,null::text,null::text,null::numeric from scores s
 union all
 select x.t||':'||x.actor,x.person||' · '||x.l,x.c,x.actor,x.team,
 (4*x.pr+coalesce(hits.n,0))/(4+hits.d)
 from props x join rr b on b.actor=x.actor
 cross join lateral (
 select count(*) filter(where ok) n,count(ok) d from
 (select public.szf_bet_prop_v359(h.mid,x.t||':'||h.actor) ok
 from history h where h.identity_key=b.identity_key and (x.c<>'Kaleci' or h.keeper)
 and (x.t<>'mvp' or (select mt.match_date+interval '25 hours'<=now() from public.szf_matches mt where mt.id=h.mid))
 limit 12) s) hits
$$;

create function public.szf_prop_on_score_v359(k text,team text,pr numeric,r int,w int)
returns numeric language sql immutable set search_path='' as $$
 with x as(select case when team='red' then r else w end gf,case when team='red' then w else r end ga,split_part(k,':',1) t)
 select case t when 'clean' then (ga=0)::int when 'ko2' then (ga>2)::int when 'ku2' then (ga<=2)::int
 when 'ko4' then (ga>4)::int when 'ku4' then (ga<=4)::int when 'ko6' then (ga>6)::int when 'ku6' then (ga<=6)::int
 when 'mvp' then least(0.8,pr*(0.7+gf/20.0))
 else case when gf < case when t='g3' then 3 when t in ('g2','a2') then 2 else 1 end then 0
 else least(0.97,pr*(0.48+gf/12.0)) end end from x
$$;

create function public.szf_coupon_quote_v359(m uuid, keys text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare items jsonb; result jsonb; n int; complete int; roll jsonb;
begin
 if auth.uid() is null then raise exception 'Giriş gerekli'; end if;
 if not exists(select 1 from public.szf_matches where id=m and status='open' and match_date>now()) then raise exception 'Kuponlar kapalı'; end if;
 if not exists(select 1 from public.szf_bet_roster_v359(m) where team='red') or not exists(select 1 from public.szf_bet_roster_v359(m) where team='white') then return jsonb_build_object('markets','[]'::jsonb); end if;
 if keys is null then
  with market as materialized(select * from public.szf_bet_markets_v359(m)),grid as materialized(select * from public.szf_bet_grid_v359(m))
  select jsonb_agg(jsonb_build_object('key',a.key,'label',a.label,'category',a.category,'odds',greatest(1.05,round(.95/nullif(b.p,0),2))) order by a.category,a.label)
  into result from market a cross join lateral (
   select sum(g.p*case when a.actor is null then public.szf_score_pick_v359(a.key,g.r,g.w)::int
   else public.szf_prop_on_score_v359(a.key,a.team,a.prob,g.r,g.w) end) p from grid g
  ) b where b.p>0;
  return jsonb_build_object('markets',coalesce(result,'[]'::jsonb));
 end if;
 n:=cardinality(keys);
 if n not between 1 and 5 or (select count(distinct k) from unnest(keys) k)<>n then raise exception '1–5 farklı tahmin seç'; end if;
 select array_agg(k order by k) into keys from unnest(keys) k;
 select jsonb_agg(to_jsonb(a) order by a.key),count(*) into items,complete from public.szf_bet_markets_v359(m) a where a.key=any(keys);
 if complete<>n then raise exception 'Seçenek veya kadro değişti; seçimlerini yenile'; end if;
 if exists(select 1 from jsonb_array_elements(items) a where a->>'actor' is not null group by a->>'actor' having count(*)>1)
 or (select count(*) from unnest(keys) k where k like 'mvp:%')>1 then
 raise exception 'Aynı oyuncuya ait tahminleri veya iki MVP adayını birleştiremezsin'; end if;
 with leg as materialized(select a.*,row_number() over(order by a.key)::int-1 i from jsonb_to_recordset(items) a(key text,label text,category text,actor text,team text,prob numeric)),
 grid as materialized(select * from public.szf_bet_grid_v359(m)),
 valid as materialized (select mask,g.r,g.w,g.p from generate_series(1,(1<<n)-1) mask cross join grid g
 where not exists(select 1 from leg l where (mask&(1<<l.i))<>0 and
 (case when l.actor is null then public.szf_score_pick_v359(l.key,g.r,g.w)::int
 else public.szf_prop_on_score_v359(l.key,l.team,l.prob,g.r,g.w) end)=0)),
 probs as (select mask,sum(g.p*coalesce(exp((select sum(ln(nullif(public.szf_prop_on_score_v359(l.key,l.team,l.prob,g.r,g.w),0))) from leg l
 where l.actor is not null and (mask&(1<<l.i))<>0)),1)) p from valid g group by mask)
 select jsonb_object_agg(mask,greatest(1.05,round(.95/nullif(p,0),2))) into roll from probs;
 if not coalesce(roll ? ((1<<n)-1)::text,false) then raise exception 'Bu tahminler birbiriyle çelişiyor'; end if;
 if n>1 and exists(select 1 from jsonb_each_text(roll) j
 where j.key::int<>((1<<n)-1) and bit_count(j.key::int::bit(32))=n-1
 and j.value::numeric=(roll->>((1<<n)-1)::text)::numeric) then raise exception 'Birbirini kapsayan tahminleri birleştiremezsin'; end if;
 return jsonb_build_object('keys',keys,'labels',(select jsonb_agg(a->>'label') from jsonb_array_elements(items) a),'subsets',roll,'odds',roll->((1<<n)-1)::text);
end$$;

create function public.szf_coupon_place_v359(m uuid, keys text[], amount bigint, quoted_odds numeric)
returns bigint language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); b bigint; q jsonb; coupon bigint;
begin
 if u is null or not exists(select 1 from public.profiles where id=u and approved) then raise exception 'Onaylı oyuncu hesabı gerekli'; end if;
 if amount is null or amount<1000 then raise exception 'Minimum kupon 100 puan'; end if;
 perform 1 from public.szf_matches where id=m and status='open' and match_date>clock_timestamp() for update;
 if not found then raise exception 'Maç başladı; kuponlar kapalı'; end if;
 insert into public.szf_wallets(user_id,balance) values(u,1000) on conflict do nothing;
 select balance into b from public.szf_wallets where user_id=u for update;
 if amount>b then raise exception 'Yetersiz puan'; end if;
 q:=public.szf_coupon_quote_v359(m,keys);
 if (q->>'odds')::numeric is distinct from quoted_odds then raise exception 'Oran değişti; yeni oranı hesapla'; end if;
 if amount::numeric*quoted_odds>9223372036854775807 then raise exception 'Tutar sistemin sayı aralığını aşıyor'; end if;
 if not exists(select 1 from public.szf_matches where id=m and match_date>clock_timestamp()) then raise exception 'Maç başladı; kuponlar kapalı'; end if;
 insert into public.szf_coupons_v359(user_id,match_id,selections,labels,stake,odds,subset_odds)
 values(u,m,array(select jsonb_array_elements_text(q->'keys')),array(select jsonb_array_elements_text(q->'labels')),amount,quoted_odds,q->'subsets')
 on conflict(user_id,match_id,selections) do nothing returning id into coupon;
 if coupon is null then raise exception 'Bu seçimlerle zaten kupon yaptın'; end if;
 update public.szf_wallets set balance=balance-amount where user_id=u;
 return coupon;
end$$;

create function public.szf_coupons_settle_v359()
returns void language plpgsql security definer set search_path='' as $$
declare c record; k text; i int; mask int; outcome boolean; lost boolean; v_paid bigint; label text; ptype text;
begin
 for c in select b.*,m.id mid,m.red_score r,m.white_score w from public.szf_coupons_v359 b
 left join public.szf_matches m on m.id=b.match_id where b.status='pending' and
 (m.id is null or (m.status='completed' and m.red_score is not null and m.white_score is not null
 and (m.match_date+interval '25 hours'<=now() or not exists(select 1 from unnest(b.selections) s where s like 'mvp:%'))))
 order by b.user_id,b.id for update of b skip locked loop
  mask:=0;lost:=false;i:=0;
  foreach k in array c.selections loop
   ptype:=split_part(k,':',1);
   if c.mid is null then outcome:=null;
   elsif ptype in ('g1','g2','g3','a1','a2','ga','mvp','ko2','ku2','ko4','ku4','ko6','ku6','clean') then
    outcome:=public.szf_bet_prop_v359(c.mid,k);
    if ptype in ('ko2','ku2','ko4','ku4','ko6','ku6','clean') and not exists(select 1 from public.szf_bet_roster_v359(c.mid) z where z.actor=substring(k from position(':' in k)+1) and z.keeper) then outcome:=null; end if;
   else outcome:=public.szf_score_pick_v359(k,c.r,c.w); end if;
   if outcome is false then lost:=true; end if;
   if outcome is true then mask:=mask|(1<<i); end if;
   i:=i+1;
  end loop;
  label:=case when lost then 'lost' when mask=0 then 'void' else 'won' end;
  v_paid:=case when lost then 0 when mask=0 then c.stake else round(c.stake*(c.subset_odds->>mask::text)::numeric)::bigint end;
  if v_paid>0 then
   insert into public.szf_wallets(user_id,balance) values(c.user_id,1000+v_paid)
   on conflict(user_id) do update set balance=public.szf_wallets.balance+v_paid;
  end if;
  update public.szf_coupons_v359 set status=label,payout=v_paid where id=c.id;
 end loop;
end$$;

revoke all on function public.szf_score_pick_v359(text,int,int),public.szf_bet_roster_v359(uuid),public.szf_bet_prop_v359(uuid,text),public.szf_bet_grid_v359(uuid),public.szf_bet_markets_v359(uuid),public.szf_prop_on_score_v359(text,text,numeric,int,int),public.szf_coupon_quote_v359(uuid,text[]),public.szf_coupon_place_v359(uuid,text[],bigint,numeric),public.szf_coupons_settle_v359() from public,anon,authenticated;
grant execute on function public.szf_coupon_quote_v359(uuid,text[]),public.szf_coupon_place_v359(uuid,text[],bigint,numeric) to authenticated;
select cron.schedule('szf-coupons-v359','* * * * *','select public.szf_coupons_settle_v359()');
notify pgrst,'reload schema';
