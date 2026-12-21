/**
 * fhir_engine.js
 * Core scoring rules (Hughes Three-Item Loneliness Scale / HRS 2022 aligned)
 * and HL7 FHIR R4 + MOHW TW Core IG Bundle generator.
 * Pure client-side JavaScript; handles 100% fictitious demonstration records only.
 */

(function (global) {
  "use strict";

  const LOINC_SYSTEM = "http://loinc.org";
  const UCUM_SYSTEM = "http://unitsofmeasure.org";
  const OBS_CAT_SYSTEM = "http://terminology.hl7.org/CodeSystem/observation-category";
  const INTERP_SYSTEM = "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation";
  const ABSENT_SYSTEM = "http://terminology.hl7.org/CodeSystem/data-absent-reason";
  const SNOMED_SYSTEM = "http://snomed.info/sct";

  const TW_CORE_PROFILES = {
    patient: "https://twcore.mohw.gov.tw/ig/twcore/StructureDefinition/Patient-twcore",
    practitioner: "https://twcore.mohw.gov.tw/ig/twcore/StructureDefinition/Practitioner-twcore",
    observation: "https://twcore.mohw.gov.tw/ig/twcore/StructureDefinition/Observation-simple-twcore"
  };

  const ITEMS = [
    {
      key: "q19a",
      loinc: "66855-8",
      displayEn: "How often do you feel that you lack companionship [UCLA Loneliness v3]",
      labelZh: "Q19a. 您多常覺得缺乏陪伴？",
      shortZh: "缺乏陪伴",
      elderZh: "您多常覺得缺乏陪伴？",
      direction: "穩定陪伴",
      measures: ["關懷訪視", "電話問安", "據點共學"],
      dialogueTip: "溫和詢問日常互動對象與空檔時段（例如「平常白天或晚上有人一起聊天喝茶嗎？」），避免將同住等同於有陪伴。",
      resources: "一對一志工定期電訪／關懷訪視、據點日照共學、經長者同意後與家屬協調固定陪伴時段"
    },
    {
      key: "q19b",
      loinc: "66864-0",
      displayEn: "How often do you feel left out [UCLA Loneliness v3]",
      labelZh: "Q19b. 您多常覺得被排除在外？",
      shortZh: "覺得被排除在外",
      elderZh: "您多常覺得被排除在外？",
      direction: "促進融入",
      measures: ["共餐", "興趣小組", "銀髮俱樂部"],
      dialogueTip: "探索長者近期是否因退休、親友遷徙或體力下降而退出原本團體，以低壓力小團體取代大型陌生聚會。",
      resources: "2–4 人熟人共餐小組、C 級巷弄長照站興趣班（園藝／手作／歌唱）、銀髮俱樂部"
    },
    {
      key: "q19c",
      loinc: "66867-3",
      displayEn: "How often do you feel isolated from others [UCLA Loneliness v3]",
      labelZh: "Q19c. 您多常覺得與他人隔絕？",
      shortZh: "與他人隔絕",
      elderZh: "您多常覺得與他人隔絕？",
      direction: "重建連結",
      measures: ["交通協助", "教學視訊", "聽視力輔具評估"],
      dialogueTip: "優先排查實際環境與感官阻礙（聽視力退化、輔具不足、上下樓與交通接送困難），再連結社工支持。",
      resources: "聽視力與行動輔具評估、長照 2.0 交通接送服務、社區社工到宅訪視與鄰里守望連結"
    }
  ];

  const ANSWER_CODING = {
    1: { code: "LA14751-4", display: "Hardly ever", zh: "幾乎沒有", ordinal: 1 },
    2: { code: "LA14733-2", display: "Some of the time", zh: "有時", ordinal: 2 },
    3: { code: "LA10044-8", display: "Often", zh: "常常", ordinal: 3 }
  };

  /**
   * Banker's rounding (round half to even), matching SAS ROUNDE() and Python round().
   */
  function roundHalfToEven(num) {
    const floor = Math.floor(num);
    const diff = num - floor;
    if (Math.abs(diff - 0.5) < 1e-12) {
      return floor % 2 === 0 ? floor : floor + 1;
    }
    return Math.round(num);
  }

  /**
   * Evaluate Hughes 3-item loneliness assessment with strict completeness branching.
   * Values in record.answers[q19a/b/c]: null | 1 | 2 | 3 (already reverse-oriented: 1=hardly ever, 3=often).
   */
  function evaluateAssessment(record) {
    const vals = ITEMS.map((it) => {
      const v = record.answers ? record.answers[it.key] : null;
      return v === 1 || v === 2 || v === 3 ? v : null;
    });

    const declined = Boolean(record.declined);
    const validVals = declined ? [] : vals.filter((v) => v !== null);
    const nValid = validVals.length;
    const missingItems = ITEMS.filter((_, idx) => declined || vals[idx] === null);
    const highItems = declined ? [] : ITEMS.filter((_, idx) => vals[idx] === 3);
    const midItems = declined ? [] : ITEMS.filter((_, idx) => vals[idx] === 2);

    if (declined || nValid < 2) {
      const absentCode = declined ? "asked-declined" : "not-performed";
      const absentDisplay = declined ? "Asked But Declined" : "Not Performed";
      return {
        branch: "absent",
        nValid,
        scoreRounde: null,
        scoreUnrounded: null,
        hrsMean: null,
        isHigh: null,
        interpretationCode: null,
        loincCode: "106421-1",
        absentCode,
        absentDisplay,
        missingItems,
        highItems,
        midItems,
        badgeLabel: declined ? "長者婉拒作答（保留未知）" : "作答不足 2 題（無法計分）",
        summaryText: "系統依 HL7 dataAbsentReason 忠實保留未知狀態，不補 0、不誤判為低風險；仍可依長者意願提供一般社區關懷管道。"
      };
    }

    const hrsMean = validVals.reduce((a, b) => a + b, 0) / nValid;
    const scoreUnrounded = hrsMean * 3;
    const scoreRounde = roundHalfToEven(scoreUnrounded);
    const isHigh = scoreRounde >= 6;

    if (nValid === 3) {
      return {
        branch: "complete",
        nValid,
        scoreRounde,
        scoreUnrounded,
        hrsMean,
        isHigh,
        interpretationCode: isHigh ? "H" : "N",
        loincCode: "106421-1",
        absentCode: null,
        absentDisplay: null,
        missingItems,
        highItems,
        midItems,
        badgeLabel: isHigh ? "3/3 完整｜達較高孤獨篩檢提示 (≧6分)" : "3/3 完整｜未達高孤獨切點 (3–5分)",
        summaryText: isHigh
          ? "總分達研究篩檢提示切點（≧6 分，等同 HRS 官方平均 ≧2.0）；僅供社區關懷對話參考，非精神醫學診斷，請先與長者討論並確認本人意願。"
          : "總分未達高孤獨切點（3–5 分）；若任一單題回答「常常」，仍建議關注該特定社交缺口並維持日常據點互動。"
      };
    }

    // nValid === 2 (Prorated score)
    return {
      branch: "prorated",
      nValid,
      scoreRounde,
      scoreUnrounded,
      hrsMean,
      isHigh,
      interpretationCode: isHigh ? "H" : "N",
      loincCode: "local-prorated-3item-loneliness",
      absentCode: null,
      absentDisplay: null,
      missingItems,
      highItems,
      midItems,
      badgeLabel: isHigh ? "2/3 比例估分｜達較高孤獨提示" : "2/3 比例估分｜未達高孤獨切點",
      summaryText: `僅作答 2 題（缺答：${missingItems.map((m) => m.shortZh).join("、")}），依公式 mean×3 產出比例估分（未取整 ${scoreUnrounded.toFixed(1)}，ROUNDE = ${scoreRounde}）。系統自動與標準三題總分 LOINC 106421-1 分流，請於訪談中核對缺答原因。`
    };
  }

  /**
   * 觸發條件（簡報 p41）：
   *  - 總分 ≥6：啟動照護
   *  - 任一題「常常」：進一步關懷
   *  - 有效作答 <2 題：人工追蹤
   */
  function evaluateTriggers(ev) {
    const t = [];
    if (ev.branch === "absent") {
      t.push({ key: "manual", label: "人工追蹤", reason: `有效作答 ${ev.nValid} 題（<2 題）` });
      return t;
    }
    if (ev.isHigh) {
      t.push({ key: "care", label: "啟動照護", reason: `總分 ${ev.scoreRounde} 分（≥6）${ev.branch === "prorated" ? "・2 題估分" : ""}` });
    }
    if (ev.highItems.length > 0) {
      t.push({ key: "followup", label: "進一步關懷", reason: `「常常」：${ev.highItems.map((m) => m.shortZh).join("、")}` });
    }
    return t;
  }

  /** 依單題類型分流（簡報 p40）：回答「常常」或「有時」的題目各自對應照護方向。 */
  function carePathways(ev) {
    if (ev.branch === "absent") return [];
    return [
      ...ev.highItems.map((it) => ({ item: it, level: 3 })),
      ...ev.midItems.map((it) => ({ item: it, level: 2 }))
    ];
  }

  /**
   * Build a valid HL7 FHIR R4 Bundle (collection) for one assessment record.
   * When includeTwCoreMeta is true, attaches official MOHW TW Core IG profile tags in meta.profile
   * (note: for strict base HAPI R4 validation without TW Core IG package loaded, set includeTwCoreMeta=false).
   */
  function buildFhirBundle(record, options) {
    const opts = options || {};
    const includeTwCoreMeta = Boolean(opts.includeTwCoreMeta);
    const evalRes = evaluateAssessment(record);

    const nowIso = record.authoredAt || new Date().toISOString();
    const birthYear = Math.max(1910, new Date().getFullYear() - (Number(record.age) || 75));
    const safeId = (record.caseId || "DEMO-ELDER-001").replace(/[^A-Za-z0-9\-]/g, "-").toLowerCase();

    const uuidPrac = "urn:uuid:11111111-1111-4111-8111-000000000001";
    const uuidQuest = "urn:uuid:11111111-1111-4111-8111-000000000002";
    const uuidPat = `urn:uuid:11111111-1111-4111-8111-000000000101`;
    const uuidQR = `urn:uuid:11111111-1111-4111-8111-000000000201`;
    const uuidObs = `urn:uuid:11111111-1111-4111-8111-000000000301`;
    const uuidSR = `urn:uuid:11111111-1111-4111-8111-000000000401`;

    const practitioner = {
      resourceType: "Practitioner",
      id: "community-nurse-demo",
      ...(includeTwCoreMeta ? { meta: { profile: [TW_CORE_PROFILES.practitioner] } } : {}),
      text: {
        status: "generated",
        div: `<div xmlns="http://www.w3.org/1999/xhtml">社區施測人員：${escapeXml(record.nurseName || "陳護理師")}（教學虛構資料）</div>`
      },
      name: [{ text: record.nurseName || "陳護理師（虛構範例）" }]
    };

    const questionnaire = {
      resourceType: "Questionnaire",
      id: "three-item-loneliness-scale-q",
      url: "http://example.org/fhir/Questionnaire/three-item-loneliness-scale",
      version: "1.0.0",
      name: "ThreeItemLonelinessScale",
      title: "Hughes Three-Item Loneliness Scale (HRS Q19a-c)",
      status: "active",
      subjectType: ["Patient"],
      date: "2026-12-15",
      publisher: "Social Frailty Student Research Team (Educational Prototype)",
      text: {
        status: "generated",
        div: '<div xmlns="http://www.w3.org/1999/xhtml">Hughes 三題孤獨感量表（LOINC 106418-7）</div>'
      },
      code: [{
        system: LOINC_SYSTEM,
        code: "106418-7",
        display: "Three-Item Loneliness scale [Three-Item Loneliness Scale]"
      }],
      item: ITEMS.map((it) => ({
        linkId: it.key,
        code: [{ system: LOINC_SYSTEM, code: it.loinc, display: it.displayEn }],
        text: it.labelZh,
        type: "choice",
        required: false,
        answerOption: [1, 2, 3].map((ord) => ({
          valueCoding: {
            system: LOINC_SYSTEM,
            code: ANSWER_CODING[ord].code,
            display: ANSWER_CODING[ord].display
          },
          extension: [{
            url: "http://hl7.org/fhir/StructureDefinition/ordinalValue",
            valueDecimal: ord
          }]
        }))
      }))
    };

    const genderMap = { female: "female", male: "male", unknown: "unknown" };
    const patient = {
      resourceType: "Patient",
      id: `pat-${safeId}`,
      ...(includeTwCoreMeta ? { meta: { profile: [TW_CORE_PROFILES.patient] } } : {}),
      text: {
        status: "generated",
        div: `<div xmlns="http://www.w3.org/1999/xhtml">虛構社區長者個案：${escapeXml(record.displayName || "匿名長者")}（${record.age || 75} 歲，去識別碼 ${escapeXml(record.caseId || "DEMO-ELDER-001")}）</div>`
      },
      identifier: [{
        system: "http://example.org/community-care/anonymous-id",
        value: record.caseId || "DEMO-ELDER-001"
      }],
      name: [{ text: record.displayName || "虛構個案" }],
      gender: genderMap[record.gender] || "unknown",
      birthDate: `${birthYear}-01-01`
    };

    const entries = [
      { fullUrl: uuidPrac, resource: practitioner },
      { fullUrl: uuidQuest, resource: questionnaire },
      { fullUrl: uuidPat, resource: patient }
    ];

    // QuestionnaireResponse (omitted only if declined completely with 0 items; still optional if partial)
    let hasQR = false;
    if (!record.declined && evalRes.nValid > 0) {
      hasQR = true;
      const qrItems = [];
      ITEMS.forEach((it) => {
        const val = record.answers ? record.answers[it.key] : null;
        if (val === 1 || val === 2 || val === 3) {
          qrItems.push({
            linkId: it.key,
            text: it.labelZh,
            answer: [{
              valueCoding: {
                system: LOINC_SYSTEM,
                code: ANSWER_CODING[val].code,
                display: ANSWER_CODING[val].display
              }
            }]
          });
        }
      });

      const qr = {
        resourceType: "QuestionnaireResponse",
        id: `qr-${safeId}`,
        text: {
          status: "generated",
          div: `<div xmlns="http://www.w3.org/1999/xhtml">三題孤獨量表作答紀錄（有效題數 ${evalRes.nValid}/3）</div>`
        },
        questionnaire: "http://example.org/fhir/Questionnaire/three-item-loneliness-scale",
        status: evalRes.nValid === 3 ? "completed" : "in-progress",
        subject: { reference: uuidPat },
        authored: nowIso,
        author: { reference: uuidPrac },
        item: qrItems
      };
      entries.push({ fullUrl: uuidQR, resource: qr });
    }

    // Observation (3-branch strict standard logic)
    const obs = {
      resourceType: "Observation",
      id: `obs-${safeId}`,
      ...(includeTwCoreMeta ? { meta: { profile: [TW_CORE_PROFILES.observation] } } : {}),
      text: {
        status: "generated",
        div: `<div xmlns="http://www.w3.org/1999/xhtml">孤獨感評估結果：${escapeXml(evalRes.badgeLabel)}</div>`
      },
      status: "final",
      category: [{
        coding: [{ system: OBS_CAT_SYSTEM, code: "survey", display: "Survey" }]
      }],
      subject: { reference: uuidPat },
      effectiveDateTime: nowIso,
      performer: [{ reference: uuidPrac }]
    };

    if (evalRes.branch === "complete") {
      obs.code = {
        coding: [{
          system: LOINC_SYSTEM,
          code: "106421-1",
          display: "Total score [Three-Item Loneliness Scale]"
        }],
        text: "Hughes 三題孤獨量表完整總分（3-9 分）"
      };
      obs.valueQuantity = {
        value: evalRes.scoreRounde,
        unit: "{score}",
        system: UCUM_SYSTEM,
        code: "{score}"
      };
      obs.interpretation = [{
        coding: [{
          system: INTERP_SYSTEM,
          code: evalRes.interpretationCode,
          display: evalRes.isHigh ? "High" : "Normal"
        }],
        text: evalRes.isHigh ? "達研究高孤獨篩檢切點（≧6 分，非精神診斷）" : "未達研究高孤獨切點（3–5 分）"
      }];
      obs.referenceRange = [{
        low: { value: 3, unit: "{score}", system: UCUM_SYSTEM, code: "{score}" },
        high: { value: 5, unit: "{score}", system: UCUM_SYSTEM, code: "{score}" },
        text: "未達研究高孤獨切點區間（3–5 分）；6–9 分為較高孤獨篩檢提示"
      }];
      if (hasQR) obs.derivedFrom = [{ reference: uuidQR }];
    } else if (evalRes.branch === "prorated") {
      obs.code = {
        coding: [{
          system: "http://example.org/fhir/CodeSystem/community-loneliness-derived",
          code: "prorated-2of3-score",
          display: "Prorated 2-of-3 Three-Item Loneliness Score"
        }],
        text: "兩題比例估分（2-of-3 prorated；不與 LOINC 106421-1 完整總分混用）"
      };
      obs.method = {
        text: "2-of-3 prorated score: mean(valid_items) * 3; ROUNDE banker's rounding"
      };
      obs.valueQuantity = {
        value: Number(evalRes.scoreUnrounded.toFixed(1)),
        unit: "{score}",
        system: UCUM_SYSTEM,
        code: "{score}"
      };
      obs.interpretation = [{
        coding: [{
          system: INTERP_SYSTEM,
          code: evalRes.interpretationCode,
          display: evalRes.isHigh ? "High" : "Normal"
        }]
      }];
      obs.note = [{
        text: `有效題數為 2/3（缺答：${evalRes.missingItems.map((m) => m.shortZh).join("、")}），未取整=${evalRes.scoreUnrounded.toFixed(1)}，ROUNDE=${evalRes.scoreRounde}；請護理師核對缺答原因。`
      }];
      if (hasQR) obs.derivedFrom = [{ reference: uuidQR }];
    } else {
      obs.code = {
        coding: [{
          system: LOINC_SYSTEM,
          code: "106421-1",
          display: "Total score [Three-Item Loneliness Scale]"
        }],
        text: "Hughes 三題孤獨量表總分（資料不足／婉拒）"
      };
      obs.dataAbsentReason = {
        coding: [{
          system: ABSENT_SYSTEM,
          code: evalRes.absentCode,
          display: evalRes.absentDisplay
        }]
      };
      obs.note = [{
        text: "保留未知狀態（不補 0 或最低分），避免將婉拒或無法自填之衰弱長者誤判為低風險。"
      }];
    }

    entries.push({ fullUrl: uuidObs, resource: obs });

    // Optional ServiceRequest (Social Prescribing draft) ONLY when elder explicitly consents!
    if (record.consent && record.consent.referCommunity) {
      const sr = {
        resourceType: "ServiceRequest",
        id: `sr-${safeId}`,
        text: {
          status: "generated",
          div: `<div xmlns="http://www.w3.org/1999/xhtml">經長者本人同意之社區關懷媒合草案（社會處方）</div>`
        },
        status: "draft",
        intent: "proposal",
        code: {
          coding: [{
            system: SNOMED_SYSTEM,
            code: "410265008",
            display: "Social support service (procedure)"
          }],
          text: "社區照顧關懷據點／C 級巷弄長照站社會處方媒合"
        },
        subject: { reference: uuidPat },
        authoredOn: nowIso,
        requester: { reference: uuidPrac },
        reasonReference: [{ reference: uuidObs }],
        note: [{
          text: `已確認長者本人明確同意媒合社區資源；家屬通知授權：${record.consent.notifyFamily ? "已獲本人同意" : "未授權（禁止自動聯繫家屬）"}；約 ${record.followupMonths || 3} 個月後複評。`
        }]
      };
      const chosen = Array.isArray(record.measures) ? record.measures : [];
      if (chosen.length > 0) {
        sr.orderDetail = chosen.map((m) => ({ text: m }));
      }
      entries.push({ fullUrl: uuidSR, resource: sr });
    }

    return {
      resourceType: "Bundle",
      id: `hrs-loneliness-${safeId}`,
      type: "collection",
      timestamp: nowIso,
      entry: entries
    };
  }

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  global.LonelinessFhirEngine = {
    ITEMS,
    ANSWER_CODING,
    TW_CORE_PROFILES,
    roundHalfToEven,
    evaluateAssessment,
    evaluateTriggers,
    carePathways,
    buildFhirBundle
  };
})(typeof window !== "undefined" ? window : globalThis);
