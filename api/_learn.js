// ▲/▼ 학습 — 지금까지의 표시 전부로 항목별 가중치를 다시 계산해서 status id 5에 저장(화면이 읽어 감).
// 파일 이름이 _로 시작하면 Vercel이 주소(API)로 만들지 않음.
import "../web/score.js";
const S = globalThis.RadarScore;
export const LEARN_ID = 5;
const MAX_VOTES = 500; // ▲·▼ 각각 최근 것부터

export async function trainAndSave(sb) {
  const pick = async vote => {
    const { data, error } = await sb.from("clusters").select("id, sources, updates, updated_at")
      .contains("updates", JSON.stringify([{ feedback: vote }])).order("updated_at", { ascending: false }).limit(MAX_VOTES);
    if (error) throw error;
    return (data || []).map(c => ({ c, up: vote === "up" }));
  };
  const voted = (await Promise.all([pick("up"), pick("down")])).flat().sort((a, b) => String(a.c.id).localeCompare(String(b.c.id)));
  // 체크 항목이 아직 없는 카드는 학습에 못 씀 → summarize.js fillChecks가 채우면 그때부터 들어옴
  const examples = voted.map(({ c, up }) => {
    const r = S.cardScore(c, S.BASE_WEIGHTS);
    return r && { checks: r.checks, hasFacts: r.hasFacts, bonus: S.channelBonus(c), up };
  }).filter(Boolean);
  const weights = S.train(examples);
  const note = JSON.stringify({ weights, stats: { ...S.evaluate(examples), waiting: voted.length - examples.length } });
  const { data: row } = await sb.from("status").select("id, last_note").eq("id", LEARN_ID).maybeSingle();
  if (!row || row.last_note !== note) {
    const { error } = await sb.from("status").upsert(
      { id: LEARN_ID, last_run_at: new Date().toISOString(), last_note: note, total_items: 0 }, { onConflict: "id" });
    if (error) throw error;
  }
  return weights;
}
