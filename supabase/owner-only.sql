-- (2026-11-29) 텔레그램 채널 추가·삭제를 주인만 할 수 있게.
-- Supabase 대시보드 → SQL Editor에 이 파일 내용을 붙여 넣고 Run 한 번.
-- 이후 브라우저(anon 키)는 채널 목록을 읽기만 할 수 있고, 추가·삭제는 /api/admin(암호 확인)만 함.
-- 되돌리려면 아래 두 policy를 다시 만들면 됨:
--   create policy "channels public insert" on telegram_channels for insert with check (true);
--   create policy "channels public delete" on telegram_channels for delete using (true);
drop policy if exists "channels public insert" on telegram_channels;
drop policy if exists "channels public delete" on telegram_channels;
drop policy if exists "channels public update" on telegram_channels;
