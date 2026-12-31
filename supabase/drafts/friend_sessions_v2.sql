-- KING_ONESESSION (King, Dec 29: "it shows i have 12 sessions. its all from one session, just different days"):
-- returns the selected days, and leaves out empty sessions (no trade and under a minute of replay), which skipping through days used to create.
-- Added next to the old friend_sessions (nothing dropped), so older copies of the app keep working. Undo: drop function public.friend_sessions_v2(integer);
CREATE FUNCTION public.friend_sessions_v2(per_user integer DEFAULT 12)
 RETURNS TABLE(user_id uuid, name text, session_id uuid, sname text, symbol text, start_ts bigint, cursor_ts bigint, updated_at timestamp with time zone, active_secs integer, trades bigint, wins bigint, net numeric, r numeric, days jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with real as (
    select s.*, (select count(*) from trades t where t.session_id = s.id) tc
    from sessions s join profiles p on p.user_id = s.user_id
    where public.is_member() and p.share_stats),
  s as (
    select r.*, row_number() over (partition by r.user_id order by r.updated_at desc nulls last) rn
    from real r where r.tc > 0 or (r.rules->>'src' = 'date' and coalesce(r.active_secs,0) > 0))
  select s.user_id, coalesce(nullif(p.name,''),'trader'), s.id, s.name, s.symbol, s.start_ts, s.cursor_ts, s.updated_at, s.active_secs,
    count(t.id), count(t.id) filter (where t.pnl > 0), round(coalesce(sum(t.pnl),0)::numeric,2), round(coalesce(sum(t.r),0)::numeric,2), s.rules->'days'
  from s join profiles p on p.user_id = s.user_id left join trades t on t.session_id = s.id
  where s.rn <= least(greatest(per_user,1),40)
  group by s.user_id, p.name, s.id, s.name, s.symbol, s.start_ts, s.cursor_ts, s.updated_at, s.active_secs, s.rules
  order by s.user_id, s.updated_at desc nulls last
$function$;
revoke all on function public.friend_sessions_v2(integer) from public, anon;
grant execute on function public.friend_sessions_v2(integer) to authenticated, service_role;
