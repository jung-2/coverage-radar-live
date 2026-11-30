// Vercel 서버리스 함수 — 주인만 할 수 있는 일(2026-11-29 추가, 사용자: "채널 추가는 나만 수정 가능하게").
//   - vote:           (암호 없이 누구나 — 2026-11-29 사용자: "버튼은 상관없고 채널 추가·삭제에만 암호") 카드에 "더 중요(up) / 덜 중요(down)" 표시 → 점수 항목 가중치를 다시 계산함(_learn.js)
//   - add_channel:    텔레그램 채널 추가
//   - remove_channel: 텔레그램 채널 삭제
//   - check:          암호가 맞는지만 확인
// 암호는 Vercel 환경변수 ADMIN_PASSWORD(사용자가 직접 정해서 넣음). 코드·화면에는 암호가 없고,
// 화면은 사용자가 한 번 입력한 암호를 그 브라우저에만 저장해 두고 요청마다 같이 보냄.
// DB 쓰기는 서버의 service 키로 함 — 브라우저(anon 키)는 telegram_channels를 읽기만 할 수 있게
// supabase/owner-only.sql을 Supabase에서 한 번 실행해야 완전히 막힘.

import { createClient } from "@supabase/supabase-js";
import { trainAndSave } from "./_learn.js";
import { timingSafeEqual, createHash } from "node:crypto";

const sameSecret = (a, b) => {
  const h = s => createHash("sha256").update(String(s)).digest();
  return timingSafeEqual(h(a), h(b));
};
const HANDLE_RE = /^[A-Za-z0-9_]{4,64}$/;

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST만 지원함" }); return; }
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, ADMIN_PASSWORD } = process.env;
  const open = body0 => body0 && body0.action === "vote"; // 암호 없이 되는 일
  let body = req.body;
  try { if (typeof body === "string") body = JSON.parse(body); } catch { body = {}; }
  body = body || {};
  if (!open(body) && !ADMIN_PASSWORD) { res.status(503).json({ error: "관리자 암호(ADMIN_PASSWORD)가 아직 설정되지 않음 — Vercel 환경변수에 넣어야 함" }); return; }
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { res.status(500).json({ error: "서버 환경변수가 설정되지 않음" }); return; }
  if (!open(body) && (!body.password || !sameSecret(body.password, ADMIN_PASSWORD))) { res.status(401).json({ error: "암호가 틀림" }); return; }

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  try {
    if (body.action === "check") { res.status(200).json({ ok: true }); return; }

    if (body.action === "add_channel" || body.action === "remove_channel") {
      const handle = String(body.handle || "").trim();
      if (!HANDLE_RE.test(handle)) { res.status(400).json({ error: "채널 이름 형식이 이상함" }); return; }
      const q = body.action === "add_channel"
        ? sb.from("telegram_channels").insert({ handle })
        : sb.from("telegram_channels").delete().eq("handle", handle);
      const { error } = await q;
      if (error) throw error;
      res.status(200).json({ ok: true });
      return;
    }

    if (body.action === "vote") {
      const vote = body.vote;
      if (!["up", "down", "clear"].includes(vote)) { res.status(400).json({ error: "vote는 up/down/clear" }); return; }
      const { data: c, error } = await sb.from("clusters").select("id, updates").eq("id", body.id).maybeSingle();
      if (error) throw error;
      if (!c) { res.status(404).json({ error: "카드가 없음" }); return; }
      // 표시는 updates 이력에 {feedback} 한 줄로 남김(새 컬럼 없이). 다시 누르면 앞 표시를 지우고 새로
      const updates = (c.updates || []).filter(u => !(u && u.feedback));
      if (vote !== "clear") updates.push({ at: new Date().toISOString(), feedback: vote });
      const { error: upErr } = await sb.from("clusters").update({ updates }).eq("id", c.id);
      if (upErr) throw upErr;
      // 누른 즉시 가중치를 다시 계산(실패해도 표시는 저장됐고, 1분 뒤 자동 정리가 다시 계산함)
      try { await trainAndSave(sb); } catch (err) { console.error("▲/▼ 학습 실패(무시):", err.message); }
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: "모르는 action" });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
}
