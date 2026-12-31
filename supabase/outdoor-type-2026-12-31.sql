-- 원단 종류를 "아웃도어"로 수정 (2026-12-31, 사용자 요청). 88개 예상. DAVIS 원단은 건드리지 않음.
-- Supabase SQL Editor에 전체를 붙여 넣고 실행. 88개가 아니면 아무것도 바꾸지 않고 멈춤.
do $$
declare n integer;
begin
  update fabrics set fabric_type = '아웃도어'
  where fabric_type = '패브릭'
    and coalesce(image_path, '') not ilike '%/DAVIS/%'
    and ('아웃도어' = any(usage_types) or name = 'OFH18027');
  get diagnostics n = row_count;
  if n <> 88 then raise exception '예상 88개, 실제 %개 — 취소함', n; end if;
end $$;

-- 되돌리기:
-- update fabrics set fabric_type = '패브릭' where fabric_type = '아웃도어'
--   and (name in ('OFH18027','MJG82313','MJG82315','MJG82316') or ('아웃도어' = any(usage_types)
--   and coalesce(image_path, '') not ilike '%/DAVIS/%'));
