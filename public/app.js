/**
 * app.js
 * 三題分流照護系統（社會衰弱組教學原型）
 * 流程依簡報第四部分：使用者 → 觸發條件 → 操作步驟 → 後續處理。
 * 全部為虛構個案，不含任何 HRS 個人層級資料。
 */

(function () {
  "use strict";

  const Engine = window.LonelinessFhirEngine;
  const STORAGE_KEY = "social_frailty_demo_cases_v3";
  const DAY = 86400000;

  const PRESETS = {
    caseA: {
      caseId: "DEMO-ELDER-001",
      displayName: "王美玉（虛構）",
      age: 78,
      gender: "female",
      nurseName: "陳護理師",
      livingNote: "與已婚子女同住，白天獨自在家",
      declined: false,
      answers: { q19a: 3, q19b: 2, q19c: 2 },
      measures: ["關懷訪視", "共餐"],
      consent: { discuss: true, referCommunity: true, notifyFamily: false, declineReferral: false },
      followupMonths: 3
    },
    caseB: {
      caseId: "DEMO-ELDER-002",
      displayName: "陳建國（虛構）",
      age: 74,
      gender: "male",
      nurseName: "陳護理師",
      livingNote: "獨居，偶爾到巷口公園散步",
      declined: false,
      answers: { q19a: 2, q19b: 1, q19c: null },
      measures: [],
      consent: { discuss: true, referCommunity: false, notifyFamily: false, declineReferral: false },
      followupMonths: 3
    },
    caseC: {
      caseId: "DEMO-ELDER-003",
      displayName: "林阿嬤（虛構）",
      age: 83,
      gender: "female",
      nurseName: "陳護理師",
      livingNote: "高齡聽力退化，不願填寫心理題目",
      declined: true,
      answers: { q19a: null, q19b: null, q19c: null },
      measures: [],
      consent: { discuss: false, referCommunity: false, notifyFamily: false, declineReferral: true },
      followupMonths: 3
    },
    blank: {
      caseId: "DEMO-ELDER-007",
      displayName: "新收案長者（虛構）",
      age: 72,
      gender: "female",
      nurseName: "陳護理師",
      livingNote: "",
      declined: false,
      answers: { q19a: null, q19b: null, q19c: null },
      measures: [],
      consent: { discuss: false, referCommunity: false, notifyFamily: false, declineReferral: false },
      followupMonths: 3
    }
  };

  // 虛構追蹤清單：history = 過去的評估；referredAt = 轉介日；referralStatus = 轉介後狀態
  const DEFAULT_QUEUE = [
    { ...PRESETS.caseA, authoredAt: "2026-12-10T09:30:00+08:00", referredAt: "2026-12-10T16:00:00+08:00", referralStatus: "contacted" },
    { ...PRESETS.caseB, authoredAt: "2026-12-11T10:15:00+08:00" },
    { ...PRESETS.caseC, authoredAt: "2026-12-12T14:20:00+08:00" },
    {
      caseId: "DEMO-ELDER-004",
      displayName: "李茂盛（虛構）",
      age: 81,
      gender: "male",
      nurseName: "林社工師",
      livingNote: "喪偶 1 年，與外籍看護同住",
      declined: false,
      answers: { q19a: 3, q19b: 3, q19c: 2 },
      measures: ["電話問安", "興趣小組", "交通協助"],
      consent: { discuss: true, referCommunity: true, notifyFamily: true, declineReferral: false },
      followupMonths: 3,
      authoredAt: "2026-12-13T11:00:00+08:00",
      history: [{ at: "2026-09-12T10:00:00+08:00", score: 9 }],
      referredAt: "2026-09-14T10:00:00+08:00",
      referralStatus: "joined"
    },
    {
      caseId: "DEMO-ELDER-005",
      displayName: "張秀蘭（虛構）",
      age: 69,
      gender: "female",
      nurseName: "陳護理師",
      livingNote: "每週參加據點共餐與太極班",
      declined: false,
      answers: { q19a: 1, q19b: 1, q19c: 1 },
      measures: [],
      consent: { discuss: false, referCommunity: false, notifyFamily: false, declineReferral: false },
      followupMonths: 6,
      authoredAt: "2026-12-14T15:10:00+08:00",
      history: [{ at: "2026-06-10T10:00:00+08:00", score: 5 }]
    },
    {
      caseId: "DEMO-ELDER-006",
      displayName: "黃春梅（虛構）",
      age: 76,
      gender: "female",
      nurseName: "林社工師",
      livingNote: "與配偶同住，但近期減少外出",
      declined: false,
      answers: { q19a: 3, q19b: 1, q19c: 1 },
      measures: ["關懷訪視"],
      consent: { discuss: true, referCommunity: true, notifyFamily: false, declineReferral: false },
      followupMonths: 3,
      authoredAt: "2026-12-15T09:45:00+08:00",
      history: [
        { at: "2026-06-15T10:00:00+08:00", score: 8 },
        { at: "2026-09-15T10:00:00+08:00", score: 7 }
      ],
      referredAt: "2026-06-19T14:00:00+08:00",
      referralStatus: "joined"
    }
  ];

  let current = deepClone(PRESETS.caseA);
  let caseQueue = loadQueue();
  let dashFilter = "all";

  const $ = (id) => document.getElementById(id);

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadQueue() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) { /* ignore */ }
    return deepClone(DEFAULT_QUEUE);
  }

  // 有後端（Render + Neon）時存資料庫；雙擊離線開啟時存本機 localStorage
  let useApi = false;

  async function detectApi() {
    if (!/^https?:$/.test(location.protocol)) return false;
    try {
      const r = await fetch("api/health", { cache: "no-store" });
      return r.ok;
    } catch (_) {
      return false;
    }
  }

  async function initStorage() {
    useApi = await detectApi();
    if (!useApi) return;
    try {
      let r = await fetch("api/cases", { cache: "no-store" });
      let list = await r.json();
      if (!Array.isArray(list) || list.length === 0) {
        r = await fetch("api/seed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(DEFAULT_QUEUE) });
        list = await r.json();
      }
      if (Array.isArray(list)) caseQueue = list;
    } catch (_) {
      useApi = false;
    }
  }

  function saveQueue(entry) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(caseQueue)); } catch (_) { /* ignore */ }
    if (!useApi) return Promise.resolve();
    const req = entry
      ? fetch(`api/cases/${encodeURIComponent(entry.caseId)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry) })
      : fetch("api/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(caseQueue) });
    return req.then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); })
      .catch((e) => showToast(`資料庫寫入失敗：${e.message}（已暫存本機）`));
  }

  function showToast(msg) {
    if (document.body.classList.contains("demo-on")) return; // 展示中不跳提示
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2600);
  }

  function fmtDate(d) {
    const x = new Date(d);
    return `${x.getFullYear()}/${String(x.getMonth() + 1).padStart(2, "0")}/${String(x.getDate()).padStart(2, "0")}`;
  }

  function recheckDate(rec) {
    const base = new Date(rec.authoredAt || Date.now());
    base.setMonth(base.getMonth() + (Number(rec.followupMonths) || 3));
    return base;
  }

  // 過去評估：優先看 history，相容舊資料的 prevScore
  function historyOf(rec) {
    if (Array.isArray(rec.history) && rec.history.length) return rec.history;
    if (rec.prevScore != null) return [{ at: rec.prevAt, score: rec.prevScore }];
    return [];
  }

  // 前次完整分數
  function prevOf(rec) {
    const h = historyOf(rec).filter((x) => x.score != null);
    return h.length ? h[h.length - 1] : null;
  }

  // 篩檢到轉介天數：以轉介日前最近一次評估為起點
  function daysToReferral(rec) {
    if (!rec.referredAt) return null;
    const r = new Date(rec.referredAt);
    const dates = [...historyOf(rec).map((x) => x.at), rec.authoredAt]
      .filter(Boolean).map((d) => new Date(d)).filter((d) => d <= r);
    if (!dates.length) return null;
    return (r - Math.max(...dates)) / DAY;
  }

  const REF_STATUS = [
    { key: "pending", label: "待聯絡" },
    { key: "contacted", label: "已聯絡" },
    { key: "joined", label: "已參加" },
    { key: "declined", label: "未參加" }
  ];
  const refLabel = (k) => (REF_STATUS.find((x) => x.key === k) || REF_STATUS[0]).label;

  function ensureMeasures(rec) {
    if (!Array.isArray(rec.measures)) rec.measures = [];
    return rec.measures;
  }

  /* ---------------- Tabs ---------------- */
  function initTabs() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        $(btn.dataset.tab).classList.add("active");
        if (btn.dataset.tab === "tab-dashboard") renderDashboard();
        if (btn.dataset.tab === "tab-fhir") renderFhirTab();
      });
    });
  }

  /* ---------------- 三題 ---------------- */
  function renderQuestionInputs() {
    const host = $("questions-host");
    host.innerHTML = "";
    Engine.ITEMS.forEach((it) => {
      const val = current.declined ? null : current.answers[it.key];
      const card = document.createElement("div");
      card.className = "q-card";
      card.innerHTML = `
        <div class="q-head">
          <span class="q-label">${it.elderZh}</span>
          <span class="q-dir">${it.direction}</span>
        </div>
        <div class="opt-group">
          <button type="button" class="opt-btn ${val === 1 ? "sel-1" : ""}" data-q="${it.key}" data-v="1">幾乎沒有</button>
          <button type="button" class="opt-btn ${val === 2 ? "sel-2" : ""}" data-q="${it.key}" data-v="2">有時</button>
          <button type="button" class="opt-btn ${val === 3 ? "sel-3" : ""}" data-q="${it.key}" data-v="3">常常</button>
          <button type="button" class="opt-btn ${val === null ? "sel-none" : ""}" data-q="${it.key}" data-v="null">未作答</button>
        </div>
      `;
      host.appendChild(card);
    });

    host.querySelectorAll(".opt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = btn.dataset.q;
        const v = btn.dataset.v === "null" ? null : Number(btn.dataset.v);
        if (v !== null) {
          current.declined = false;
          $("inp-declined").checked = false;
        }
        current.answers[q] = v;
        pruneMeasures();
        renderAllWorkbench();
      });
    });
  }

  // 題目改答後，移除已不再對應的措施
  function pruneMeasures() {
    const ev = Engine.evaluateAssessment(current);
    const allowed = new Set(Engine.carePathways(ev).flatMap((p) => p.item.measures));
    current.measures = ensureMeasures(current).filter((m) => allowed.has(m));
  }

  function syncFormFromState() {
    $("inp-caseId").value = current.caseId || "";
    $("inp-name").value = current.displayName || "";
    $("inp-age").value = current.age || 75;
    $("inp-gender").value = current.gender || "female";
    $("inp-nurse").value = current.nurseName || "";
    $("inp-living").value = current.livingNote || "";
    $("inp-declined").checked = Boolean(current.declined);
    $("chk-discuss").checked = Boolean(current.consent.discuss);
    $("chk-refer").checked = Boolean(current.consent.referCommunity);
    $("chk-family").checked = Boolean(current.consent.notifyFamily);
    $("chk-norefer").checked = Boolean(current.consent.declineReferral);
    $("inp-followup").value = String(current.followupMonths || 3);
  }

  /* ---------------- 判讀、觸發、分流 ---------------- */
  function renderResultPanel() {
    const ev = Engine.evaluateAssessment(current);
    const triggers = Engine.evaluateTriggers(ev);
    const paths = Engine.carePathways(ev);
    const measures = ensureMeasures(current);

    const hero = $("score-hero");
    hero.className = "score-hero";
    const badge = $("score-badge");
    badge.className = "status-badge";

    if (ev.branch === "complete") {
      hero.classList.add(ev.isHigh ? "hero-high" : "hero-normal");
      badge.classList.add(ev.isHigh ? "sb-high" : "sb-normal");
      $("score-num").innerHTML = `${ev.scoreRounde}<small> / 9 分</small>`;
      $("score-sub").textContent = `有效 3/3 題・HRS 平均 ${ev.hrsMean.toFixed(2)}`;
    } else if (ev.branch === "prorated") {
      hero.classList.add("hero-prorated");
      badge.classList.add("sb-prorated");
      $("score-num").innerHTML = `${ev.scoreUnrounded.toFixed(1)}<small> 分（估）</small>`;
      $("score-sub").textContent = `有效 2/3 題・ROUNDE = ${ev.scoreRounde}・不與 106421-1 混用`;
    } else {
      hero.classList.add("hero-absent");
      badge.classList.add("sb-absent");
      $("score-num").innerHTML = `無法計分`;
      $("score-sub").textContent = `有效 ${ev.nValid}/3 題・dataAbsentReason = ${ev.absentCode}`;
    }
    badge.textContent = ev.badgeLabel;

    // 3–9 分刻度
    const sc = $("score-scale");
    if (ev.branch === "absent") {
      sc.innerHTML = "";
    } else {
      const v = ev.branch === "prorated" ? ev.scoreUnrounded : ev.scoreRounde;
      const pct = ((v - 3) / 6) * 100;
      sc.innerHTML = `
        <div class="scale-track"><div class="scale-cut"></div><div class="scale-dot" style="left:${pct}%"></div></div>
        <div class="scale-lbl"><span>3</span><span>6</span><span>9</span></div>`;
    }

    // 觸發條件
    const tHost = $("trigger-host");
    const RULES = [
      { key: "care", label: "啟動照護", cond: "總分 ≥6" },
      { key: "followup", label: "進一步關懷", cond: "任一題「常常」" },
      { key: "manual", label: "人工追蹤", cond: "有效作答 <2 題" }
    ];
    tHost.innerHTML = RULES.map((r) => {
      const hit = triggers.find((t) => t.key === r.key);
      return `<div class="trigger ${hit ? "on t-" + r.key : ""}">
        <div class="trigger-name">${r.label}</div>
        <div class="trigger-cond">${hit ? hit.reason : r.cond}</div>
      </div>`;
    }).join("");

    // 分流措施
    const pHost = $("pathway-host");
    if (ev.branch === "absent") {
      pHost.innerHTML = `
        <div class="path-card path-absent">
          <div class="path-head"><span class="path-dir">人工追蹤</span></div>
          <p>不視為低風險。HRS 2022 分析中，代答或住機構者平均 81.6 歲，屬容易被忽略的族群。</p>
          <p>尊重不填量表的權利，改以日常寒暄確認是否需要共餐、聽視力輔具或社工協助。</p>
        </div>`;
    } else if (paths.length === 0) {
      pHost.innerHTML = `
        <div class="path-card path-ok">
          <div class="path-head"><span class="path-dir">維持現況</span></div>
          <p>三題皆為「幾乎沒有」，鼓勵維持現有社交與據點參與，依排程複評。</p>
        </div>`;
    } else {
      pHost.innerHTML = paths.map(({ item, level }) => `
        <div class="path-card ${level === 3 ? "path-high" : ""}">
          <div class="path-head">
            <span class="path-item">${item.shortZh}</span>
            <span class="path-arrow">→</span>
            <span class="path-dir">${item.direction}</span>
            <span class="path-lv">${level === 3 ? "常常" : "有時"}</span>
          </div>
          <div class="measure-row">
            ${item.measures.map((m) => `
              <label class="measure ${measures.includes(m) ? "on" : ""}">
                <input type="checkbox" data-measure="${m}" ${measures.includes(m) ? "checked" : ""} />${m}
              </label>`).join("")}
          </div>
          <p class="path-tip">${item.dialogueTip}</p>
        </div>`).join("");
      pHost.querySelectorAll("[data-measure]").forEach((cb) => {
        cb.addEventListener("change", () => {
          const m = cb.dataset.measure;
          const list = ensureMeasures(current);
          if (cb.checked && !list.includes(m)) list.push(m);
          if (!cb.checked) current.measures = list.filter((x) => x !== m);
          renderResultPanel();
        });
      });
    }

    const missing = ev.branch === "prorated" ? `缺答：${ev.missingItems.map((m) => m.shortZh).join("、")}，請溫和確認是否漏填或較難啟齒。` : "";
    $("rule-alert").textContent = missing;
    $("rule-alert").style.display = missing ? "" : "none";

    // 家屬鎖
    const lockEl = $("family-lock");
    if (current.consent.notifyFamily) {
      lockEl.className = "lock-banner lock-open";
      lockEl.textContent = "已獲本人同意，可依長者希望的方式通知家屬。";
    } else {
      lockEl.className = "lock-banner lock-closed";
      lockEl.textContent = "未獲本人同意，系統不會通知家屬。";
    }

    // 複評
    const rd = recheckDate({ ...current, authoredAt: current.authoredAt || new Date().toISOString() });
    $("recheck-box").innerHTML = `
      <div><span class="rk-l">預計複評</span><strong>${fmtDate(rd)}</strong></div>
      <div><span class="rk-l">結果留存</span><strong>FHIR R4 Bundle</strong></div>
      <div><span class="rk-l">轉介</span><strong>${current.consent.referCommunity ? (measures.length ? measures.join("、") : "待選定措施") : (current.consent.declineReferral ? "暫不轉介" : "—")}</strong></div>`;

    renderFlow(ev, triggers, measures);
  }

  function renderFlow(ev, triggers, measures) {
    const answered = Engine.ITEMS.filter((it) => !current.declined && current.answers[it.key] !== null).length;
    const s1 = current.declined ? "婉拒作答" : `長者填答 ${answered}/3 題`;
    const s2 = triggers.length ? triggers.map((t) => t.label).join("・") : (ev.branch === "absent" ? "—" : "未觸發");
    const s3 = ev.branch === "absent" ? "改以寒暄確認需求" : (measures.length ? `已選 ${measures.length} 項措施` : "待討論措施");
    const rd = recheckDate({ ...current, authoredAt: current.authoredAt || new Date().toISOString() });
    const s4 = current.consent.referCommunity ? `轉介・${fmtDate(rd)} 複評` : `${fmtDate(rd)} 複評`;

    const done = [answered > 0 || current.declined, true, measures.length > 0 || ev.branch === "absent" || triggers.length === 0, current.consent.referCommunity || current.consent.declineReferral];
    [s1, s2, s3, s4].forEach((s, i) => {
      $(`flow-${i + 1}`).textContent = s;
      const li = document.querySelector(`.flow-step[data-step="${i + 1}"]`);
      li.classList.toggle("done", Boolean(done[i]));
      li.classList.toggle("alert", i === 1 && triggers.length > 0);
    });
  }

  function renderAllWorkbench() {
    renderQuestionInputs();
    renderResultPanel();
    if ($("tab-fhir").classList.contains("active")) renderFhirTab();
  }

  function bindWorkbenchInputs() {
    const bind = (id, setter) => {
      $(id).addEventListener("input", (e) => {
        setter(e.target.value);
        renderResultPanel();
      });
    };
    bind("inp-caseId", (v) => (current.caseId = v.trim()));
    bind("inp-name", (v) => (current.displayName = v.trim()));
    bind("inp-age", (v) => (current.age = Number(v) || 65));
    bind("inp-gender", (v) => (current.gender = v));
    bind("inp-nurse", (v) => (current.nurseName = v.trim()));
    bind("inp-living", (v) => (current.livingNote = v.trim()));
    bind("inp-followup", (v) => (current.followupMonths = Number(v) || 3));

    $("inp-declined").addEventListener("change", (e) => {
      current.declined = e.target.checked;
      if (current.declined) {
        current.answers = { q19a: null, q19b: null, q19c: null };
        current.measures = [];
      }
      renderAllWorkbench();
    });

    const bindChk = (id, key) => {
      $(id).addEventListener("change", (e) => {
        current.consent[key] = e.target.checked;
        if (key === "declineReferral" && e.target.checked) {
          current.consent.referCommunity = false;
          $("chk-refer").checked = false;
        }
        if (key === "referCommunity" && e.target.checked) {
          current.consent.declineReferral = false;
          $("chk-norefer").checked = false;
        }
        renderResultPanel();
      });
    };
    bindChk("chk-discuss", "discuss");
    bindChk("chk-refer", "referCommunity");
    bindChk("chk-family", "notifyFamily");
    bindChk("chk-norefer", "declineReferral");

    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        current = deepClone(PRESETS[btn.dataset.preset]);
        syncFormFromState();
        renderAllWorkbench();
        showToast(`已載入：${current.displayName}`);
      });
    });

    $("btn-save-case").addEventListener("click", () => {
      if (!current.caseId) {
        showToast("請輸入去識別代碼");
        return;
      }
      if ((Number(current.age) || 0) < 65) showToast("提醒：本系統對象為 65 歲以上社區長者");
      const entry = deepClone(current);
      entry.authoredAt = new Date().toISOString();
      if (entry.consent.referCommunity && !entry.referredAt) entry.referredAt = entry.authoredAt;
      const idx = caseQueue.findIndex((c) => c.caseId === entry.caseId);
      if (idx >= 0) {
        const old = caseQueue[idx];
        const oldEv = Engine.evaluateAssessment(old);
        // 同一個案再次儲存 = 複評：前一次評估移入 history
        const hist = historyOf(old).slice();
        if (old.authoredAt) hist.push({ at: old.authoredAt, score: oldEv.branch === "complete" ? oldEv.scoreRounde : null });
        entry.history = hist.slice(-12);
        delete entry.prevScore;
        delete entry.prevAt;
        if (old.referredAt) entry.referredAt = old.referredAt;
        if (old.referralStatus) entry.referralStatus = old.referralStatus;
        caseQueue[idx] = entry;
      } else {
        caseQueue.unshift(entry);
      }
      if (entry.referredAt && !entry.referralStatus) entry.referralStatus = "pending";
      current = deepClone(entry);
      saveQueue(entry);
      showToast(`已儲存 ${entry.caseId}（清單共 ${caseQueue.length} 筆）`);
      renderResultPanel();
    });

    $("btn-goto-fhir").addEventListener("click", () => {
      document.querySelector('[data-tab="tab-fhir"]').click();
    });
  }

  /* ---------------- 長者自填模式 ---------------- */
  let elderIdx = 0;
  function openElder() {
    elderIdx = 0;
    current.declined = false;
    $("inp-declined").checked = false;
    $("elder-overlay").hidden = false;
    $("elder-done").hidden = true;
    document.querySelectorAll(".elder-opt, .elder-skip, .elder-lead, #elder-q").forEach((el) => (el.style.display = ""));
    document.querySelector(".elder-opts").style.display = "";
    showElderQ();
  }
  function showElderQ() {
    const it = Engine.ITEMS[elderIdx];
    $("elder-progress").textContent = `第 ${elderIdx + 1} 題／共 3 題`;
    $("elder-q").textContent = it.elderZh;
    const val = current.answers[it.key];
    document.querySelectorAll(".elder-opt").forEach((b) => b.classList.toggle("on", Number(b.dataset.ev) === val));
  }
  function elderAnswer(v) {
    const it = Engine.ITEMS[elderIdx];
    current.answers[it.key] = v;
    elderIdx += 1;
    if (elderIdx < Engine.ITEMS.length) {
      showElderQ();
    } else {
      $("elder-progress").textContent = "完成";
      document.querySelector(".elder-opts").style.display = "none";
      document.querySelector(".elder-skip").style.display = "none";
      document.querySelector(".elder-lead").style.display = "none";
      $("elder-q").style.display = "none";
      $("elder-done").hidden = false;
    }
  }
  function closeElder() {
    $("elder-overlay").hidden = true;
    pruneMeasures();
    renderAllWorkbench();
  }
  function bindElder() {
    $("btn-elder-mode").addEventListener("click", openElder);
    $("elder-close").addEventListener("click", closeElder);
    $("elder-finish").addEventListener("click", () => {
      closeElder();
      showToast("長者已完成三題，請與長者討論結果");
    });
    document.querySelectorAll(".elder-opt, .elder-skip").forEach((b) => {
      b.addEventListener("click", () => elderAnswer(b.dataset.ev === "null" ? null : Number(b.dataset.ev)));
    });
  }

  /* ---------------- 據點追蹤 ---------------- */
  function renderDashboard() {
    const rows = caseQueue.map((c) => {
      const ev = Engine.evaluateAssessment(c);
      return { rec: c, ev, trig: Engine.evaluateTriggers(ev) };
    });
    const total = rows.length;
    const complete = rows.filter((x) => x.ev.branch === "complete");
    const scorable = rows.filter((x) => x.ev.branch !== "absent");
    const high = scorable.filter((x) => x.ev.isHigh);

    $("kpi-complete").textContent = total ? `${((complete.length / total) * 100).toFixed(1)}%` : "—";
    $("kpi-complete-sub").textContent = `完整 3/3 題 ${complete.length} / ${total} 人`;

    $("kpi-high").textContent = scorable.length ? `${((high.length / scorable.length) * 100).toFixed(1)}%` : "—";
    $("kpi-high-sub").textContent = `${high.length} / ${scorable.length} 位可計分者`;

    const referred = rows.map((x) => daysToReferral(x.rec)).filter((d) => d != null);
    if (referred.length) {
      const avg = referred.reduce((s, d) => s + d, 0) / referred.length;
      $("kpi-days").innerHTML = `${avg.toFixed(1)}<small> 天</small>`;
      $("kpi-days-sub").textContent = `${referred.length} 位已轉介個案平均`;
    } else {
      $("kpi-days").textContent = "—";
      $("kpi-days-sub").textContent = "尚無轉介個案";
    }

    const withPrev = complete.filter((x) => prevOf(x.rec));
    if (withPrev.length) {
      const d = withPrev.reduce((s, x) => s + (x.ev.scoreRounde - prevOf(x.rec).score), 0) / withPrev.length;
      $("kpi-delta").innerHTML = `${d > 0 ? "+" : ""}${d.toFixed(1)}<small> 分</small>`;
      $("kpi-delta").className = `kpi-v ${d <= 0 ? "kv-green" : "kv-red"}`;
      $("kpi-delta-sub").textContent = `${withPrev.length} 位有前次分數的複評個案`;
    } else {
      $("kpi-delta").textContent = "—";
      $("kpi-delta-sub").textContent = "尚無複評資料";
    }

    // 觸發條件分布
    const T = [
      { key: "care", label: "啟動照護", cond: "總分 ≥6" },
      { key: "followup", label: "進一步關懷", cond: "任一題「常常」" },
      { key: "manual", label: "人工追蹤", cond: "有效作答 <2 題" }
    ];
    $("dash-triggers").innerHTML = T.map((t) => {
      const n = rows.filter((x) => x.trig.some((y) => y.key === t.key)).length;
      const pct = total ? (n / total) * 100 : 0;
      return `<div class="bar-row">
        <div class="bar-lbl"><span>${t.label}<em>${t.cond}</em></span><span>${n} / ${total} 人</span></div>
        <div class="bar-track"><div class="bar-fill f-${t.key}" style="width:${pct.toFixed(1)}%"></div></div>
      </div>`;
    }).join("");

    // 單題「常常」
    $("dash-item-bars").innerHTML = Engine.ITEMS.map((it) => {
      const answered = rows.filter((x) => !x.rec.declined && x.rec.answers && x.rec.answers[it.key] != null);
      const often = answered.filter((x) => x.rec.answers[it.key] === 3).length;
      const pct = answered.length ? (often / answered.length) * 100 : 0;
      return `<div class="bar-row">
        <div class="bar-lbl"><span>${it.shortZh}<em>→ ${it.direction}</em></span><span>${often} / ${answered.length} 人</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
      </div>`;
    }).join("");

    // 表格
    const filtered = rows.filter((x) => dashFilter === "all" || x.trig.some((t) => t.key === dashFilter));
    const tbody = $("dash-tbody");
    tbody.innerHTML = filtered.map(({ rec, ev, trig }) => {
      const score = ev.branch === "absent"
        ? `<span class="s-absent">無法計分</span>`
        : ev.branch === "prorated"
          ? `<strong>${ev.scoreUnrounded.toFixed(1)}</strong> 分（估）`
          : `<strong class="${ev.isHigh ? "s-high" : ""}">${ev.scoreRounde}</strong> / 9`;
      const pv = prevOf(rec);
      const delta = (ev.branch === "complete" && pv)
        ? `<div class="delta ${ev.scoreRounde - pv.score <= 0 ? "down" : "up"}">前次 ${pv.score} → ${ev.scoreRounde}</div>` : "";
      const tags = trig.length ? trig.map((t) => `<span class="ttag t-${t.key}">${t.label}</span>`).join("") : `<span class="muted">—</span>`;
      const ms = (rec.measures && rec.measures.length) ? rec.measures.join("、") : `<span class="muted">—</span>`;
      const consent = rec.referredAt
        ? `轉介・<span class="rs rs-${rec.referralStatus || "pending"}">${refLabel(rec.referralStatus)}</span>`
        : (rec.consent && rec.consent.declineReferral ? "暫不轉介" : "一般關懷");
      const rd = recheckDate(rec);
      return `<tr>
        <td><button type="button" class="case-link" data-tl="${rec.caseId}"><code>${rec.caseId}</code><span>${rec.displayName}</span></button></td>
        <td>${rec.age} 歲・${rec.gender === "female" ? "女" : rec.gender === "male" ? "男" : "未填"}</td>
        <td>${score}${delta}</td>
        <td>${tags}</td>
        <td>${ms}</td>
        <td>${consent}</td>
        <td>${fmtDate(rd)}</td>
        <td class="nowrap">
          <button class="btn btn-sm btn-primary" data-tl="${rec.caseId}">追蹤</button>
          <button class="btn btn-sm" data-open="${rec.caseId}">開啟</button>
          <button class="btn btn-sm" data-fhir="${rec.caseId}">FHIR</button>
        </td>
      </tr>`;
    }).join("");

    const open = (id, tab) => {
      const hit = caseQueue.find((c) => c.caseId === id);
      if (!hit) return;
      current = deepClone(hit);
      ensureMeasures(current);
      syncFormFromState();
      renderAllWorkbench();
      document.querySelector(`[data-tab="${tab}"]`).click();
    };
    tbody.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => open(b.dataset.open, "tab-workbench")));
    tbody.querySelectorAll("[data-fhir]").forEach((b) => b.addEventListener("click", () => open(b.dataset.fhir, "tab-fhir")));
    tbody.querySelectorAll("[data-tl]").forEach((b) => b.addEventListener("click", () => openTimeline(b.dataset.tl)));
  }

  /* ---------------- 個案追蹤時間軸 ---------------- */
  let tlCaseId = null;

  function trendSvg(points) {
    // points: [{at, score}]，score 3–9；null 畫成空心點
    const W = 440, H = 180, L = 30, R = 34, T = 22, B = 30;
    const n = points.length;
    const x = (i) => (n === 1 ? (L + W - R) / 2 : L + 16 + (i * (W - L - R - 32)) / (n - 1));
    const y = (v) => T + ((9 - v) * (H - T - B)) / 6;
    const grid = [3, 6, 9].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${v === 6 ? "tl-cut" : "tl-grid"}"/><text x="${L - 8}" y="${y(v) + 4}" class="tl-ax" text-anchor="end">${v}</text>`).join("");
    const valid = points.map((p, i) => ({ ...p, i })).filter((p) => p.score != null);
    const line = valid.length > 1 ? `<polyline class="tl-line" points="${valid.map((p) => `${x(p.i)},${y(p.score)}`).join(" ")}"/>` : "";
    const dots = points.map((p, i) => p.score == null
      ? `<circle cx="${x(i)}" cy="${y(3)}" r="6" class="tl-dot tl-na"/><text x="${x(i)}" y="${y(3) - 12}" class="tl-val" text-anchor="middle">—</text>`
      : `<circle cx="${x(i)}" cy="${y(p.score)}" r="${i === n - 1 ? 9 : 7}" class="tl-dot ${p.score >= 6 ? "tl-hi" : "tl-lo"}"/><text x="${x(i)}" y="${y(p.score) - 15}" class="tl-val" text-anchor="middle">${p.score}</text>`).join("");
    const labels = points.map((p, i) => `<text x="${x(i)}" y="${H - 6}" class="tl-ax" text-anchor="middle">${fmtDate(p.at).slice(2)}</text>`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" class="tl-chart" role="img" aria-label="孤獨分數變化">${grid}<text x="${W - R + 4}" y="${y(6) + 4}" class="tl-cutlbl">≥6</text>${line}${dots}${labels}</svg>`;
  }

  function openTimeline(id) {
    const rec = caseQueue.find((c) => c.caseId === id);
    if (!rec) return;
    tlCaseId = id;
    const ev = Engine.evaluateAssessment(rec);
    const trig = Engine.evaluateTriggers(ev);
    const nowScore = ev.branch === "complete" ? ev.scoreRounde : null;
    const points = [...historyOf(rec), { at: rec.authoredAt, score: nowScore }];

    const events = points.map((p, i) => {
      const prev = i > 0 ? points[i - 1].score : null;
      const d = p.score != null && prev != null ? p.score - prev : null;
      const isNow = i === points.length - 1;
      return {
        at: p.at,
        kind: i === 0 ? "first" : "recheck",
        title: i === 0 ? "初評" : `第 ${i} 次複評`,
        body: p.score == null
          ? (isNow && ev.branch === "prorated" ? `2/3 題，估分 ${ev.scoreUnrounded.toFixed(1)}` : "有效作答不足，不計分")
          : `${p.score} 分${d != null ? `（${d > 0 ? "+" : ""}${d}）` : ""}${p.score >= 6 ? "・達 ≥6 分" : ""}`,
        tone: p.score != null && p.score >= 6 ? "hi" : ""
      };
    });
    if (rec.referredAt) {
      events.push({
        at: rec.referredAt, kind: "refer", title: "轉介社區資源",
        body: `${rec.measures && rec.measures.length ? rec.measures.join("、") : "未選措施"}・${refLabel(rec.referralStatus)}`,
        tone: "refer"
      });
    }
    events.sort((a, b) => new Date(a.at) - new Date(b.at));
    const due = recheckDate(rec);
    events.push({ at: due.toISOString(), kind: "due", title: "預定複評", body: `約 ${rec.followupMonths || 3} 個月後`, tone: "due" });

    const pv = prevOf(rec);
    const change = nowScore != null && pv ? nowScore - pv.score : null;
    const gender = rec.gender === "female" ? "女" : rec.gender === "male" ? "男" : "未填";

    $("tl-body").innerHTML = `
      <div class="tl-head">
        <div>
          <code>${rec.caseId}</code>
          <h2>${rec.displayName}</h2>
          <div class="tl-meta">${rec.age} 歲・${gender}${rec.livingNote ? "・" + rec.livingNote : ""}</div>
          <div class="tl-tags">${trig.map((t) => `<span class="ttag t-${t.key}">${t.label}</span>`).join("")}</div>
        </div>
        <div class="tl-change ${change == null ? "" : change <= 0 ? "down" : "up"}">
          <div class="tl-change-v">${change == null ? "—" : `${change > 0 ? "+" : ""}${change}`}</div>
          <div class="tl-change-l">${change == null ? "尚無可比較分數" : "與前次相比（分）"}</div>
        </div>
      </div>
      <div class="tl-sec">分數變化 <span class="hint">${points.length} 次評估</span></div>
      ${trendSvg(points)}
      ${rec.referredAt ? `
      <div class="tl-sec">轉介後狀態 <span class="hint">據點人員更新</span></div>
      <div class="tl-status">${REF_STATUS.map((s) => `<button type="button" class="chip-btn ${(rec.referralStatus || "pending") === s.key ? "on" : ""}" data-rs="${s.key}">${s.label}</button>`).join("")}</div>` : ""}
      <div class="tl-sec">追蹤歷程</div>
      <ol class="tl-list">
        ${events.map((e) => `<li class="tl-ev tl-${e.kind} ${e.tone ? "tone-" + e.tone : ""}">
          <div class="tl-date">${fmtDate(e.at)}</div>
          <div class="tl-ttl">${e.title}</div>
          <div class="tl-txt">${e.body}</div>
        </li>`).join("")}
      </ol>
      <button type="button" class="btn btn-primary tl-go" id="tl-recheck">開啟此個案進行複評 →</button>`;

    $("tl-body").querySelectorAll("[data-rs]").forEach((b) => b.addEventListener("click", () => {
      rec.referralStatus = b.dataset.rs;
      saveQueue(rec);
      renderDashboard();
      openTimeline(id);
      showToast(`${rec.caseId} 轉介狀態：${refLabel(rec.referralStatus)}`);
    }));
    $("tl-recheck").addEventListener("click", () => {
      closeTimeline();
      current = deepClone(rec);
      ensureMeasures(current);
      syncFormFromState();
      renderAllWorkbench();
      document.querySelector('[data-tab="tab-workbench"]').click();
      showToast("修改答案後按「儲存」，就會記成一次複評");
    });

    const dr = $("tl-drawer");
    dr.hidden = false;
    requestAnimationFrame(() => dr.classList.add("open"));
  }

  function closeTimeline() {
    const dr = $("tl-drawer");
    dr.classList.remove("open");
    setTimeout(() => { if (!tlCaseId) dr.hidden = true; }, 220);
    tlCaseId = null;
  }

  function bindTimeline() {
    $("tl-close").addEventListener("click", closeTimeline);
    $("tl-drawer").addEventListener("click", (e) => { if (e.target.id === "tl-drawer") closeTimeline(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && tlCaseId) closeTimeline(); });
  }


  /* ---------------- FHIR ---------------- */
  function renderFhirTab() {
    const includeTw = $("chk-twcore").checked;
    const bundle = Engine.buildFhirBundle(current, { includeTwCoreMeta: includeTw });
    $("fhir-json-out").textContent = JSON.stringify(bundle, null, 2);
    $("fhir-meta-summary").textContent =
      `${current.caseId}（${current.displayName}）・${bundle.entry.length} 項 Resource：${bundle.entry.map((e) => e.resource.resourceType).join("、")}`;
  }

  function bindDashboardAndFhirActions() {
    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        dashFilter = btn.dataset.filter;
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("on"));
        btn.classList.add("on");
        renderDashboard();
      });
    });

    $("btn-reset-demo").addEventListener("click", () => {
      caseQueue = deepClone(DEFAULT_QUEUE);
      saveQueue();
      renderDashboard();
      showToast("已重設為預設 6 筆虛構個案");
    });

    $("chk-twcore").addEventListener("change", renderFhirTab);

    $("btn-copy-json").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("fhir-json-out").textContent);
        showToast("已複製 FHIR JSON");
      } catch (_) {
        showToast("瀏覽器限制剪貼簿，請改用下載");
      }
    });

    $("btn-download-json")?.addEventListener("click", () => {
      const blob = new Blob([$("fhir-json-out").textContent], { type: "application/fhir+json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `fhir_r4_${(current.caseId || "demo").toLowerCase()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast("已下載 FHIR JSON");
    });

    $("btn-live-validate")?.addEventListener("click", async () => {
      const box = $("val-output");
      box.style.display = "block";
      box.className = "val-result";
      box.textContent = "連線 HAPI FHIR R4 公開驗證伺服器中…";
      const baseBundle = Engine.buildFhirBundle(current, { includeTwCoreMeta: false });
      try {
        const resp = await fetch("https://hapi.fhir.org/baseR4/Bundle/$validate", {
          method: "POST",
          headers: { "Content-Type": "application/fhir+json", "Accept": "application/fhir+json" },
          body: JSON.stringify(baseBundle)
        });
        const data = await resp.json();
        const issues = data.issue || [];
        const count = (s) => issues.filter((i) => i.severity === s).length;
        const passed = resp.ok && count("fatal") === 0 && count("error") === 0;
        box.className = `val-result ${passed ? "val-ok" : "val-err"}`;
        box.innerHTML = `<strong>${passed ? "驗證通過" : "驗證發現錯誤"}（HTTP ${resp.status}）</strong><br>
          Fatal ${count("fatal")}・Error ${count("error")}・Warning ${count("warning")}・Information ${count("information")}`;
      } catch (err) {
        box.className = "val-result val-err";
        box.innerHTML = `<strong>無法連線驗證伺服器（離線或網路受限）</strong><br>${err.message}`;
      }
    });
  }


  /* ---------------- 上台展示模式 ---------------- */
  const siteUrl = () => (/^https?:$/.test(location.protocol) ? location.origin + "/" : "");

  function goTab(tab) {
    document.querySelector(`[data-tab="${tab}"]`).click();
  }
  function loadPreset(key) {
    document.querySelector(`[data-preset="${key}"]`).click();
  }
  function resetOverlays() {
    if (!$("elder-overlay").hidden) closeElder();
    if (tlCaseId) closeTimeline();
  }

  const DEMO_STEPS = [
    {
      title: "三題分流照護系統",
      text: "社區長者用三題孤獨量表初篩，系統依每一題的答案分流照護、以 FHIR 格式留存，約 3 個月後複評。以下用虛構個案走一遍。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: ".topbar", qr: true
    },
    {
      title: "01 使用流程",
      text: "上方四步驟對應我們的照護方案：使用者填答 → 判斷觸發條件 → 選定措施 → 後續處理，畫面會隨作答即時更新。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: "#flow"
    },
    {
      title: "個案 A：三題完整 7 分",
      text: "王美玉 78 歲（虛構），三題都有回答，總分 7 分，達到 ≥6 的篩檢提示。分數只是初篩，不作診斷。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: "#score-hero"
    },
    {
      title: "02 觸發條件",
      text: "三條規則：總分 ≥6 啟動照護；任一題答「常常」進一步關懷；有效作答少於 2 題轉人工追蹤。A 同時亮起前兩條。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: "#trigger-host"
    },
    {
      title: "03 依單題類型分流",
      text: "缺乏陪伴 → 穩定陪伴；覺得被排除 → 促進融入；與他人隔絕 → 重建連結。工作人員和長者討論後勾選措施。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: "#pathway-host"
    },
    {
      title: "04 尊重本人意願",
      text: "轉介或通知家屬前，先確認長者本人同意；沒有同意就不會產生轉介單。系統同時排好約 3 個月後的複評日期。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: ".workbench-grid > .panel:nth-child(3)"
    },
    {
      title: "長者自填模式",
      text: "大字、一題一頁、只有三個選項，長者可以自己點，填完交給據點人員一起看結果。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); if ($("elder-overlay").hidden) openElder(); },
      target: null, side: "left"
    },
    {
      title: "個案 B：只答兩題",
      text: "陳建國 74 歲（虛構）有一題沒回答。答滿 2 題時依比例估分（4.5 分），標示為估分，不當成完整分數。",
      run: () => { goTab("tab-workbench"); loadPreset("caseB"); },
      target: "#score-hero"
    },
    {
      title: "個案 C：婉拒作答",
      text: "林阿嬤 83 歲（虛構）婉拒作答。缺答不等於不孤獨，所以不補 0 分，而是轉人工追蹤。",
      run: () => { goTab("tab-workbench"); loadPreset("caseC"); },
      target: "#trigger-host"
    },
    {
      title: "據點追蹤：評估指標",
      text: "依我們的評估方式計算：量表完成率、篩檢到轉介時間、介入後的分數變化。數字來自虛構個案。",
      run: () => { goTab("tab-dashboard"); },
      target: ".kpi-grid"
    },
    {
      title: "個案追蹤時間軸",
      text: "點開個案可以看每次評估的分數走勢、轉介後有沒有參加，以及下一次複評日期。",
      run: () => { goTab("tab-dashboard"); openTimeline("DEMO-ELDER-006"); },
      target: null, side: "left"
    },
    {
      title: "FHIR 標準格式",
      text: "結果轉成 HL7 FHIR R4 格式，並送到公開的 HAPI 驗證伺服器檢查，確認可以和醫院系統交換。",
      run: () => {
        goTab("tab-workbench"); loadPreset("caseA"); goTab("tab-fhir");
        const b = $("btn-live-validate");
        if (b && siteUrl() && $("val-output").style.display === "none") b.click();
      },
      target: "#tab-fhir .panel"
    },
    {
      title: "謝謝聆聽",
      text: "掃描 QR code 就能在手機上試用。全程使用虛構個案，請勿輸入真實個資。",
      run: () => { goTab("tab-workbench"); loadPreset("caseA"); },
      target: null, qr: true, side: "center"
    }
  ];

  let demoIdx = -1;

  function renderQr() {
    const box = $("demo-qr");
    const url = siteUrl();
    if (!url) { box.hidden = true; return; }
    box.hidden = false;
    if (typeof window.qrcode === "function") {
      const q = window.qrcode(0, "M");
      q.addData(url);
      q.make();
      box.innerHTML = `${q.createSvgTag({ cellSize: 4, margin: 2, scalable: true })}<div class="demo-url">${url}</div>`;
    } else {
      box.innerHTML = `<div class="demo-url">${url}</div>`;
    }
  }

  function showDemo(i) {
    demoIdx = Math.max(0, Math.min(DEMO_STEPS.length - 1, i));
    const st = DEMO_STEPS[demoIdx];
    document.querySelectorAll(".demo-focus").forEach((el) => el.classList.remove("demo-focus"));
    resetOverlays();
    st.run();
    const card = $("demo-card");
    card.dataset.side = st.side || "right";
    $("demo-step").textContent = `${demoIdx + 1} / ${DEMO_STEPS.length}`;
    $("demo-title").textContent = st.title;
    $("demo-text").textContent = st.text;
    $("demo-dots").innerHTML = DEMO_STEPS.map((_, k) => `<span class="${k === demoIdx ? "on" : ""}"></span>`).join("");
    $("demo-prev").disabled = demoIdx === 0;
    $("demo-next").textContent = demoIdx === DEMO_STEPS.length - 1 ? "結束展示" : "下一步 →";
    if (st.qr) renderQr(); else $("demo-qr").hidden = true;
    if (st.target) {
      const el = document.querySelector(st.target);
      if (el) {
        el.classList.add("demo-focus");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    document.body.classList.toggle("demo-dim", Boolean(st.target));
  }

  function startDemo() {
    $("demo-card").hidden = false;
    document.body.classList.add("demo-on");
    showDemo(0);
  }

  function endDemo() {
    document.querySelectorAll(".demo-focus").forEach((el) => el.classList.remove("demo-focus"));
    document.body.classList.remove("demo-on", "demo-dim");
    $("demo-card").hidden = true;
    resetOverlays();
    demoIdx = -1;
  }

  function bindDemo() {
    $("btn-demo").addEventListener("click", startDemo);
    $("demo-exit").addEventListener("click", endDemo);
    $("demo-prev").addEventListener("click", () => showDemo(demoIdx - 1));
    $("demo-next").addEventListener("click", () => (demoIdx === DEMO_STEPS.length - 1 ? endDemo() : showDemo(demoIdx + 1)));
    document.addEventListener("keydown", (e) => {
      if (demoIdx < 0) return;
      if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); $("demo-next").click(); }
      else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); if (demoIdx > 0) showDemo(demoIdx - 1); }
      else if (e.key === "Escape") { e.preventDefault(); endDemo(); }
    }, true);
    if (new URLSearchParams(location.search).has("demo")) startDemo();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTabs();
    syncFormFromState();
    bindWorkbenchInputs();
    bindElder();
    bindTimeline();
    bindDashboardAndFhirActions();
    renderAllWorkbench();
    renderDashboard();
    renderFhirTab();
    bindDemo();
    initStorage().then(() => {
      renderDashboard();
      const pill = document.querySelector(".demo-pill");
      if (pill) pill.textContent = useApi ? "全程虛構個案・雲端資料庫" : "全程虛構個案・可離線展示";
    });
  });
})();
