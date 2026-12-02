// web/js/view.js: pure screen model. Engine output -> figures (rows of {ch, cls}), labels, plain text, lines.
// No DOM, no network. app.js paints what this returns.
import { bar } from "./ascii.js";
import { source } from "./engine.js";

export const WIDTH = 44;

// engine SOURCES id -> References card id (every card exists in index.html)
export const REF = {
  "zone-minutes": "ref-zone-minutes", trimp: "ref-trimp", srpe: "ref-srpe",
  "fitness-fatigue": "ref-fitness-fatigue", monotony: "ref-monotony", readiness: "ref-readiness",
  "data-check": "ref-data-check", baseline: "ref-baseline", "load-spike": "ref-load-spike",
  "vo2-trend": "ref-vo2-trend", "load-call": "ref-load-call", sleep: "ref-sleep", "sport-view": "ref-sport-view",
  "hr-density": "ref-zone-minutes", "max-hr": "ref-zone-minutes", "rate-effort": "ref-srpe",
};

const round = (x, d = 0) => { const f = 10 ** d; return Math.round(x * f) / f; };
const cells = (text, cls = "") => [...text].map((ch) => ({ ch, cls }));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const SPORT = { squash: "Squash", running: "Run", walking: "Walk", cycling: "Ride", strength: "Strength", hiit: "HIIT", other: "Workout" };
export const sportName = (s) => SPORT[s] || "Workout";
export const ago = (d) => (d === 0 ? "today" : d === -1 ? "yesterday" : `${-d} days ago`);

// 1. Today's call, in plain words. Never "no call": thin HRV falls back to load (engine todayCall).
function callBlock(t) {
  const headline = t.call === "hard" ? "Train hard" : "Go easy";
  const cls = t.call === "hard" ? "z3" : "z1";
  let reason;
  if (t.basis === "hrv") {
    reason = t.call === "hard"
      ? "Your heart-rate variability this week is inside your normal range, so a hard session is fine."
      : t.z < 0
        ? "Your heart-rate variability this week is below your normal range: you may still be recovering."
        : "Your heart-rate variability this week is above your normal range, which can also mean you are not fully recovered.";
  } else if (t.ratio == null) {
    reason = "No training in the last 4 weeks, so ease back in.";
  } else {
    const pct = Math.round(t.ratio * 100);
    reason = t.call === "hard"
      ? `This week's load is ${pct} % of your usual week, so there is room for a hard session.`
      : `This week's load is already ${pct} % of your usual week. Keep today easy.`;
  }
  const basis = t.basis === "hrv" ? "from your HRV" : "from your training load (not enough HRV yet)";
  const ref = t.basis === "hrv" ? REF.readiness : REF["load-call"];
  return { id: "call", ref, source: t.source, headline, cls, reason, basis,
    label: `Today's call: ${headline}, ${basis}. ${reason}`, rows: [] };
}

// 2. This week against your usual week: two bars on one scale.
function weekBlock(features, t) {
  const last7 = features.workouts.filter((w) => w.day > -7);
  const top = Math.max(t.acute, t.usual, 1);
  const line = (name, v, cls) => cells(`${name.padEnd(10)} ${bar((v / top) * 100)} ${String(round(v)).padStart(5)}`, cls);
  const label = `This week: load ${round(t.acute)} from ${plural(last7.length, "session")}; your usual week is ${round(t.usual)}`;
  const kcal = last7.reduce((n, w) => n + (w.kcal || 0), 0);
  const burned = kcal ? `, ${round(kcal)} kcal` : "";
  const summary = t.usual
    ? `Load ${round(t.acute)} from ${plural(last7.length, "session")}${burned}, against a usual week of ${round(t.usual)}.`
    : `Load ${round(t.acute)} from ${plural(last7.length, "session")}${burned}. No usual week yet.`;
  return { id: "week", ref: REF.trimp, source: source("trimp"), title: "This week", summary,
    explain: "Load = minutes weighted by heart-rate zone. Usual = your average week over the last 4.",
    stats: [{ k: "sessions", v: String(last7.length) }, { k: "minutes", v: String(round(last7.reduce((s, w) => s + w.min, 0))) }],
    label, plain: label, rows: [line("this week", t.acute, "z2"), line("usual", t.usual, "muted")] };
}

// 3. Last session: what it was, how hard, where the time went.
function lastBlock(features) {
  const w = [...features.workouts].sort((a, b) => a.day - b.day).at(-1);
  if (!w) return null;
  const zones = w.zone_min.map((m, k) => cells(`Z${k + 1} ${bar((m / Math.max(w.min, 1)) * 100)} ${String(round(m)).padStart(3)} min`, `z${k + 1}`));
  const stats = [{ k: "minutes", v: String(round(w.min)) }, { k: "load", v: String(round(w.trimp)) }];
  if (w.effort != null) stats.push({ k: "effort", v: `${round(w.effort)}/10` });
  const label = `Last session: ${sportName(w.sport)}, ${ago(w.day)}, ${round(w.min)} min, load ${round(w.trimp)}${w.effort != null ? `, effort ${round(w.effort)} of 10` : ""}`;
  const summary = `${sportName(w.sport)}, ${ago(w.day)}: ${round(w.min)} minutes, load ${round(w.trimp)}${w.kcal != null ? `, ${round(w.kcal)} kcal` : ""}${w.effort != null ? `, effort ${round(w.effort)}/10` : ""}.`;
  return { id: "last", ref: REF["zone-minutes"], source: source("zone-minutes"), title: "Last session", summary,
    explain: "Minutes in each heart-rate zone. Effort is your rating on the Watch.", stats, label, plain: label, rows: zones };
}

export const hm = (min) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")} min`;

// 5. Sleep: last night against your usual, and the last seven nights as bars (descriptive; the call does not use it).
function sleepBlock(analysis) {
  const s = analysis.sleep;
  if (!s || s.last == null) return null;
  const top = Math.max(600, ...s.nights7.map((n) => n.min || 0));
  const rows = s.nights7.map((n) => cells(`${dayName(n.day).padEnd(4)}${n.min == null ? "\u00b7".repeat(20) + "  \u2014" : `${bar((n.min / top) * 100)} ${hm(n.min).replace(" min", "m").replace(" h ", "h")}`}`,
    n.min == null ? "muted" : n.min >= (s.avg7 || 0) ? "z1" : "z3"));
  const usual = s.avg7 != null ? `, against your usual ${hm(s.avg7)}` : "";
  const summary = `${s.lastDay === 0 ? "Last night" : `${-s.lastDay} nights ago`} you slept ${hm(s.last)}${usual}.`;
  return { id: "sleep", ref: REF.sleep, source: s.source, title: "Sleep", summary, label: summary, plain: summary, rows };
}

// 6. VO2 max: the latest estimate and its trend over four weeks.
function fitnessBlock(analysis, features) {
  const pts = features.days.filter((d) => d.vo2 != null);
  if (!pts.length) return null;
  const latest = pts[pts.length - 1];
  const t = analysis.vo2Trend.value;
  const trend = t == null ? "" : Math.abs(t) < 0.3 ? ", steady over four weeks" : `, ${t > 0 ? "up" : "down"} ${round(Math.abs(t), 1)} over four weeks`;
  const summary = `VO2 max ${round(latest.vo2, 1)} ml/kg/min${trend}.`;
  const lo = Math.min(...pts.map((p) => p.vo2)) - 2, hi = Math.max(...pts.map((p) => p.vo2)) + 2;
  const rows = pts.slice(-5).map((p) => cells(`${ago(p.day).padEnd(12)}${bar(((p.vo2 - lo) / Math.max(hi - lo, 1)) * 100)} ${round(p.vo2, 1)}`, "z2"));
  return { id: "fitness", ref: REF["vo2-trend"], source: analysis.vo2Trend.source, title: "VO2 max", summary, label: summary, plain: summary, rows };
}

const dayName = (day) => new Date(Date.now() + day * 86_400_000).toLocaleDateString("en-US", { weekday: "short" });

// The whole today screen. Website, iOS app and API share this one model.
export function todayModel(analysis, features) {
  const call = callBlock(analysis.today);
  return { call: { ...call, plain: call.label }, week: weekBlock(features, analysis.today), last: lastBlock(features), zones: zoneBars(features),
           sleep: sleepBlock(analysis), fitness: fitnessBlock(analysis, features) };
}

export const figureText = (fig) => fig.rows.map((r) => r.map((c) => c.ch).join(""));

const ZONE_NAMES = ["recovery", "endurance", "tempo", "threshold", "maximum"];
// 4. Zone bars from 60-day zone minutes.
export function zoneBars(features) {
  const tot = [0, 0, 0, 0, 0];
  for (const w of features.workouts) w.zone_min.forEach((m, k) => { tot[k] += m; });
  const all = tot.reduce((s, v) => s + v, 0);
  const base = { id: "zones", ref: REF["zone-minutes"], source: source("zone-minutes"), title: "Heart-rate zones", summary: "No heart-rate workouts yet.",
    explain: "Share of workout time in each zone, as % of your max heart rate: Z1 is 50–60 %, Z5 is 90–100 %." };
  if (!all) return { ...base, label: "Zone minutes: no heart-rate workouts yet", plain: "Zone minutes: no heart-rate workouts yet",
                     stats: [], rows: [cells("no heart-rate workouts yet", "muted")] };
  const pct = tot.map((m) => Math.round((m / all) * 100));
  const label = `Zone minutes: ${pct.map((p, k) => `z${k + 1} ${p}%`).join(", ")}`;
  const top = pct.indexOf(Math.max(...pct));
  const summary = `${round(all)} minutes of workout heart rate, most of it Z${top + 1} ${ZONE_NAMES[top]} (${pct[top]} %).`;
  return { ...base, label, plain: label, summary, stats: [{ k: "workout time", v: `${round(all)} min` }],
           rows: pct.map((p, k) => cells(`Z${k + 1} ${ZONE_NAMES[k].padEnd(9)} ${bar(p)} ${String(p).padStart(3)}%`, `z${k + 1}`)) };
}

export const storedLine = (features) =>
  features ? `Local copy: ${features.days.length} days of summaries` : "No local copy";

export function progressLine(lines, bytes, total) {
  const text = `Reading export: ${Math.round((lines || 0) / 1000)}k lines`;
  // with the 20-cell bar the line must still fit 44 columns, so the text shortens to "412k lines"
  return bytes && total ? `[${bar((bytes / total) * 100)}] ${Math.round((lines || 0) / 1000)}k lines` : text;
}

// One worker message -> next import state.
export function onImportMessage(state, msg) {
  if (msg.error) return { ...state, progress: null, error: msg.error, done: null };
  if (msg.done) return { ...state, progress: null, error: null, done: msg.features };
  if (msg.progress != null) {
    const pct = msg.bytes && msg.total ? Math.round((msg.bytes / msg.total) * 100) : null;
    const label = `Import progress: ${Math.round(msg.progress / 1000)} thousand lines read${pct == null ? "" : `, ${pct} percent`}`;
    return { ...state, error: null, progress: { id: "progress", label, plain: label,
             rows: [cells(progressLine(msg.progress, msg.bytes, msg.total), "z2")] } };
  }
  return state;
}

// ---- detail views: real numbers behind each block (pure; dates from day offsets, local time) ----
const DAY_MS = 86_400_000;
export const dateLabel = (day, nowMs = Date.now()) =>
  new Date(nowMs + day * DAY_MS).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const sum = (a) => a.reduce((s, v) => s + v, 0);
const weekBlocks = (features, n = 8) => Array.from({ length: n }, (_, k) => {
  const hi = -7 * k, lo = hi - 6;                                   // k = 0: the last 7 days
  return { k, ws: features.workouts.filter((w) => w.day <= hi && w.day >= lo),
           load: sum(features.days.filter((d) => d.day <= hi && d.day >= lo).map((d) => d.trimp || 0)) };
}).filter((b) => -7 * b.k - 6 > -features.window_days - 6);
const weekName = (k) => (k === 0 ? "this week" : k === 1 ? "last week" : `${k} weeks ago`);

// This week: each of the last 7 days, then 8 weekly totals against your usual week.
export function weekDetail(analysis, features, nowMs = Date.now()) {
  const t = analysis.today;
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = i - 6;
    const ws = features.workouts.filter((w) => w.day === day);
    return { day, date: dateLabel(day, nowMs), load: round(sum(ws.map((w) => w.trimp))), kcal: round(sum(ws.map((w) => w.kcal || 0))),
      sessions: ws.map((w) => ({ sport: sportName(w.sport), min: round(w.min), load: round(w.trimp), effort: w.effort, kcal: w.kcal })) };
  });
  const weeks = weekBlocks(features).map((b) => ({ name: weekName(b.k), load: round(b.load), sessions: b.ws.length,
    minutes: round(sum(b.ws.map((w) => w.min))), kcal: round(sum(b.ws.map((w) => w.kcal || 0))) }));
  const top = Math.max(1, ...weeks.map((w) => w.load), t.usual);
  return { days, weeks: weeks.map((w) => ({ ...w, bar: bar((w.load / top) * 100) })), usual: round(t.usual), acute: round(t.acute),
    ratio: t.usual ? round((t.acute / t.usual) * 100) : null, source: source("trimp"), ref: REF.trimp };
}

// Sessions: the last one in full against your history in that sport, then the recent list.
export function sessionDetail(analysis, features, nowMs = Date.now()) {
  const ws = [...features.workouts].sort((a, b) => a.day - b.day);
  const last = ws.at(-1) || null;
  const sv = last ? analysis.sportView[last.sport] : null;
  const row = (w) => ({ date: dateLabel(w.day, nowMs), ago: ago(w.day), sport: sportName(w.sport), min: round(w.min), load: round(w.trimp),
    effort: w.effort, kcal: w.kcal, srpe: w.srpe, zones: w.zone_min.map((m) => round(m)) });
  return {
    last: last && { ...row(last), vsSport: sv && sv.mean != null ? { mean: round(sv.mean), count: sv.count, pct: sv.mean ? round((last.trimp / sv.mean) * 100) : null } : null },
    recent: ws.slice(-12).reverse().map(row),
    source: source("zone-minutes"), ref: REF["zone-minutes"],
  };
}

// Zones: 60-day share, week by week, and by sport. Each stacked bar is 24 cells coloured by zone.
const STACK = 24;
function stack(z) {
  const tot = sum(z);
  if (!tot) return [{ ch: "·".repeat(STACK), cls: "muted" }];
  const cellsN = z.map((m) => Math.round((m / tot) * STACK));
  const fix = STACK - sum(cellsN);
  cellsN[cellsN.indexOf(Math.max(...cellsN))] += fix;
  return cellsN.flatMap((n, k) => (n > 0 ? [{ ch: "█".repeat(n), cls: `z${k + 1}` }] : []));
}
export function zoneDetail(features) {
  const add = (acc, w) => acc.map((m, k) => m + (w.zone_min[k] || 0));
  const total = features.workouts.reduce(add, [0, 0, 0, 0, 0]);
  const weeks = weekBlocks(features).map((b) => { const z = b.ws.reduce(add, [0, 0, 0, 0, 0]); return { name: weekName(b.k), minutes: round(sum(z)), zones: z.map((m) => round(m)), stack: stack(z) }; });
  const sports = [...new Set(features.workouts.map((w) => w.sport))].map((s) => {
    const sw = features.workouts.filter((w) => w.sport === s);
    const z = sw.reduce(add, [0, 0, 0, 0, 0]);
    return { sport: sportName(s), sessions: sw.length, minutes: round(sum(z)), zones: z.map((m) => round(m)), stack: stack(z) };
  });
  return { total: total.map((m) => round(m)), minutes: round(sum(total)), stack: stack(total), weeks, sports, names: ZONE_NAMES,
    source: source("zone-minutes"), ref: REF["zone-minutes"] };
}

// The spoken brief: written from the same numbers the page shows, with fixed templates (no AI reads your data).
// Plain words only, so it passes the relay's privacy filter (letters, digits, plain punctuation, at most 600 characters).
export function briefText(model, max = 600) {
  const strip = (s) => String(s || "").replace(/[^A-Za-z0-9 .,;:%'()/\-’–—]/g, "");
  const parts = [`${model.call.headline}.`, model.call.reason];
  if (model.last && model.last.summary) parts.push(`Last session: ${model.last.summary}`);
  if (model.week && model.week.summary) parts.push(`This week: ${model.week.summary.replace(/^Load/, "load")}`);
  let text = "";
  for (const p of parts.map(strip)) {
    const next = text ? `${text} ${p}` : p;
    if (next.length > max) break;
    text = next;
  }
  return text;
}

// ---- talk to your API: a question in plain words -> an answer from your own data, and the request behind it ----
// Keyword intents, on the device (no AI). Answers use the page's own numbers; the curl shows the API call involved.
const SPORT_WORDS = [[/squash/, "squash"], [/\brun|running|jog/, "running"], [/walk/, "walking"], [/ride|cycl|bike/, "cycling"],
  [/strength|weights|gym|lift/, "strength"], [/hiit|interval/, "hiit"]];
const plain = (s) => String(s || "").replace(/[^A-Za-z0-9 .,;:%'()/\-’–—]/g, "");

export function answerQuestion(question, { model, week, session, zones, features, relay }) {
  const q = String(question || "").toLowerCase();
  const read = `curl -H "Authorization: Bearer $HH_SESSION" \\\n  "${relay}/v1/me/records?after=0"\n# each record opens with your private key, on your device`;
  const n = features ? features.workouts.length : 0;
  const mins = q.match(/(\d+)\s*(?:min|minute)/);
  if (mins && /send|log|post|add|record|save/.test(q)) {
    const sport = (SPORT_WORDS.find(([re]) => re.test(q)) || [null, "other"])[1];
    const m = Math.min(Number(mins[1]), 600);
    const body = JSON.stringify({ v: 1, workouts: [{ sport, start_s: m * 60, end_s: 0 }] });
    const noun = { squash: "squash session", running: "run", walking: "walk", cycling: "ride", strength: "strength session", hiit: "HIIT session" }[sport] || "workout";
    return { intent: "write", answer: plain(`Here is the request that adds a ${m} minute ${noun} to your API. Your iPhone app sends the same thing, with heart rate.`),
      curl: `curl -X POST "${relay}/v1/me/records" \\\n  -H "Authorization: Bearer $HH_TOKEN" -H "Content-Type: application/json" \\\n  -d '${body}'` };
  }
  if (!n) return { intent: "empty", answer: "There are no workouts yet. Log in on the iPhone app and up to 60 days of workouts arrive here.", curl: read };
  if (/sleep|slept|bed|rest(ed)? last night/.test(q)) {
    return { intent: "sleep", curl: read, answer: plain(model.sleep ? model.sleep.summary : "There is no sleep data yet. Wear your Watch to bed and it arrives with your next sync.") };
  }
  if (/vo2|fitness|cardio|aerobic/.test(q)) {
    return { intent: "vo2", curl: read, answer: plain(model.fitness ? model.fitness.summary : "There is no VO2 max estimate yet. The Watch makes one after outdoor walks, runs or hikes.") };
  }
  if (/calor|kcal|burn|energy/.test(q)) {
    const wk = week.days.reduce((s, d) => s + (d.kcal || 0), 0);
    const L = session.last;
    return { intent: "calories", curl: read, answer: plain(`This week you burned ${round(wk)} kcal across ${plural(week.days.reduce((s, d) => s + d.sessions.length, 0), "session")}.${L && L.kcal != null ? ` Your last session, ${L.sport.toLowerCase()} ${L.ago}, burned ${L.kcal} kcal.` : ""}`) };
  }
  if (/zone|heart rate|intens|hard was/.test(q)) {
    const top = zones.total.indexOf(Math.max(...zones.total));
    return { intent: "zones", curl: read, answer: plain(`In the last 60 days you spent ${zones.minutes} minutes with workout heart rate. Most of it was zone ${top + 1}, ${zones.names[top]}, at ${Math.round((zones.total[top] / Math.max(zones.minutes, 1)) * 100)} %.`) };
  }
  if (/how many|count|number of|sessions/.test(q)) {
    const bySport = [...new Set(features.workouts.map((w) => w.sport))].map((s) => `${features.workouts.filter((w) => w.sport === s).length} ${sportName(s).toLowerCase()}`);
    return { intent: "count", curl: read, answer: plain(`You have ${plural(n, "workout")} in the last 60 days: ${bySport.join(", ")}.`) };
  }
  if (/last|latest|previous|recent|yesterday|session|workout/.test(q)) {
    return { intent: "last", curl: read, answer: plain(model.last ? `Your last session: ${model.last.summary}` : "No sessions yet.") };
  }
  if (/week|load|usual|month/.test(q)) {
    return { intent: "week", curl: read, answer: plain(`This week: ${model.week.summary.replace(/^Load/, "load")}${week.ratio != null ? ` That is ${week.ratio} % of your usual week.` : ""}`) };
  }
  if (/train|hard|easy|should|today|recover|rest|ready/.test(q)) {
    return { intent: "call", curl: read, answer: plain(`${model.call.headline}. ${model.call.reason}`) };
  }
  if (/api|curl|request|endpoint/.test(q)) {
    return { intent: "api", curl: read, answer: "Your workouts come from your own API: records your devices send, opened with your private key on this device." };
  }
  return { intent: "unknown", curl: read, answer: "Ask about today's call, this week, your last session, sleep, VO2 max, heart-rate zones, calories, or how many workouts you have." };
}

// The logged-out welcome, word for word on the website and in the iPhone app.
// Asked once per login before anything goes to Gradium (App Store 5.1.2: say what goes to a third-party AI, and ask).
export const VOICE_CONSENT = {
  title: "Use Gradium for voice?",
  body: "Voice uses Gradium, a speech service outside HuskyHealth. To read an answer aloud, its text (a few sentences of numbers, no name, no records) goes to Gradium through the relay. To ask out loud, up to 5 seconds of your voice goes too. Nothing is stored. You are asked once each time you log in.",
};

export const WELCOME = "Log in and up to 60 days of your workouts arrive, encrypted.";

// ---- Detail pages, as data: the website (app.js) and the iPhone app draw these same blocks, word for word ----
// Blocks: { t: "lede" | "subhead" | "empty", text } · { t: "facts", items: [[k, v]] } · { t: "stack", cells }
//         { t: "table", head, rows, num: [column indexes], narrow } · { t: "method", source, ref }
// A table cell is a string, { ch, cls } (a coloured label such as Z3) or { stack: cells } (a zone-mix bar).
// The order of the rows under today's call, on the website and in the app: zones, last session, this week, VO2 max,
// then sleep. Each row opens its detail page (row id -> page id).
export const ROW_ORDER = ["zones", "last", "week", "fitness", "sleep"];
export const ROW_PAGE = { zones: "zones", last: "session", week: "week", fitness: "fitness", sleep: "sleep" };
export const todayRows = (model) => ROW_ORDER.map((id) => model[id]).filter(Boolean);
export const DETAIL_PAGES = [["zones", "Heart-rate zones"], ["session", "Sessions"], ["week", "This week"], ["fitness", "VO2 max"], ["sleep", "Sleep"]];
const EMPTY_NOTE = { t: "empty", text: "Nothing here yet. Import your export or log in to your account." };
const dash = "\u2014";

export function detailBlocks(id, an, f, hasData = true) {
  if (!hasData) return [EMPTY_NOTE];
  if (id === "week") {
    const w = weekDetail(an, f);
    return [
      { t: "lede", text: w.ratio == null ? "No training in the last four weeks yet." : `This week's load is ${w.acute}, ${w.ratio} % of your usual week (${w.usual}).` },
      { t: "subhead", text: "Day by day" },
      { t: "table", head: ["day", "sessions", "load", "kcal"], num: [2, 3], rows: w.days.map((d) => [d.date,
        d.sessions.length ? d.sessions.map((x) => `${x.sport} ${x.min} min${x.effort != null ? ` \u00b7 effort ${x.effort}` : ""}`).join(", ") : "rest",
        d.load ? String(d.load) : dash, d.kcal ? String(d.kcal) : dash]) },
      { t: "subhead", text: "Week by week" },
      { t: "table", head: ["week", "load", "", "sessions", "minutes", "kcal"], num: [1, 3, 4, 5], rows: w.weeks.map((x, i) => [x.name, String(x.load),
        { stack: [{ ch: x.bar, cls: i === 0 ? "z1" : "z2" }] }, String(x.sessions), String(x.minutes), x.kcal ? String(x.kcal) : dash]) },
      { t: "method", source: w.source, ref: w.ref },
    ];
  }
  if (id === "session") {
    if (!f.workouts.length) return [EMPTY_NOTE];
    const s = sessionDetail(an, f);
    const L = s.last;
    return [
      { t: "subhead", text: "Last session" },
      { t: "facts", items: [["date", `${L.date} (${L.ago})`], ["sport", L.sport], ["minutes", String(L.min)], ["load", String(L.load)],
        ["effort", L.effort != null ? `${L.effort}/10 (Watch)` : "not rated"], ["session-RPE", L.srpe != null ? String(L.srpe) : dash],
        ["calories", L.kcal != null ? `${L.kcal} kcal` : dash],
        ["vs your " + L.sport.toLowerCase(), L.vsSport ? `${L.vsSport.pct} % of your average load (${L.vsSport.mean}, ${L.vsSport.count} sessions)` : "first one"]] },
      { t: "table", head: ["zone", "minutes"], num: [1], narrow: true, rows: L.zones.map((m, k) => [{ ch: `Z${k + 1}`, cls: `z${k + 1}` }, String(m)]) },
      { t: "subhead", text: "Recent sessions" },
      { t: "table", head: ["date", "sport", "min", "load", "kcal", "effort", "Z1", "Z2", "Z3", "Z4", "Z5"], num: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        rows: s.recent.map((r) => [r.date, r.sport, String(r.min), String(r.load), r.kcal != null ? String(r.kcal) : dash,
          r.effort != null ? String(r.effort) : dash, ...r.zones.map(String)]) },
      { t: "method", source: s.source, ref: s.ref },
    ];
  }
  if (id === "sleep") {
    const nights = f.days.filter((d) => d.sleep_min != null).slice(-14).reverse();
    if (!nights.length) return [EMPTY_NOTE];
    const s = an.sleep;
    return [
      { t: "lede", text: `Last night ${hm(s.last)}. Your 7-night average is ${hm(s.avg7)}${s.avg28 != null ? `, 28-night ${hm(s.avg28)}` : ""}.` },
      { t: "table", head: ["night", "asleep", "vs 7-night average"], num: [1, 2], rows: nights.map((d) => [dateLabel(d.day), hm(d.sleep_min),
        `${d.sleep_min >= s.avg7 ? "+" : "\u2212"}${hm(Math.abs(d.sleep_min - s.avg7))}`]) },
      { t: "method", source: s.source, ref: "ref-sleep" },
    ];
  }
  if (id === "fitness") {
    const pts = f.days.filter((d) => d.vo2 != null).reverse();
    if (!pts.length) return [EMPTY_NOTE];
    const t = an.vo2Trend.value;
    return [
      { t: "lede", text: `Apple estimates VO2 max after outdoor walks, runs and hikes. ${t == null ? "" : `Over four weeks it moved ${t >= 0 ? "up" : "down"} ${Math.abs(Math.round(t * 10) / 10)} ml/kg/min.`}` },
      { t: "table", head: ["day", "VO2 max (ml/kg/min)"], num: [1], narrow: true, rows: pts.map((d) => [dateLabel(d.day), String(Math.round(d.vo2 * 10) / 10)]) },
      { t: "method", source: an.vo2Trend.source, ref: "ref-vo2-trend" },
    ];
  }
  if (id === "zones") {
    if (!f.workouts.length) return [EMPTY_NOTE];
    const z = zoneDetail(f);
    const pct = (m, tot) => (tot ? `${Math.round((m / tot) * 100)} %` : dash);
    return [
      { t: "lede", text: `${z.minutes} minutes of workout heart rate in the last 60 days. Zones are % of your highest recorded heart rate: Z1 50\u201360 %, up to Z5 90\u2013100 %.` },
      { t: "stack", cells: z.stack },
      { t: "table", head: ["zone", "", "minutes", "share"], num: [2, 3], narrow: true, rows: z.total.map((m, k) => [{ ch: `Z${k + 1}`, cls: `z${k + 1}` }, z.names[k], String(m), pct(m, z.minutes)]) },
      { t: "subhead", text: "Week by week" },
      { t: "table", head: ["week", "mix", "minutes"], num: [2], rows: z.weeks.map((w) => [w.name, { stack: w.stack }, String(w.minutes)]) },
      { t: "subhead", text: "By sport" },
      { t: "table", head: ["sport", "mix", "sessions", "minutes"], num: [2, 3], rows: z.sports.map((x) => [x.sport, { stack: x.stack }, String(x.sessions), String(x.minutes)]) },
      { t: "method", source: z.source, ref: z.ref },
    ];
  }
  return [EMPTY_NOTE];
}

// Who it is for, under the welcome when logged out (website and app, word for word; at most 70 words).
export const ABOUT = "Built at Northeastern for athletes in season. Varsity and club players juggle training, travel and classes; HuskyHealth turns every Apple Watch or Garmin session into one daily call, hard or easy, from your recovery and weekly load. Ask it out loud and Gradium's AI voice answers. For developers, it is a personal REST API: your workouts, encrypted so only you can read them, for your own site or tools.";
