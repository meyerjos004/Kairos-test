-- KING_REALSESS (King, Dec 1: "friends sessions show every single time viewed instead of just showing actual sessions")
-- KING_REALSESS2 (King, Dec 2): a session counts only when it was started by picking a date (rules.src = 'date'), or if a trade was taken in it.
-- Clicking around charts, changing symbols or reloading no longer adds sessions.
CREATE OR REPLACE FUNCTION public.friend_sessions(per_user integer DEFAULT 12)
 RETURNS TABLE(user_id uuid, name text, session_id uuid, sname text, symbol text, start_ts bigint, cursor_ts bigint, updated_at timestamp with time zone, active_secs integer, trades bigint, wins bigint, net numeric, r numeric)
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
    from real r where r.tc > 0 or r.rules->>'src' = 'date')
  select s.user_id, coalesce(nullif(p.name,''),'trader'), s.id, s.name, s.symbol, s.start_ts, s.cursor_ts, s.updated_at, s.active_secs,
    count(t.id), count(t.id) filter (where t.pnl > 0), round(coalesce(sum(t.pnl),0)::numeric,2), round(coalesce(sum(t.r),0)::numeric,2)
  from s join profiles p on p.user_id = s.user_id left join trades t on t.session_id = s.id
  where s.rn <= least(greatest(per_user,1),40)
  group by s.user_id, p.name, s.id, s.name, s.symbol, s.start_ts, s.cursor_ts, s.updated_at, s.active_secs
  order by s.user_id, s.updated_at desc nulls last
$function$;
