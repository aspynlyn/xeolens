-- 지표 뷰에 사이트를 붙인다. DESIGN.md 5·6절. 손으로 쓰는 마이그레이션이다(drizzle-kit generate --custom).
-- 답변은 그 질문이 속한 사이트의 브랜드로만 판정한다. 다른 사이트의 경쟁사·자사 도메인은 섞지 않는다.
-- 열이 바뀌어 CREATE OR REPLACE 로는 안 되므로, 의존 순서대로 지우고 다시 만든다.
DROP VIEW IF EXISTS v_answer_flags;
--> statement-breakpoint
DROP VIEW IF EXISTS v_mentions;
--> statement-breakpoint
DROP VIEW IF EXISTS v_citations;
--> statement-breakpoint
DROP VIEW IF EXISTS v_brand_domains;
--> statement-breakpoint

CREATE VIEW v_brand_domains AS
SELECT b.id AS brand_id, b.is_own, xeolens_norm_domain(d) AS domain, b.site_id
FROM brands b, unnest(b.domains) AS d
WHERE b.active AND xeolens_norm_domain(d) IS NOT NULL;
--> statement-breakpoint

-- 인용 한 줄마다 유형을 붙인다. 같은 사이트 브랜드 도메인 > domain_labels > other, 여러 개 걸리면 가장 긴(구체적인) 도메인.
CREATE VIEW v_citations AS
SELECT
  c.answer_id, c.position, c.url, c.domain, c.title,
  a.run_id, a.prompt_id, a.platform, a.created_at,
  bd.brand_id,
  CASE
    WHEN bd.brand_id IS NOT NULL AND bd.is_own THEN 'own'
    WHEN bd.brand_id IS NOT NULL THEN 'competitor'
    ELSE coalesce(dl.type, 'other')
  END AS domain_type,
  p.site_id
FROM citations c
JOIN answers a ON a.id = c.answer_id
JOIN prompts p ON p.id = a.prompt_id
LEFT JOIN LATERAL (
  SELECT x.brand_id, x.is_own FROM v_brand_domains x
  WHERE x.site_id = p.site_id AND xeolens_domain_matches(c.domain, x.domain)
  ORDER BY length(x.domain) DESC, x.brand_id LIMIT 1
) bd ON true
LEFT JOIN LATERAL (
  SELECT y.type FROM domain_labels y
  WHERE xeolens_domain_matches(c.domain, y.domain)
  ORDER BY length(y.domain) DESC LIMIT 1
) dl ON true;
--> statement-breakpoint

-- 언급 한 줄마다 브랜드 정보를 붙인다. 꺼진 브랜드와 다른 사이트 브랜드는 지표에서 뺀다.
CREATE VIEW v_mentions AS
SELECT
  m.answer_id, m.brand_id, m.first_offset, m.rank,
  b.name AS brand_name, b.is_own,
  a.run_id, a.prompt_id, a.platform, a.created_at,
  p.site_id
FROM mentions m
JOIN brands b ON b.id = m.brand_id AND b.active
JOIN answers a ON a.id = m.answer_id
JOIN prompts p ON p.id = a.prompt_id AND p.site_id = b.site_id;
--> statement-breakpoint

-- 답변 한 줄마다 지표 계산에 쓰는 값. ok=false(호출 실패) 답변도 남겨 표본·실패 수를 셀 수 있게 한다.
CREATE VIEW v_answer_flags AS
SELECT
  a.id AS answer_id, a.run_id, a.prompt_id, a.platform, a.model, a.sample_no, a.created_at,
  (a.error IS NULL) AS ok,
  coalesce(mm.own_mentions, 0) > 0 AS own_mentioned,
  mm.own_rank,
  coalesce(mm.own_mentions, 0) AS own_mentions,
  coalesce(mm.all_mentions, 0) AS all_mentions,
  coalesce(cc.citations, 0) AS citations,
  coalesce(cc.own_citations, 0) AS own_citations,
  coalesce(cc.competitor_citations, 0) AS competitor_citations,
  p.site_id
FROM answers a
JOIN prompts p ON p.id = a.prompt_id
LEFT JOIN LATERAL (
  SELECT
    count(*) FILTER (WHERE vm.is_own) AS own_mentions,
    count(*) AS all_mentions,
    min(vm.rank) FILTER (WHERE vm.is_own) AS own_rank
  FROM v_mentions vm WHERE vm.answer_id = a.id
) mm ON true
LEFT JOIN LATERAL (
  SELECT
    count(*) AS citations,
    count(*) FILTER (WHERE vc.domain_type = 'own') AS own_citations,
    count(*) FILTER (WHERE vc.domain_type = 'competitor') AS competitor_citations
  FROM v_citations vc WHERE vc.answer_id = a.id
) cc ON true;
