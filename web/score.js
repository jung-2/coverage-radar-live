// 중요도 점수 계산 — 서버(api/)와 화면(web/index.html)이 같이 씀 (2026-11-30)
// 바꾼 이유: AI에게 "1~10점"을 바로 물으니 1·5~6·8점에 뭉쳤고, ▲/▼는 프롬프트 예시로만 붙어서 실제로 배우는 게 없었음.
// 지금: AI는 아래 항목에 해당하는지만 답함 → 점수는 코드가 (기본점수 + 해당 항목 가중치 합)으로 계산 →
// ▲/▼가 쌓이면 코드가 가중치를 다시 계산함(train). 화면은 <script>로, 서버는 import로 읽어서 globalThis.RadarScore를 씀.
(function () {
  const BASE = 3; // 기본점수는 학습으로 안 바꿈(▲가 많다고 모든 카드 점수가 같이 오르는 걸 막음)
  const ITEMS = [
    { key: "forecast", w: 2.5, label: "전망치 변경", ask: "전망치·추정치·목표주가·가이던스가 이전 값에서 새 값으로 바뀌었고 그 숫자가 원문에 있음" },
    { key: "number", w: 1.5, label: "새 숫자", ask: "처음 나온 구체적 숫자(실적·가격·계약금액·물량·투자 규모)가 원문에 있음" },
    { key: "industry", w: 1.5, label: "산업 전체", ask: "한 회사를 넘어 산업 전체나 여러 회사의 숫자·판도에 영향을 줌" },
    { key: "event", w: 2, label: "판도 이벤트", ask: "규제·관세·수출통제·판결·대형 계약·M&A·공급 차질·큰 고객의 투자 계획 변경 같은 사건" },
    { key: "big", w: 1, label: "큰 규모", ask: "규모가 큼(대략 1조원 또는 $1 billion 이상, 또는 가격·전망치가 10% 이상 변동, 또는 그에 맞먹는 파급)" },
    { key: "repeat", w: -3, label: "반복", ask: "이미 알려진 얘기를 다시 전한 것(재전달·정리·요약)" },
    { key: "unconfirmed", w: -0.5, label: "미확인", ask: "루머·관측 보도처럼 확인되지 않은 얘기" },
    { key: "opinion", w: -1, label: "의견뿐", ask: "근거 숫자 없는 의견·전망·감상" },
    { key: "noise", w: -3, label: "잡음", ask: "주가·지수 등락만 전하는 시황 중계, 잡담, 홍보·공지, 일정 안내" },
  ];
  const KEYS = ITEMS.map(i => i.key);
  const BASE_WEIGHTS = Object.fromEntries(ITEMS.map(i => [i.key, i.w]));
  const HOT = 8;            // 이 점수 이상이면 "높음"
  const MAX_SHIFT = 1.5;    // 학습해도 처음 값에서 이만큼까지만 움직임
  const PRIOR = 8;          // 처음 값을 지키는 힘(대략 표시 8개 분량) — 표시가 적을 때 크게 흔들리지 않게
  const TARGET_UP = 8.5, TARGET_DOWN = 7.5; // 기준선(8점)에서 위아래 대칭 — ▼ 목표를 6점으로 뒀더니 모든 가중치가 같이 내려갔음

  const cleanChecks = raw => KEYS.filter(k => Array.isArray(raw) ? raw.includes(k) : !!(raw && raw[k] === true));
  const weightOf = (w, k) => Number.isFinite(w[k]) ? w[k] : BASE_WEIGHTS[k];
  const sum = (checks, w) => checks.reduce((s, k) => s + weightOf(w, k), BASE);

  // 학습으로도 못 넘는 상한(예전부터 정해 둔 규칙)
  function capOf(checks, hasFacts) {
    const has = k => checks.includes(k);
    let cap = 10;
    if (!hasFacts) cap = Math.min(cap, 6);
    if (has("repeat")) cap = Math.min(cap, 5);
    if (has("noise")) cap = Math.min(cap, 3);
    if (!has("forecast") && !has("number") && !has("event")) cap = Math.min(cap, 7);
    return cap;
  }
  function scoreOf(checks, weights, hasFacts) {
    const s = Math.max(1, Math.min(capOf(checks, hasFacts), sum(checks, weights || BASE_WEIGHTS)));
    return Math.round(s * 10) / 10;
  }
  const impactOf = s => s >= HOT ? "high" : s >= 4 ? "medium" : "low";
  const hasFactsOf = c => (c.updates || []).some(u => u && Array.isArray(u.facts) && u.facts.length);
  const channelBonus = c => { const n = new Set((c.sources || []).map(s => s && s.source)).size; return n >= 3 ? 1 : n === 2 ? 0.5 : 0; };

  // 카드 점수: 체크 항목이 붙은 이력 중 가장 높은 것. 재검사(verified)가 있으면 마지막 재검사와 그 뒤 것만. 체크가 하나도 없으면 null(옛 카드)
  function cardScore(c, weights) {
    const ups = (c.updates || []).filter(u => u && !u.feedback && Array.isArray(u.checks));
    if (!ups.length) return null;
    let v = -1;
    ups.forEach((u, i) => { if (u.verified) v = i; });
    const hasFacts = hasFactsOf(c);
    let best = null;
    for (const u of ups.slice(Math.max(0, v))) {
      const checks = cleanChecks(u.checks), score = scoreOf(checks, weights, hasFacts);
      if (!best || score > best.score) best = { score, checks };
    }
    return { ...best, hasFacts };
  }
  function explain(checks, weights) {
    const w = weights || BASE_WEIGHTS, n = x => (x >= 0 ? "+" : "") + Math.round(x * 10) / 10;
    return [`기본 ${BASE}`, ...ITEMS.filter(i => checks.includes(i.key)).map(i => `${i.label} ${n(weightOf(w, i.key))}`)].join(" · ");
  }

  // 학습: ▲ 카드는 8.5점 이상, ▼ 카드는 7.5점 이하가 되도록 가중치를 조금씩 옮김(처음 값에서 멀어질수록 벌점).
  // 예시 하나 = {checks, hasFacts, bonus, up}. 매번 전체 표시로 처음부터 다시 계산해서, 표시를 지우면 영향도 사라짐.
  // ▲와 ▼ 개수가 크게 다르면 적은 쪽 하나를 최대 3배로 쳐서 한쪽으로만 쏠리지 않게 함.
  function train(examples) {
    const w = { ...BASE_WEIGHTS };
    if (!examples.length) return w;
    const nUp = examples.filter(e => e.up).length, nDown = examples.length - nUp;
    const heavy = (mine, other) => mine && other > mine ? Math.min(3, other / mine) : 1;
    const cw = e => e.up ? heavy(nUp, nDown) : heavy(nDown, nUp);
    const lr = 1 / (10 * examples.reduce((s, e) => s + cw(e), 0) + PRIOR);
    for (let step = 0; step < 1500; step++) {
      const grad = Object.fromEntries(KEYS.map(k => [k, PRIOR * (w[k] - BASE_WEIGHTS[k])]));
      for (const e of examples) {
        const s = sum(e.checks, w) + (e.bonus || 0);
        const err = e.up ? Math.min(0, s - TARGET_UP) : Math.max(0, s - TARGET_DOWN);
        if (err) for (const k of e.checks) grad[k] += cw(e) * err;
      }
      for (const k of KEYS) {
        const lo = Math.max(BASE_WEIGHTS[k] - MAX_SHIFT, BASE_WEIGHTS[k] > 0 ? 0 : -Infinity);
        const hi = Math.min(BASE_WEIGHTS[k] + MAX_SHIFT, BASE_WEIGHTS[k] < 0 ? 0 : Infinity);
        w[k] = Math.max(lo, Math.min(hi, w[k] - lr * grad[k]));
      }
    }
    for (const k of KEYS) w[k] = Math.round(w[k] * 100) / 100;
    return w;
  }
  // 맞힘: ▲는 8점 이상, ▼는 8점 미만이면 맞은 것
  const isHit = (e, w) => (scoreOf(e.checks, w, e.hasFacts) + (e.bonus || 0) >= HOT) === e.up;
  function evaluate(examples) {
    // "안 본 표시도 맞히나": 표시를 최대 10묶음으로 나눠, 한 묶음을 빼고 배운 가중치로 그 묶음을 맞혀 봄(외운 것 빼기)
    const folds = Math.min(10, examples.length);
    const base = { upHit: 0, downHit: 0 }, learned = { upHit: 0, downHit: 0 };
    for (let f = 0; f < folds; f++) {
      const w = train(examples.filter((_, i) => i % folds !== f));
      for (const e of examples.filter((_, i) => i % folds === f)) {
        const key = e.up ? "upHit" : "downHit";
        if (isHit(e, BASE_WEIGHTS)) base[key]++;
        if (isHit(e, w)) learned[key]++;
      }
    }
    const up = examples.filter(e => e.up).length;
    return { up, down: examples.length - up, base, learned };
  }

  globalThis.RadarScore = { BASE, ITEMS, KEYS, BASE_WEIGHTS, HOT, cleanChecks, scoreOf, impactOf, cardScore, channelBonus, explain, train, evaluate };
})();
