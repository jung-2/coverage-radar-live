-- 커버리지 레이더 라이브 — Supabase 스키마
-- Supabase 프로젝트 생성 후 SQL Editor에서 이 파일 전체를 실행하세요.

create extension if not exists pgcrypto;

-- 뉴스/공시/텔레그램 아이템
create table if not exists items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text,
  url text not null unique,
  source text,
  source_type text not null default 'newswire', -- newswire | telegram | ir | research | tw_revenue
  category text not null default 'other',       -- packaging | hbm | cpo | power | ai_server | korea | biotech | infra | disclosure | telegram | other
  ticker text,
  keyword_match text,
  sentiment text not null default 'neutral',     -- beat | miss | note | neutral
  importance text not null default 'medium',     -- high | medium | low
  published_at timestamptz not null,
  added_at timestamptz not null default now()
);

create index if not exists items_published_at_idx on items (published_at desc);
create index if not exists items_category_idx on items (category);

-- 추적 키워드 (대시보드 화면에서 추가/삭제)
create table if not exists keywords (
  id bigint generated always as identity primary key,
  term text not null unique,
  added_at timestamptz not null default now()
);

-- 텔레그램 공개채널 목록 (대시보드 화면에서 추가/삭제)
create table if not exists telegram_channels (
  id bigint generated always as identity primary key,
  handle text not null unique,
  added_at timestamptz not null default now()
);

-- 수집 상태 (poll 스크립트가 매 실행마다 갱신)
create table if not exists status (
  id int primary key default 1,
  last_run_at timestamptz,
  last_note text,
  total_items int default 0,
  constraint singleton check (id = 1)
);
insert into status (id) values (1) on conflict (id) do nothing;
-- (2026-09-29) 수집을 텔레그램/키워드로 나눠서 마지막 수집 시각도 따로 저장함: id 1 = 텔레그램, id 2 = 추적 키워드.
-- 이미 만들어진 DB에서는 Supabase SQL Editor에서 아래 두 줄을 한 번 실행해야 함.
alter table status drop constraint if exists singleton;
insert into status (id) values (2) on conflict (id) do nothing;

-- KIS 시세(2026-09-29): scraper/prices.mjs가 장중 5분마다 추적 키워드 종목의 전일 대비 등락률을 저장(종목당 1행, 덮어씀).
-- 화면(추적 키워드 탭)이 ±5% 이상 종목을 "급등락 종목" 구역에 올릴 때 씀. 이미 만들어진 DB에서는 SQL Editor에서 한 번 실행해야 함.
create table if not exists price_moves (
  keyword text primary key,
  code text,
  pct numeric,
  price numeric,
  checked_at timestamptz default now()
);
alter table price_moves enable row level security;
drop policy if exists "price_moves public read" on price_moves;
create policy "price_moves public read" on price_moves for select using (true);
alter publication supabase_realtime add table price_moves;

-- 키워드 로테이션 커서 (poll 스크립트 전용, 매 실행마다 다음 배치로 이동)
create table if not exists poll_cursor (
  id int primary key default 1,
  idx int not null default 0,
  constraint singleton check (id = 1)
);
insert into poll_cursor (id) values (1) on conflict (id) do nothing;

-- RLS: items는 전체 공개 읽기만, 쓰기는 서비스 롤(=GitHub Action)만 가능
alter table items enable row level security;
create policy "items public read" on items for select using (true);

-- keywords / telegram_channels: 대시보드에서 직접 추가삭제하므로 읽기+쓰기 모두 공개
-- (링크를 가진 사람은 누구나 수정 가능하다는 뜻 — README의 "공개 범위" 항목 참고)
alter table keywords enable row level security;
create policy "keywords public read" on keywords for select using (true);
create policy "keywords public insert" on keywords for insert with check (true);
create policy "keywords public delete" on keywords for delete using (true);

alter table telegram_channels enable row level security;
create policy "channels public read" on telegram_channels for select using (true);
-- (2026-11-29) 채널 추가·삭제는 주인만: 아래 두 줄은 supabase/owner-only.sql로 지움. 추가·삭제는 /api/admin(암호 확인)이 service 키로 함
-- create policy "channels public insert" on telegram_channels for insert with check (true);
-- create policy "channels public delete" on telegram_channels for delete using (true);

alter table status enable row level security;
create policy "status public read" on status for select using (true);

-- 초기 키워드 시드
-- 주의: 이전 대시보드(artifact)에 있던 64개 키워드 목록은 아티팩트 삭제와 함께 완전히 유실됨(복구 불가).
-- 아래는 메모리에 남은 커버리지 종목/테마로 재구성한 목록임 — 대시보드 화면에서 직접 검토하고 빠진 종목 추가할 것.
insert into keywords (term) values
  ('삼성전자'), ('SK하이닉스'), ('DB하이텍'), ('두산에너빌리티'), ('SK실트론'),
  ('이수페타시스'), ('코스텍시스'),
  ('Micron'), ('Nvidia'), ('AMD'), ('Marvell'), ('Broadcom'), ('ARM Holdings'),
  ('Amazon AWS'), ('Meta Platforms'), ('Amphenol'), ('Lam Research'), ('FormFactor'),
  ('Coherent'), ('Lumentum'), ('Soitec'), ('onsemi'), ('Infineon'),
  ('Monolithic Power Systems'), ('Allegro MicroSystems'),
  ('TSMC'), ('ASE Technology'), ('Chroma ATE'), ('Innolux'),
  ('CXMT'),
  ('CoWoS'), ('CoPoS'), ('HBM4'), ('HBM3E'), ('CPO 광인터커넥트'),
  ('800VDC 전력반도체'), ('AI서버 capex'), ('GLP-1 비만치료제'), ('PCB CCL 소재')
on conflict (term) do nothing;

insert into telegram_channels (handle) values ('aetherjapanresearch')
on conflict (handle) do nothing;
