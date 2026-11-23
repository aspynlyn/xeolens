-- 지표 뷰. DESIGN.md 5·6절. 손으로 쓰는 마이그레이션이다(drizzle-kit generate --custom).
-- 뷰는 행 단위 판정까지만 하고, 기간·플랫폼 필터와 집계는 조회하는 쪽에서 한다.

-- 도메인 정규화: 소문자, 스킴·경로·포트 제거, 앞 www. 와 끝 점 제거. 앱의 normalizeDomain 과 같은 규칙.
CREATE OR REPLACE FUNCTION xeolens_norm_domain(input text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(
    regexp_replace(
      regexp_replace(
        regexp_replace(lower(trim(input)), '^[a-z][a-z0-9+.-]*://', ''),
        '[/?#:].*$', ''),
      '^www\.|\.$', '', 'g'),
    '')
$$;
--> statement-breakpoint

-- domain 이 base 와 같거나 그 하위 도메인인가.
CREATE OR REPLACE FUNCTION xeolens_domain_matches(domain text, base text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT domain = base OR right(domain, length(base) + 1) = '.' || base
$$;
--> statement-breakpoint

CREATE OR REPLACE VIEW v_brand_domains AS
SELECT b.id AS brand_id, b.is_own, xeolens_norm_domain(d) AS domain
FROM brands b, unnest(b.domains) AS d
WHERE b.active AND xeolens_norm_domain(d) IS NOT NULL;
--> statement-breakpoint

-- 인용 한 줄마다 유형을 붙인다. 브랜드 도메인 > domain_labels > other, 여러 개 걸리면 가장 긴(구체적인) 도메인.
CREATE OR REPLACE VIEW v_citations AS
SELECT
  c.answer_id, c.position, c.url, c.domain, c.title,
  a.run_id, a.prompt_id, a.platform, a.created_at,
  bd.brand_id,
  CASE
    WHEN bd.brand_id IS NOT NULL AND bd.is_own THEN 'own'
    WHEN bd.brand_id IS NOT NULL THEN 'competitor'
    ELSE coalesce(dl.type, 'other')
  END AS domain_type
FROM citations c
JOIN answers a ON a.id = c.answer_id
LEFT JOIN LATERAL (
  SELECT x.brand_id, x.is_own FROM v_brand_domains x
  WHERE xeolens_domain_matches(c.domain, x.domain)
  ORDER BY length(x.domain) DESC, x.brand_id LIMIT 1
) bd ON true
LEFT JOIN LATERAL (
  SELECT y.type FROM domain_labels y
  WHERE xeolens_domain_matches(c.domain, y.domain)
  ORDER BY length(y.domain) DESC LIMIT 1
) dl ON true;
--> statement-breakpoint

-- 언급 한 줄마다 브랜드 정보를 붙인다. 꺼진 브랜드는 지표에서 뺀다.
CREATE OR REPLACE VIEW v_mentions AS
SELECT
  m.answer_id, m.brand_id, m.first_offset, m.rank,
  b.name AS brand_name, b.is_own,
  a.run_id, a.prompt_id, a.platform, a.created_at
FROM mentions m
JOIN brands b ON b.id = m.brand_id AND b.active
JOIN answers a ON a.id = m.answer_id;
--> statement-breakpoint

-- 답변 한 줄마다 지표 계산에 쓰는 값. ok=false(호출 실패) 답변도 남겨 표본·실패 수를 셀 수 있게 한다.
CREATE OR REPLACE VIEW v_answer_flags AS
SELECT
  a.id AS answer_id, a.run_id, a.prompt_id, a.platform, a.model, a.sample_no, a.created_at,
  (a.error IS NULL) AS ok,
  coalesce(mm.own_mentions, 0) > 0 AS own_mentioned,
  mm.own_rank,
  coalesce(mm.own_mentions, 0) AS own_mentions,
  coalesce(mm.all_mentions, 0) AS all_mentions,
  coalesce(cc.citations, 0) AS citations,
  coalesce(cc.own_citations, 0) AS own_citations,
  coalesce(cc.competitor_citations, 0) AS competitor_citations
FROM answers a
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
--> statement-breakpoint

-- 기본 도메인 유형. 사용자가 설정에서 바꾸거나 더할 수 있다. 이미 있는 값은 건드리지 않는다.
INSERT INTO domain_labels (domain, type) VALUES
  ('youtube.com', 'social'), ('youtu.be', 'social'), ('reddit.com', 'social'),
  ('x.com', 'social'), ('twitter.com', 'social'), ('facebook.com', 'social'),
  ('instagram.com', 'social'), ('tiktok.com', 'social'), ('linkedin.com', 'social'),
  ('medium.com', 'social'), ('quora.com', 'social'),
  ('blog.naver.com', 'social'), ('cafe.naver.com', 'social'), ('kin.naver.com', 'social'),
  ('tistory.com', 'social'), ('brunch.co.kr', 'social'), ('velog.io', 'social'),
  ('amazon.com', 'commerce'), ('ebay.com', 'commerce'), ('aliexpress.com', 'commerce'),
  ('coupang.com', 'commerce'), ('11st.co.kr', 'commerce'), ('gmarket.co.kr', 'commerce'),
  ('auction.co.kr', 'commerce'), ('smartstore.naver.com', 'commerce'), ('danawa.com', 'commerce'),
  ('news.naver.com', 'media'), ('n.news.naver.com', 'media'), ('v.daum.net', 'media'),
  ('wikipedia.org', 'media'), ('namu.wiki', 'media')
ON CONFLICT (domain) DO NOTHING;
