/**
 * 三題分流照護系統：後端
 * - 提供 public/ 靜態網頁
 * - /api/cases 以 Neon Postgres 保存虛構個案（環境變數 DATABASE_URL）
 * - 未設定 DATABASE_URL 時改用記憶體，方便本機測試
 */
"use strict";

const path = require("path");
const express = require("express");

const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = process.env.DATABASE_URL || "";
const MAX_CASES = 500;
const ID_RE = /^[A-Za-z0-9-]{1,40}$/;

const app = express();
app.use(express.json({ limit: "64kb" }));
app.use(express.static(path.join(__dirname, "public")));

/* ---------- storage ---------- */
let store;

if (DATABASE_URL) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 });
  store = {
    kind: "neon",
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS cases (
        case_id    TEXT PRIMARY KEY,
        data       JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    },
    async list() {
      const r = await pool.query("SELECT data FROM cases ORDER BY data->>'authoredAt' DESC NULLS LAST");
      return r.rows.map((x) => x.data);
    },
    async count() {
      const r = await pool.query("SELECT count(*)::int AS n FROM cases");
      return r.rows[0].n;
    },
    async upsert(c) {
      await pool.query(
        `INSERT INTO cases (case_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (case_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [c.caseId, c]
      );
    },
    async replaceAll(list) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("DELETE FROM cases");
        for (const c of list) {
          await client.query("INSERT INTO cases (case_id, data) VALUES ($1, $2)", [c.caseId, c]);
        }
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    }
  };
} else {
  const mem = new Map();
  store = {
    kind: "memory",
    async init() {},
    async list() {
      return [...mem.values()].sort((a, b) => String(b.authoredAt || "").localeCompare(String(a.authoredAt || "")));
    },
    async count() { return mem.size; },
    async upsert(c) { mem.set(c.caseId, c); },
    async replaceAll(list) { mem.clear(); list.forEach((c) => mem.set(c.caseId, c)); }
  };
}

/* ---------- validation：只接受虛構個案的固定欄位 ---------- */
function clean(c) {
  if (!c || typeof c !== "object") return null;
  if (!ID_RE.test(String(c.caseId || ""))) return null;
  const ans = c.answers || {};
  const okAns = (v) => (v === 1 || v === 2 || v === 3 ? v : null);
  const str = (v, n) => String(v == null ? "" : v).slice(0, n);
  const out = {
    caseId: String(c.caseId),
    displayName: str(c.displayName, 40),
    age: Math.max(0, Math.min(120, Number(c.age) || 0)),
    gender: ["female", "male", "unknown"].includes(c.gender) ? c.gender : "unknown",
    nurseName: str(c.nurseName, 40),
    livingNote: str(c.livingNote, 120),
    declined: Boolean(c.declined),
    answers: { q19a: okAns(ans.q19a), q19b: okAns(ans.q19b), q19c: okAns(ans.q19c) },
    measures: Array.isArray(c.measures) ? c.measures.slice(0, 12).map((m) => str(m, 30)) : [],
    consent: {
      discuss: Boolean(c.consent && c.consent.discuss),
      referCommunity: Boolean(c.consent && c.consent.referCommunity),
      notifyFamily: Boolean(c.consent && c.consent.notifyFamily),
      declineReferral: Boolean(c.consent && c.consent.declineReferral)
    },
    followupMonths: [3, 6].includes(Number(c.followupMonths)) ? Number(c.followupMonths) : 3
  };
  for (const k of ["authoredAt", "referredAt", "prevAt"]) {
    if (c[k] && !Number.isNaN(Date.parse(c[k]))) out[k] = new Date(c[k]).toISOString();
  }
  if ([3, 4, 5, 6, 7, 8, 9].includes(Number(c.prevScore))) out.prevScore = Number(c.prevScore);
  if (Array.isArray(c.history)) {
    out.history = c.history.slice(-12)
      .filter((h) => h && !Number.isNaN(Date.parse(h.at)))
      .map((h) => ({ at: new Date(h.at).toISOString(), score: [3, 4, 5, 6, 7, 8, 9].includes(Number(h.score)) ? Number(h.score) : null }));
  }
  if (["pending", "contacted", "joined", "declined"].includes(c.referralStatus)) out.referralStatus = c.referralStatus;
  return out;
}

function cleanList(body) {
  if (!Array.isArray(body) || body.length > 50) return null;
  const list = body.map(clean);
  return list.every(Boolean) ? list : null;
}

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: "server error" });
});

/* ---------- API ---------- */
app.get("/api/health", wrap(async (req, res) => {
  res.json({ ok: true, storage: store.kind });
}));

app.get("/api/cases", wrap(async (req, res) => {
  res.json(await store.list());
}));

app.put("/api/cases/:id", wrap(async (req, res) => {
  const c = clean({ ...req.body, caseId: req.params.id });
  if (!c) return res.status(400).json({ error: "invalid case" });
  if ((await store.count()) >= MAX_CASES) return res.status(409).json({ error: "case limit reached" });
  await store.upsert(c);
  res.json(c);
}));

// 只在資料表為空時寫入預設虛構個案
app.post("/api/seed", wrap(async (req, res) => {
  if ((await store.count()) === 0) {
    const list = cleanList(req.body);
    if (!list) return res.status(400).json({ error: "invalid seed" });
    await store.replaceAll(list);
  }
  res.json(await store.list());
}));

// 「重設虛構個案」按鈕
app.post("/api/reset", wrap(async (req, res) => {
  const list = cleanList(req.body);
  if (!list) return res.status(400).json({ error: "invalid list" });
  await store.replaceAll(list);
  res.json(await store.list());
}));

store.init()
  .then(() => app.listen(PORT, () => console.log(`listening on ${PORT} (storage: ${store.kind})`)))
  .catch((e) => {
    console.error("database init failed:", e.message);
    process.exit(1);
  });
