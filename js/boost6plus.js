import { MicStudio, drawIdleWave, speakEnglish, stopSpeech } from './audio.js';
import { formatPassageHtml } from './reading.js';
import { escapeHtml, formatTime, rawToVstepScore, saveState, showToast } from './state.js';

const HARD_READING_FILTERS = [
  { key: 'Inference', label: 'Inference (Suy luận)' },
  { key: 'Restatement', label: 'Restatement (Diễn đạt lại)' },
  { key: 'Text completion', label: 'Text completion (Chèn câu [A]-[D])' },
  { key: 'Word-in-context', label: 'Word-in-context (Từ vựng & Quy chiếu)' },
  { key: 'Main idea', label: 'Main idea (Ý chính)' },
  { key: 'ALL_HARD', label: 'Tất cả dạng 6+' }
];

const BENCHMARKS = {
  '6.0': { lRaw: 21, lScore: '6.0', rRaw: 24, rScore: '6.0', w: '6.0', s: '6.0', note: 'Tổng trung bình 4 kỹ năng từ 5.75 trở lên sẽ được làm tròn lên 6.0 (B2).' },
  '6.5': { lRaw: 23, lScore: '6.5', rRaw: 26, rScore: '6.5', w: '6.5', s: '6.5', note: 'Tổng trung bình từ 6.25 trở lên sẽ làm tròn lên 6.5 — an toàn vượt mốc 6+.' },
  '7.0': { lRaw: 25, lScore: '7.0', rRaw: 28, rScore: '7.0', w: '7.0', s: '7.0', note: 'Tổng trung bình từ 6.75 trở lên đạt 7.0 (B2 vững).' }
};

function matchesReadingType(qType, filterKey) {
  if (!qType) return false;
  if (filterKey === 'ALL_HARD') return qType !== 'Detail';
  if (filterKey === 'Word-in-context') return qType.startsWith('Word-in-context');
  return qType === filterKey;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function renderBoost6View(root, ctx) {
  const { data, extraData, boostData, state, params } = ctx;
  const vocabList = boostData?.vocabCards || [];
  const dictationClips = boostData?.dictationClips || [];
  const clinics = boostData?.writingUpgrades?.sentenceClinics || [];
  const b2Templates = boostData?.writingUpgrades?.b2Templates || { task1: [], task2: [] };
  const speakingModels = boostData?.speakingModels || {};
  const hardStarterPack = boostData?.hardStarterPack || [];

  let activeTab = params?.tab || 'planner'; // planner | hard-reading | dictation | vocab | ws-boost

  // Tab 1: Planner + Mistakes Retest state
  let retestIndex = 0;
  let retestAnswers = {}; // { itemKey: 'A' }
  let retestChecked = {}; // { itemKey: true }
  let retestSolvedCount = 0;
  let retestResolvedMap = {}; // { itemKey: itemSnapshot }
  let retestOrder = (state.stats.wrongQuestions || []).map(w => w.key || `${w.skill}-${w.testId}-${w.q}`);

  // Tab 2: Hard Reading Drill state
  let hrType = params?.filterType || 'Inference';
  let hrTestFilter = 0; // 0 = all, 1..5 = collection
  let hrIndex = 0;
  let hrAnswers = {}; // { refKey: 'A' }
  let hrChecked = {}; // { refKey: true }

  // Tab 3: Dictation state
  let dicIdx = 0;
  let dicInputs = {}; // { clipId: [str, ...] }
  let dicChecked = {}; // { clipId: boolean }
  let dicShowFull = {}; // { clipId: boolean }
  let dicRate = 1.0;

  // Tab 4: Vocab & Paraphrase state
  let vocabMode = 'flashcards'; // flashcards | quiz
  let vocabFilter = 'ALL'; // ALL | Từ vựng đề thi thật | Từ vựng học thuật 6+ | UNMASTERED
  let cardIdx = 0;
  let cardFlipped = false;
  let quizItems = [];
  let quizIdx = 0;
  let quizPicked = null;
  let quizScore = 0;
  let quizFinished = false;

  // Tab 5: Writing & Speaking 6+ Lab state
  let wsSubMode = params?.wTask ? 'writing' : 'writing'; // writing | speaking
  let wClinicFilter = params?.wTask || 'all'; // all | task1 | task2
  let clinicAttempts = {}; // { clinicId: string }
  let clinicRevealed = {}; // { clinicId: boolean }
  let spTestId = 1;
  let spPart = 1;
  let spRecordings = [];
  let spLiveTranscript = '';
  let spRecStart = 0;
  const mic = new MicStudio();

  function cleanup() {
    stopSpeech();
    mic.stop();
  }

  function resolveCollectionQuestion(skill, testId, qNum, passageNum = null) {
    const col = data.collections.find(c => c.id === Number(testId));
    if (col) {
      if (skill === 'Listening') {
        for (const p of col.listening.parts || []) {
          const found = (p.questions || []).find(q => q.q === qNum);
          if (found) return { col, partOrPassage: p, q: found, isListening: true };
        }
      } else {
        for (const p of col.reading.passages || []) {
          if (passageNum && p.p !== passageNum) continue;
          const found = (p.questions || []).find(q => q.q === qNum);
          if (found) return { col, partOrPassage: p, q: found, isListening: false };
        }
      }
    }
    if (skill === 'Reading' && extraData?.extraReading) {
      const ex = extraData.extraReading.find(e => e.id === testId || e.title === testId);
      const found = ex?.questions?.find(q => q.q === qNum);
      if (found) return { col: { id: testId }, partOrPassage: ex, q: found, isListening: false };
    }
    return null;
  }

  function buildWrongItem(w) {
    const resolved = resolveCollectionQuestion(w.skill, w.testId, w.q);
    return {
      key: w.key || `${w.skill}-${w.testId}-${w.q}`,
      fromWrongList: true,
      wrongRecord: w,
      skill: w.skill,
      testId: w.testId,
      passage: resolved?.isListening ? null : resolved?.partOrPassage,
      part: resolved?.isListening ? resolved?.partOrPassage : null,
      q: resolved?.q || {
        q: w.q,
        stem: w.stem,
        options: null,
        answer: (w.correctAns || '').slice(0, 1),
        explainVi: 'Câu này được ghi từ kết quả làm bài trước đây.',
        evidence: w.correctAns || ''
      }
    };
  }

  function getRetestItems() {
    const wrongs = state.stats.wrongQuestions || [];
    if (wrongs.length > 0 || Object.keys(retestResolvedMap).length > 0) {
      const activeByKey = new Map();
      wrongs.forEach(w => {
        const k = w.key || `${w.skill}-${w.testId}-${w.q}`;
        activeByKey.set(k, w);
        if (!retestOrder.includes(k)) retestOrder.push(k);
      });
      const list = [];
      for (const k of retestOrder) {
        if (retestResolvedMap[k]) list.push(retestResolvedMap[k]);
        else if (activeByKey.has(k)) list.push(buildWrongItem(activeByKey.get(k)));
      }
      if (list.length > 0) return list;
    }
    return hardStarterPack.map(ref => {
      const resolved = resolveCollectionQuestion('Reading', ref.testId, ref.q, ref.passage);
      if (!resolved) return null;
      return {
        key: `starter-c${ref.testId}-p${ref.passage}-q${ref.q}`,
        fromWrongList: false,
        skill: 'Reading',
        testId: ref.testId,
        passage: resolved.partOrPassage,
        part: null,
        q: resolved.q
      };
    }).filter(Boolean);
  }

  function buildHardReadingList() {
    const items = [];
    for (const col of data.collections) {
      if (hrTestFilter && col.id !== hrTestFilter) continue;
      for (const p of col.reading.passages) {
        for (const q of p.questions) {
          if (matchesReadingType(q.type, hrType)) {
            items.push({
              key: `hr-c${col.id}-p${p.p}-q${q.q}`,
              testId: col.id,
              passage: p,
              q
            });
          }
        }
      }
    }
    return items;
  }

  function getFilteredVocab() {
    const masteredSet = new Set(state.stats.masteredVocab || []);
    return vocabList.filter(v => {
      if (vocabFilter === 'ALL') return true;
      if (vocabFilter === 'UNMASTERED') return !masteredSet.has(v.id);
      return v.category === vocabFilter;
    });
  }

  function startNewVocabQuiz() {
    const allSynonyms = Array.from(new Set(vocabList.map(v => v.synonym).filter(Boolean)));
    const pool = shuffleArray(vocabList).slice(0, 10);
    quizItems = pool.map(card => {
      let wrongs = (card.distractors || []).filter(d => d && d !== card.synonym).slice(0, 3);
      if (wrongs.length < 3) {
        const extraWrongs = shuffleArray(allSynonyms.filter(s => s !== card.synonym && !wrongs.includes(s)));
        wrongs = wrongs.concat(extraWrongs).slice(0, 3);
      }
      return {
        card,
        options: shuffleArray([card.synonym, ...wrongs])
      };
    });
    quizIdx = 0;
    quizPicked = null;
    quizScore = 0;
    quizFinished = false;
  }

  function renderPlannerTab() {
    const targetKey = Number(state.profile.targetScore || 6.5).toFixed(1);
    const bm = BENCHMARKS[targetKey] || BENCHMARKS['6.5'];
    const masteredCount = (state.stats.masteredVocab || []).length;
    const dicDone = Object.keys(state.stats.dictationScores || {}).length;
    const rTypeEntries = Object.entries(state.stats.readingTypeStats || {});
    const wrongs = state.stats.wrongQuestions || [];
    const retestItems = getRetestItems();
    if (retestIndex >= retestItems.length) retestIndex = 0;
    const curItem = retestItems[retestIndex];

    const lastL = state.stats.listeningAttempts[0]?.vstepScore;
    const lastR = state.stats.readingAttempts[0]?.vstepScore;

    return `
      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <div>
              <h2 style="font-size:17px;margin:0;">Mục tiêu điểm VSTEP của bạn</h2>
              <p class="small muted" style="margin:3px 0 0;">Chọn band điểm mục tiêu để xem ngưỡng từng kỹ năng.</p>
            </div>
            <div class="pill-group">
              ${['6.0', '6.5', '7.0'].map(val => `
                <button class="btn btn-sm ${targetKey === val ? 'btn-amber' : ''}" data-target-score="${val}" type="button">${val} (B2)</button>
              `).join('')}
            </div>
          </div>

          <div class="grid-4" style="gap:8px;margin:10px 0;">
            <div class="card-blue" style="padding:10px;border-left:3px solid var(--blue-700);">
              <div class="small muted">Nghe (L)</div>
              <strong style="color:var(--blue-800);">${bm.lRaw}/35 câu</strong>
              <div class="small muted">≈ ${bm.lScore}/10 ${lastL !== undefined ? `• Hiện: ${lastL}` : ''}</div>
            </div>
            <div class="card-subtle" style="padding:10px;border-left:3px solid var(--green-700);">
              <div class="small muted">Đọc (R)</div>
              <strong style="color:var(--green-800);">${bm.rRaw}/40 câu</strong>
              <div class="small muted">≈ ${bm.rScore}/10 ${lastR !== undefined ? `• Hiện: ${lastR}` : ''}</div>
            </div>
            <div class="card-indigo" style="padding:10px;border-left:3px solid var(--indigo-700);">
              <div class="small muted">Viết (W)</div>
              <strong style="color:var(--indigo-800);">${bm.w}/10</strong>
              <div class="small muted">Paraphrase + câu phức</div>
            </div>
            <div class="card-amber" style="padding:10px;border-left:3px solid var(--amber-600);">
              <div class="small muted">Nói (S)</div>
              <strong style="color:var(--amber-800);">${bm.s}/10</strong>
              <div class="small muted">Trôi chảy + Follow-up</div>
            </div>
          </div>
          <p class="small muted" style="margin:0;">${escapeHtml(bm.note)}</p>

          <div class="card-subtle" style="margin-top:12px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <span class="small">Từ vựng 6+ đã thuộc: <strong>${masteredCount}/${vocabList.length}</strong></span>
            <span class="small">Chép chính tả Nghe: <strong>${dicDone}/${dictationClips.length}</strong></span>
            <span class="small">Câu sai chờ xử lý: <strong>${wrongs.length}</strong></span>
          </div>
        </div>

        <div class="card">
          <h2 style="font-size:17px;margin:0 0 6px;">Độ chính xác Reading theo Dạng câu hỏi</h2>
          <p class="small muted" style="margin:0 0 12px;">Hệ thống tự ghi nhận khi bạn nộp bài Đọc hiểu. Tập trung dạng dưới 70% để bật lên 6+.</p>
          ${rTypeEntries.length === 0 ? `
            <div class="card-subtle">
              <p class="small muted" style="margin:0 0 10px;">Bạn chưa nộp bài Đọc hiểu nào trong đợt ôn mới này. Hãy thử luyện ngay các câu phân loại 6+ (Inference, Restatement, Text completion)!</p>
              <button class="btn btn-sm btn-primary" data-jump-type="Inference" type="button">Luyện ngay câu Inference 6+</button>
            </div>
          ` : `
            <div style="display:grid;gap:10px;">
              ${rTypeEntries.map(([tName, stat]) => {
                const total = stat?.total || 0;
                const correct = stat?.ok ?? stat?.correct ?? 0;
                const pct = total ? Math.round((correct / total) * 100) : 0;
                const filterTarget = tName.startsWith('Word-in-context') ? 'Word-in-context' : (tName === 'Detail' ? 'ALL_HARD' : tName);
                return `
                  <div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <span class="small"><strong>${escapeHtml(tName)}</strong> (${correct}/${total} — ${pct}%)</span>
                      ${tName !== 'Detail' ? `<button class="btn btn-xs btn-soft-blue" data-jump-type="${escapeHtml(filterTarget)}" type="button">Luyện dạng này</button>` : ''}
                    </div>
                    <div class="meter-track" style="margin-top:4px;">
                      <div class="meter-fill" style="width:${pct}%;background:${pct >= 70 ? 'var(--green-600)' : 'var(--amber-600)'};"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>

      <div class="card">
        <div class="section-header" style="margin-bottom:10px;">
          <div>
            <span class="badge ${wrongs.length ? 'badge-amber' : 'badge-indigo'}" style="margin-bottom:6px;">
              ${wrongs.length ? `Chế độ Sửa lỗi chủ động • Còn ${wrongs.length} câu làm sai` : `Gói câu bẫy đề thật (37 câu phân loại 6+)`}
            </span>
            <h2 style="font-size:17px;">${wrongs.length ? 'Làm lại câu bạn từng làm sai' : 'Luyện trước 37 câu bẫy thường gặp để lên 6+'}</h2>
            <p class="small muted" style="margin:2px 0 0;">
              ${wrongs.length ? 'Trả lời đúng sẽ tự động gỡ câu khỏi danh sách hay sai của bạn.' : 'Hiện bạn chưa có câu làm sai nào — hệ thống tự động nạp sẵn các câu Inference / Restatement / Text completion tiêu biểu.'}
              ${retestSolvedCount ? ` (Đã xử lý đúng trong phiên: ${retestSolvedCount} câu)` : ''}
            </p>
          </div>
          <div class="pill-group">
            <button id="rt-prev" class="btn btn-sm" type="button" ${retestIndex <= 0 ? 'disabled' : ''}>← Trước</button>
            <span class="badge badge-muted">Câu ${retestItems.length ? retestIndex + 1 : 0} / ${retestItems.length}</span>
            <button id="rt-next" class="btn btn-sm" type="button" ${retestIndex >= retestItems.length - 1 ? 'disabled' : ''}>Tiếp →</button>
          </div>
        </div>

        ${!curItem ? '<p class="small muted">Không có câu hỏi để hiển thị.</p>' : (() => {
          const picked = retestAnswers[curItem.key] || '';
          const checked = !!retestChecked[curItem.key];
          const correctLetter = curItem.q.answer;
          const isOk = checked && picked === correctLetter;
          return `
            <div class="card-subtle">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                <span class="badge badge-blue">${escapeHtml(curItem.skill)} • Đề ${curItem.testId} • Câu ${curItem.q.q} ${curItem.q.type ? `• ${escapeHtml(curItem.q.type)}` : ''}</span>
                ${curItem.fromWrongList && curItem.wrongRecord?.userAns ? `<span class="small" style="color:var(--danger);">Lần trước chọn nhầm: ${escapeHtml(curItem.wrongRecord.userAns)}</span>` : ''}
              </div>
              ${curItem.part?.audio ? `
                <div style="margin-bottom:10px;">
                  <div class="small muted" style="margin-bottom:4px;">${escapeHtml(curItem.part.title || 'Audio câu hỏi')}</div>
                  <audio controls src="./${escapeHtml(curItem.part.audio)}" style="width:100%;height:36px;"></audio>
                </div>
              ` : ''}
              ${curItem.passage ? `
                <details style="margin-bottom:10px;background:#fff;border:1px solid var(--border);border-radius:8px;padding:8px 12px;">
                  <summary class="small" style="cursor:pointer;color:var(--green-800);font-weight:600;">Xem bài đọc gốc: ${escapeHtml(curItem.passage.title || '')}</summary>
                  <div style="margin-top:8px;max-height:240px;overflow-y:auto;">
                    ${formatPassageHtml(curItem.passage.paragraphs || [], curItem.passage.highlightedSentence, null)}
                  </div>
                </details>
              ` : ''}
              ${curItem.q.insertSentence ? `
                <div class="insert-box" style="margin-bottom:10px;font-style:normal;">
                  <div class="small muted">Câu cần chèn vào vị trí [A], [B], [C] hoặc [D]:</div>
                  <div style="font-weight:600;margin-top:4px;color:var(--indigo-800);">"${escapeHtml(curItem.q.insertSentence)}"</div>
                </div>
              ` : ''}
              <p style="font-weight:600;margin:0 0 10px;">${escapeHtml(curItem.q.stem)}</p>
              ${curItem.q.options ? `
                <div class="q-options">
                  ${Object.entries(curItem.q.options).map(([ltr, text]) => {
                    let cls = 'option-row';
                    if (picked === ltr) cls += ' picked';
                    if (checked) {
                      if (ltr === correctLetter) cls += ' right-opt';
                      else if (picked === ltr) cls += ' wrong-opt';
                    }
                    return `
                      <label class="${cls}" style="cursor:pointer;">
                        <input type="radio" name="rt-opt" value="${ltr}" ${picked === ltr ? 'checked' : ''} />
                        <span><strong>${ltr}.</strong> ${escapeHtml(text)}</span>
                      </label>
                    `;
                  }).join('')}
                </div>
                <div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap;">
                  <button id="rt-check" class="btn btn-sm btn-primary" type="button" ${!picked ? 'disabled' : ''}>Kiểm tra đáp án</button>
                  ${checked ? `<span class="badge ${isOk ? '' : 'badge-warn'}">${isOk ? (curItem.resolvedNow ? `Chính xác (${correctLetter}) — Đã gỡ khỏi danh sách sai` : `Chính xác (${correctLetter})`) : `Chưa đúng — Đáp án đúng là ${correctLetter}`}</span>` : ''}
                </div>
              ` : `<p class="small"><strong>Đáp án đúng:</strong> ${escapeHtml(curItem.q.evidence)}</p>`}
              ${checked ? `
                <div class="explain-box" style="margin-top:10px;">
                  <div><strong>Giải thích:</strong> ${escapeHtml(curItem.q.explainVi || 'Xem trích dẫn bằng chứng bên dưới.')}</div>
                  ${curItem.q.evidence ? `<div class="explain-quote">"${escapeHtml(curItem.q.evidence)}"</div>` : ''}
                </div>
              ` : ''}
            </div>
          `;
        })()}
      </div>
    `;
  }

  function renderHardReadingTab() {
    const list = buildHardReadingList();
    if (hrIndex >= list.length) hrIndex = 0;
    const item = list[hrIndex];

    const picked = item ? (hrAnswers[item.key] || '') : '';
    const checked = item ? !!hrChecked[item.key] : false;
    const isOk = item && checked && picked === item.q.answer;
    const selectedSq = item?.q.type === 'Text completion' ? picked : null;

    return `
      <div class="card" style="margin-bottom:14px;padding:14px 16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div>
            <strong style="color:var(--green-800);font-size:15.5px;">Kho câu hỏi Reading phân loại 6+ (100% trích dẫn từ đề gốc)</strong>
            <div class="small muted">Lọc theo dạng câu hỏi quyết định điểm B2 (Inference, Restatement, Text completion, Word-in-context, Main idea).</div>
          </div>
          <label class="small">Lọc theo đề:
            <select id="hr-test-sel" style="padding:5px 8px;border:1px solid var(--border-strong);border-radius:6px;background:#fff;margin-left:4px;">
              <option value="0" ${hrTestFilter === 0 ? 'selected' : ''}>Tất cả 5 bộ đề</option>
              ${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${hrTestFilter === n ? 'selected' : ''}>Bộ đề ${n}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="pill-group" style="margin-top:10px;">
          ${HARD_READING_FILTERS.map(f => `
            <button class="btn btn-xs ${hrType === f.key ? 'btn-primary' : ''}" data-hr-type="${escapeHtml(f.key)}" type="button">${escapeHtml(f.label)}</button>
          `).join('')}
        </div>
      </div>

      ${!item ? '<div class="card"><p class="muted">Không có câu hỏi nào khớp bộ lọc hiện tại.</p></div>' : `
        <div class="split-pane">
          <div class="pane-scroll">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
              <span class="badge badge-blue">Đề ${item.testId} • Passage ${item.passage.p}</span>
              <span class="small muted">${escapeHtml(item.passage.title || '')}</span>
            </div>
            <h3 style="margin:0 0 10px;font-size:17px;">${escapeHtml(item.passage.title || `Passage ${item.passage.p}`)}</h3>
            <div style="font-size:15.5px;line-height:1.7;">
              ${formatPassageHtml(item.passage.paragraphs || [], item.passage.highlightedSentence, selectedSq)}
            </div>
          </div>

          <div class="pane-scroll">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
              <span class="badge badge-indigo">Câu ${hrIndex + 1} / ${list.length} • Gốc #${item.q.q}</span>
              <div class="pill-group">
                <button id="hr-prev" class="btn btn-xs" type="button" ${hrIndex <= 0 ? 'disabled' : ''}>← Trước</button>
                <button id="hr-next" class="btn btn-xs" type="button" ${hrIndex >= list.length - 1 ? 'disabled' : ''}>Tiếp →</button>
              </div>
            </div>

            <div class="card-subtle" style="margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span class="badge badge-indigo">${escapeHtml(item.q.type || '')}</span>
                ${checked ? `<span class="badge ${isOk ? '' : 'badge-warn'}">${isOk ? 'Đúng' : `Sai • Đáp án: ${item.q.answer}`}</span>` : ''}
              </div>
              ${item.q.insertSentence ? `
                <div class="insert-box" style="margin-bottom:10px;font-style:normal;">
                  <div class="small muted">Câu cần chèn (bấm [A]-[D] bên bài đọc hoặc chọn bên dưới):</div>
                  <div style="font-weight:600;margin-top:4px;color:var(--indigo-800);">"${escapeHtml(item.q.insertSentence)}"</div>
                </div>
              ` : ''}
              <p style="font-weight:600;margin:0 0 10px;">${escapeHtml(item.q.stem)}</p>
              <div class="q-options">
                ${Object.entries(item.q.options || {}).map(([ltr, text]) => {
                  let cls = 'option-row';
                  if (picked === ltr) cls += ' picked';
                  if (checked) {
                    if (ltr === item.q.answer) cls += ' right-opt';
                    else if (picked === ltr) cls += ' wrong-opt';
                  }
                  return `
                    <label class="${cls}" style="cursor:pointer;">
                      <input type="radio" name="hr-opt" value="${ltr}" ${picked === ltr ? 'checked' : ''} />
                      <span><strong>${ltr}.</strong> ${escapeHtml(text)}</span>
                    </label>
                  `;
                }).join('')}
              </div>

              <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
                <button id="hr-check" class="btn btn-sm btn-primary" type="button" ${!picked ? 'disabled' : ''}>Kiểm tra đáp án &amp; Xem bằng chứng</button>
                ${hrIndex < list.length - 1 ? `<button id="hr-next-2" class="btn btn-sm btn-soft" type="button">Câu tiếp →</button>` : ''}
              </div>

              ${checked ? `
                <div class="explain-box" style="margin-top:12px;">
                  <div><strong>Giải thích (${item.q.answer}):</strong> ${escapeHtml(item.q.explainVi || '')}</div>
                  ${item.q.bookErratumNote ? `<div class="small" style="color:#92400e;margin-top:4px;"><strong>Lưu ý đính chính sách gốc:</strong> ${escapeHtml(item.q.bookErratumNote)}</div>` : ''}
                  ${item.q.evidence ? `<div class="explain-quote">"${escapeHtml(item.q.evidence)}"</div>` : ''}
                </div>
              ` : ''}
            </div>

            <div>
              <div class="small muted" style="margin-bottom:6px;">Nhảy nhanh câu trong danh sách:</div>
              <div class="q-grid">
                ${list.map((it, idx) => {
                  const ans = hrAnswers[it.key];
                  const chk = hrChecked[it.key];
                  let cls = 'q-dot';
                  if (idx === hrIndex) cls += ' current';
                  else if (chk) cls += (ans === it.q.answer ? ' done' : '');
                  else if (ans) cls += ' done';
                  return `<button class="${cls}" data-hr-jump="${idx}" type="button">${idx + 1}</button>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>
      `}
    `;
  }

  function renderDictationTab() {
    if (!dictationClips.length) return '<div class="card"><p class="muted">Chưa có dữ liệu chép chính tả.</p></div>';
    if (dicIdx >= dictationClips.length) dicIdx = 0;
    const clip = dictationClips[dicIdx];
    const saved = state.stats.dictationScores?.[clip.id];
    const vals = dicInputs[clip.id] || clip.blanks.map(() => '');
    const isChecked = !!dicChecked[clip.id];
    const showFull = !!dicShowFull[clip.id];

    let correctCount = 0;
    if (isChecked) {
      clip.blanks.forEach((ans, i) => {
        if ((vals[i] || '').trim().toLowerCase() === ans.trim().toLowerCase()) correctCount++;
      });
    }

    const parts = clip.template.split(/\{\{(\d+)\}\}/g);
    const passageHtml = parts.map((chunk, i) => {
      if (i % 2 === 0) return escapeHtml(chunk);
      const bIdx = Number(chunk);
      const expected = clip.blanks[bIdx] || '';
      const userVal = vals[bIdx] || '';
      const ok = userVal.trim().toLowerCase() === expected.trim().toLowerCase();
      let borderCol = 'var(--border-strong)';
      let bgCol = '#fff';
      if (isChecked) {
        borderCol = ok ? 'var(--green-700)' : 'var(--danger)';
        bgCol = ok ? 'var(--green-50)' : '#fef2f2';
      }
      return `<span style="display:inline-flex;align-items:baseline;gap:4px;"><input type="text" class="dic-blank" data-dic-blank="${bIdx}" value="${escapeHtml(userVal)}" placeholder="(${bIdx + 1})" style="border-color:${borderCol};background:${bgCol};width:${Math.max(76, expected.length * 10 + 18)}px;" />${isChecked && !ok ? `<span class="small" style="color:var(--green-800);font-weight:700;">[${escapeHtml(expected)}]</span>` : ''}</span>`;
    }).join('');

    return `
      <div class="card" style="margin-bottom:14px;">
        <div class="small muted" style="margin-bottom:8px;">Chọn bài nghe thực tế từ đề VSTEP (Part 2 &amp; Part 3):</div>
        <div class="pill-group">
          ${dictationClips.map((c, idx) => {
            const sc = state.stats.dictationScores?.[c.id];
            return `<button class="btn btn-xs ${idx === dicIdx ? 'btn-blue' : (sc ? 'btn-soft-blue' : '')}" data-dic-idx="${idx}" type="button">Bài ${idx + 1}${sc ? ` (${sc.correct}/${sc.total})` : ''}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="audio-bar">
          <div class="section-header" style="margin-bottom:10px;">
            <div>
              <span class="badge badge-blue" style="margin-bottom:6px;">Nghe chép chính tả từ khóa • ${clip.blanks.length} chỗ trống</span>
              <h2 style="font-size:17px;">${escapeHtml(clip.title)}</h2>
              ${saved ? `<div class="small muted">Điểm cao nhất đã lưu: <strong>${saved.correct}/${saved.total}</strong></div>` : ''}
            </div>
            <div class="pill-group">
              ${[0.85, 1.0, 1.15].map(r => `<button class="btn btn-xs ${dicRate === r ? 'btn-blue' : ''}" data-dic-rate="${r}" type="button">${r}x</button>`).join('')}
              <button id="dic-rewind" class="btn btn-xs btn-soft-blue" type="button">↺ Tua lại 5s</button>
            </div>
          </div>

          <audio id="b6-dic-audio" controls src="./${escapeHtml(clip.audio)}" style="width:100%;display:block;"></audio>
        </div>

        <div class="dic-passage">${passageHtml}</div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px;">
          <button id="dic-check" class="btn btn-sm btn-primary" type="button">Kiểm tra &amp; Lưu điểm</button>
          <button id="dic-hint" class="btn btn-sm" type="button">Gợi ý chữ cái đầu</button>
          <button id="dic-toggle-full" class="btn btn-sm btn-soft" type="button">${showFull ? 'Ẩn Transcript đầy đủ' : 'Hiện Transcript đầy đủ'}</button>
          <button id="dic-reset" class="btn btn-sm" type="button">Xóa làm lại</button>
          ${isChecked ? `<span class="badge ${correctCount === clip.blanks.length ? '' : 'badge-warn'}">Kết quả: ${correctCount}/${clip.blanks.length} từ chính xác</span>` : ''}
        </div>

        ${showFull ? `
          <div class="card-blue" style="margin-top:12px;">
            <strong class="small" style="color:var(--blue-800);">Transcript đầy đủ &amp; từ khóa:</strong>
            <p class="small" style="margin:6px 0 6px;line-height:1.65;">${escapeHtml(clip.fullText)}</p>
            <div class="small muted"><strong>Đáp án lần lượt:</strong> ${clip.blanks.map((b, i) => `(${i + 1}) ${escapeHtml(b)}`).join(' • ')}</div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderVocabTab() {
    const masteredSet = new Set(state.stats.masteredVocab || []);
    const filtered = getFilteredVocab();
    if (cardIdx >= filtered.length) cardIdx = 0;
    const card = filtered[cardIdx];

    return `
      <div class="card" style="margin-bottom:14px;padding:14px 16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div class="pill-group">
            <button class="btn btn-sm ${vocabMode === 'flashcards' ? 'btn-primary' : ''}" data-vmode="flashcards" type="button">Flashcards (${vocabList.length} thẻ)</button>
            <button class="btn btn-sm ${vocabMode === 'quiz' ? 'btn-primary' : ''}" data-vmode="quiz" type="button">Kiểm tra Paraphrase (10 câu)</button>
          </div>
          <span class="badge">Đã thuộc: ${masteredSet.size} / ${vocabList.length}</span>
        </div>
        ${vocabMode === 'flashcards' ? `
          <div class="pill-group" style="margin-top:10px;">
            ${[
              { k: 'ALL', lbl: `Tất cả (${vocabList.length})` },
              { k: 'Từ vựng đề thi thật', lbl: 'Từ vựng trong 5 bộ đề' },
              { k: 'Từ vựng học thuật 6+', lbl: 'Từ vựng học thuật 6+' },
              { k: 'UNMASTERED', lbl: `Chưa thuộc (${Math.max(0, vocabList.length - masteredSet.size)})` }
            ].map(f => `<button class="btn btn-xs ${vocabFilter === f.k ? 'btn-soft' : ''}" data-vfilter="${escapeHtml(f.k)}" type="button">${escapeHtml(f.lbl)}</button>`).join('')}
          </div>
        ` : ''}
      </div>

      ${vocabMode === 'flashcards' ? `
        ${!card ? '<div class="card"><p class="muted">Bạn đã thuộc toàn bộ thẻ trong bộ lọc này!</p></div>' : `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
              <span class="badge ${card.category === 'Từ vựng đề thi thật' ? 'badge-blue' : 'badge-amber'}">${escapeHtml(card.category)} • ${escapeHtml(card.source)}</span>
              <span class="small muted">Thẻ ${cardIdx + 1} / ${filtered.length}</span>
            </div>

            <div class="flashcard ${cardFlipped ? 'flipped' : ''}" id="fc-box">
              <div class="flashcard-word">${escapeHtml(card.word)}</div>
              <div style="display:flex;justify-content:center;gap:8px;margin:8px 0 12px;">
                <button id="fc-say-word" class="btn btn-xs btn-soft-blue" type="button">🔊 Nghe phát âm từ</button>
                <button id="fc-flip" class="btn btn-xs btn-indigo" type="button">${cardFlipped ? 'Ẩn mặt sau' : 'Lật thẻ xem Paraphrase'}</button>
              </div>
              ${!cardFlipped ? `
                <p class="small muted" style="margin:0;">Hãy thử nhớ nghĩa tiếng Việt và từ đồng nghĩa thường xuất hiện trong đề thi trước khi lật thẻ.</p>
              ` : `
                <div style="text-align:left;max-width:680px;margin:10px auto 0;padding:12px 14px;background:#fff;border:1px solid var(--border);border-radius:10px;">
                  <div><strong>Paraphrase / Đồng nghĩa trong đề:</strong> <span style="color:var(--green-700);font-weight:700;">${escapeHtml(card.synonym)}</span> ${card.synVi && card.synVi.toLowerCase() !== card.synonym.toLowerCase() ? `<span class="small muted">(${escapeHtml(card.synVi)})</span>` : ''}</div>
                  <div style="margin-top:4px;"><strong>Nghĩa tiếng Việt:</strong> ${escapeHtml(card.meaningVi)}</div>
                  <div class="small" style="margin-top:8px;line-height:1.55;">
                    <strong>Ví dụ ngữ cảnh:</strong> "${escapeHtml(card.example)}"
                    <button id="fc-say-ex" class="btn btn-xs" style="margin-left:6px;" type="button">🔊 Nghe câu</button>
                  </div>
                </div>
              `}
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:14px;">
              <div class="pill-group">
                <button id="fc-prev" class="btn btn-sm" type="button" ${cardIdx <= 0 ? 'disabled' : ''}>← Thẻ trước</button>
                <button id="fc-next" class="btn btn-sm" type="button" ${cardIdx >= filtered.length - 1 ? 'disabled' : ''}>Thẻ tiếp →</button>
              </div>
              <button id="fc-toggle-master" class="btn btn-sm ${masteredSet.has(card.id) ? 'btn-soft' : 'btn-primary'}" type="button">
                ${masteredSet.has(card.id) ? '✓ Đã thuộc (Bấm để bỏ đánh dấu)' : 'Đánh dấu Đã thuộc'}
              </button>
            </div>
          </div>
        `}
      ` : (() => {
        if (!quizItems.length) startNewVocabQuiz();
        if (quizFinished) {
          return `
            <div class="card" style="text-align:center;padding:28px 20px;">
              <span class="badge" style="margin-bottom:8px;">Hoàn thành bài kiểm tra nhanh</span>
              <h2 style="margin:6px 0;">Điểm Paraphrase của bạn: ${quizScore} / ${quizItems.length}</h2>
              <p class="small muted">Nhận diện nhanh cụm đồng nghĩa giúp tiết kiệm 30–40% thời gian đọc hiểu và tăng điểm Writing Task 2.</p>
              <button id="vq-restart" class="btn btn-primary" type="button">Tạo đề 10 câu mới</button>
            </div>
          `;
        }
        const qItem = quizItems[quizIdx];
        const answered = quizPicked !== null;
        return `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span class="badge badge-indigo">Câu ${quizIdx + 1} / ${quizItems.length} • ${escapeHtml(qItem.card.source)}</span>
              <span class="badge badge-amber">Điểm hiện tại: ${quizScore}</span>
            </div>
            <p class="small muted" style="margin:0 0 4px;">Trong bài thi VSTEP, từ/cụm sau đồng nghĩa (paraphrase) gần nhất với lựa chọn nào?</p>
            <div style="font-size:20px;font-weight:700;color:var(--indigo-800);margin-bottom:8px;">"${escapeHtml(qItem.card.word)}"</div>
            <p class="small muted" style="margin:0 0 12px;font-style:italic;">Ngữ cảnh: ${escapeHtml(qItem.card.example)}</p>

            <div class="grid-2" style="gap:10px;">
              ${qItem.options.map((opt, oi) => {
                let cls = 'btn';
                if (answered) {
                  if (opt === qItem.card.synonym) cls += ' btn-primary';
                  else if (opt === quizPicked) cls += ' badge-warn';
                }
                return `<button class="${cls}" data-vq-pick="${oi}" type="button" style="text-align:left;justify-content:flex-start;padding:10px 12px;" ${answered ? 'disabled' : ''}>${String.fromCharCode(65 + oi)}. ${escapeHtml(opt)}</button>`;
              }).join('')}
            </div>

            ${answered ? `
              <div class="explain-box" style="margin-top:12px;">
                <div><strong>${quizPicked === qItem.card.synonym ? 'Chính xác!' : `Chưa đúng — Đáp án đúng: ${qItem.card.synonym}`}</strong></div>
                <div class="small" style="margin-top:4px;">${escapeHtml(qItem.card.word)} (${escapeHtml(qItem.card.meaningVi)}) ≈ ${escapeHtml(qItem.card.synonym)} ${qItem.card.synVi && qItem.card.synVi.toLowerCase() !== qItem.card.synonym.toLowerCase() ? `(${escapeHtml(qItem.card.synVi)})` : ''}</div>
              </div>
              <div style="margin-top:10px;">
                <button id="vq-next" class="btn btn-sm btn-primary" type="button">${quizIdx < quizItems.length - 1 ? 'Câu tiếp theo →' : 'Xem kết quả'}</button>
              </div>
            ` : ''}
          </div>
        `;
      })()}
    `;
  }

  function renderWsBoostTab() {
    const filteredClinics = clinics.filter(c => {
      if (wClinicFilter === 'task1') return c.category.includes('Task 1');
      if (wClinicFilter === 'task2') return c.category.includes('Task 2');
      return true;
    });

    const m = speakingModels[String(spTestId)] || {};

    return `
      <div class="card" style="margin-bottom:14px;padding:12px 16px;">
        <div class="pill-group">
          <button class="btn btn-sm ${wsSubMode === 'writing' ? 'btn-primary' : ''}" data-ws-mode="writing" type="button">Writing Clinic &amp; Khung 6+ (${clinics.length} mẫu sửa)</button>
          <button class="btn btn-sm ${wsSubMode === 'speaking' ? 'btn-primary' : ''}" data-ws-mode="speaking" type="button">Speaking 6.5–7.0 &amp; Shadowing Studio</button>
        </div>
      </div>

      ${wsSubMode === 'writing' ? `
        <div class="card" style="margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <div>
              <h2 style="font-size:17px;margin:0;">Kho Cấu trúc &amp; Cụm ăn điểm Writing Band 6.0 – 7.0</h2>
              <p class="small muted" style="margin:2px 0 0;">Bấm vào bất kỳ cụm nào để sao chép và dùng khi viết Task 1 / Task 2.</p>
            </div>
            <div class="pill-group">
              ${[
                { k: 'all', lbl: 'Cả 2 Task' },
                { k: 'task1', lbl: 'Chỉ Task 1' },
                { k: 'task2', lbl: 'Chỉ Task 2' }
              ].map(t => `<button class="btn btn-xs ${wClinicFilter === t.k ? 'btn-primary' : ''}" data-wc-filter="${t.k}" type="button">${t.lbl}</button>`).join('')}
            </div>
          </div>

          <div class="grid-2" style="gap:12px;">
            ${(wClinicFilter === 'all' || wClinicFilter === 'task1') ? `
              <div class="card-blue">
                <strong style="color:var(--blue-800);">Task 1 (Thư thân mật / trang trọng 6+)</strong>
                ${(b2Templates.task1 || []).map(grp => `
                  <div style="margin-top:8px;">
                    <div class="small"><strong>${escapeHtml(grp.label)}</strong></div>
                    ${(grp.phrases || []).map(ph => `
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;background:#fff;padding:6px 8px;border:1px solid var(--blue-border);border-radius:6px;">
                        <span class="small">${escapeHtml(ph)}</span>
                        <button class="btn btn-xs btn-soft-blue" data-copy-phrase="${escapeHtml(ph)}" type="button">Copy</button>
                      </div>
                    `).join('')}
                  </div>
                `).join('')}
              </div>
            ` : ''}
            ${(wClinicFilter === 'all' || wClinicFilter === 'task2') ? `
              <div class="card-indigo">
                <strong style="color:var(--indigo-800);">Task 2 (Essay học thuật 6+)</strong>
                ${(b2Templates.task2 || []).map(grp => `
                  <div style="margin-top:8px;">
                    <div class="small"><strong>${escapeHtml(grp.label)}</strong></div>
                    ${(grp.phrases || []).map(ph => `
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;background:#fff;padding:6px 8px;border:1px solid var(--indigo-border);border-radius:6px;">
                        <span class="small">${escapeHtml(ph)}</span>
                        <button class="btn btn-xs btn-soft-indigo" data-copy-phrase="${escapeHtml(ph)}" type="button">Copy</button>
                      </div>
                    `).join('')}
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </div>

        <div class="card">
          <h2 style="font-size:17px;margin:0 0 6px;">Phòng khám Nâng cấp Câu (Từ lỗi Band 4 → Câu Band 6.5+)</h2>
          <p class="small muted" style="margin:0 0 12px;">Tự viết lại câu yếu trước khi bấm "Xem câu nâng cấp" để nhớ kỹ cấu trúc câu phức và collocation.</p>
          <div style="display:grid;gap:14px;">
            ${filteredClinics.map(c => {
              const revealed = !!clinicRevealed[c.id];
              const userTry = clinicAttempts[c.id] || '';
              return `
                <div class="card-subtle">
                  <span class="badge badge-muted">${escapeHtml(c.category)}</span>
                  <div style="margin-top:8px;padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">
                    <div class="small" style="color:var(--danger);font-weight:600;">Câu gốc (Band 4 – còn lỗi):</div>
                    <div style="margin-top:3px;">${escapeHtml(c.weak)}</div>
                    <ul class="small muted" style="margin:6px 0 0;padding-left:18px;">
                      ${(c.issues || []).map(iss => `<li>${escapeHtml(iss)}</li>`).join('')}
                    </ul>
                  </div>

                  <div style="margin-top:8px;">
                    <textarea class="writing-textarea" data-clinic-input="${escapeHtml(c.id)}" style="min-height:68px;" placeholder="Thử viết lại câu này theo hướng Band 6+...">${escapeHtml(userTry)}</textarea>
                  </div>

                  <div style="margin-top:8px;display:flex;gap:8px;align-items:center;">
                    <button class="btn btn-sm btn-primary" data-clinic-reveal="${escapeHtml(c.id)}" type="button">${revealed ? 'Ẩn câu mẫu 6.5+' : 'So sánh với câu nâng cấp Band 6.5+'}</button>
                  </div>

                  ${revealed ? `
                    <div class="card-subtle" style="margin-top:10px;border-left:3.5px solid var(--green-700);background:var(--green-50);">
                      <div style="color:var(--green-800);font-weight:700;">Câu nâng cấp (Band 6.5+):</div>
                      <div style="margin-top:4px;font-weight:500;">${escapeHtml(c.upgraded)}</div>
                      <ul class="small muted" style="margin:6px 0 0;padding-left:18px;">
                        ${(c.techniques || []).map(tk => `<li>${escapeHtml(tk)}</li>`).join('')}
                      </ul>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : `
        <div class="split-pane">
          <div class="pane-scroll">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
              <div class="pill-group">
                ${[1, 2, 3, 4, 5].map(n => `<button class="btn btn-xs ${spTestId === n ? 'btn-primary' : ''}" data-sp-test="${n}" type="button">Đề ${n}</button>`).join('')}
              </div>
              <div class="pill-group">
                ${[1, 2, 3].map(p => `<button class="btn btn-xs ${spPart === p ? 'btn-soft' : ''}" data-sp-part="${p}" type="button">Part ${p}</button>`).join('')}
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="color:var(--green-800);">Bài nói mẫu Band 6.5–7.0 (Nghe &amp; Nhại theo từng câu)</strong>
              <button id="b6-sp-stop" class="btn btn-xs" type="button">⏹ Dừng phát</button>
            </div>

            ${spPart === 1 ? (m.part1 || []).map((t, ti) => `
              <div class="card-subtle" style="margin-bottom:10px;">
                <strong class="small" style="color:var(--green-700);">Chủ đề: ${escapeHtml(t.topic)}</strong>
                ${(t.qa || []).map((qa, qi) => `
                  <div style="margin-top:8px;padding:8px;background:#fff;border:1px solid var(--border);border-radius:8px;">
                    <div class="small"><strong>Q:</strong> ${escapeHtml(qa.q)}</div>
                    <div class="small" style="margin-top:4px;line-height:1.55;"><strong>A:</strong> ${escapeHtml(qa.a)}</div>
                    <div class="pill-group" style="margin-top:6px;">
                      <button class="btn btn-xs" data-sp-say="p1-${ti}-${qi}" data-rate="0.85" type="button">🔊 0.85x (Chậm)</button>
                      <button class="btn btn-xs btn-soft" data-sp-say="p1-${ti}-${qi}" data-rate="1.0" type="button">🔊 1.0x (Chuẩn)</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `).join('') : ''}

            ${spPart === 2 ? `
              <div class="card-subtle">
                <div class="pill-group" style="margin-bottom:8px;">
                  <button class="btn btn-xs" data-sp-say="p2" data-rate="0.85" type="button">🔊 Nghe 0.85x (Chậm)</button>
                  <button class="btn btn-xs btn-soft" data-sp-say="p2" data-rate="1.0" type="button">🔊 Nghe 1.0x (Chuẩn)</button>
                </div>
                <p class="small" style="margin:0;line-height:1.65;white-space:pre-line;">${escapeHtml(m.part2 || '')}</p>
              </div>
            ` : ''}

            ${spPart === 3 ? `
              <div class="card-subtle" style="margin-bottom:10px;">
                <div class="pill-group" style="margin-bottom:8px;">
                  <button class="btn btn-xs" data-sp-say="p3" data-rate="0.85" type="button">🔊 Nghe Part 3 (0.85x)</button>
                  <button class="btn btn-xs btn-soft" data-sp-say="p3" data-rate="1.0" type="button">🔊 Nghe Part 3 (1.0x)</button>
                </div>
                <p class="small" style="margin:0;line-height:1.65;white-space:pre-line;">${escapeHtml(m.part3 || '')}</p>
              </div>
              <div class="card-subtle">
                <strong class="small" style="color:var(--green-800);">Câu hỏi mở rộng (Follow-up Questions):</strong>
                ${(m.followUp || []).map((fq, fi) => `
                  <div style="margin-top:8px;padding:8px;background:#fff;border:1px solid var(--border);border-radius:8px;">
                    <div class="small"><strong>Q:</strong> ${escapeHtml(fq.q)}</div>
                    <div class="small" style="margin-top:4px;line-height:1.55;"><strong>A:</strong> ${escapeHtml(fq.a)}</div>
                    <div class="pill-group" style="margin-top:6px;">
                      <button class="btn btn-xs" data-sp-say="fu-${fi}" data-rate="0.85" type="button">🔊 0.85x</button>
                      <button class="btn btn-xs btn-soft" data-sp-say="fu-${fi}" data-rate="1.0" type="button">🔊 1.0x</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="pane-scroll">
            <h3 style="font-size:16.5px;margin:0 0 6px;">Phòng Luyện Shadowing (Nghe &amp; Thu âm đối chiếu)</h3>
            <p class="small muted" style="margin:0 0 12px;">Bấm <strong>🔊 0.85x</strong> bên trái để nghe cách ngắt nhịp câu, sau đó bấm Micro thu lại giọng bạn để tự kiểm tra phát âm và độ trôi chảy.</p>

            <div class="visualizer-box">
              <button id="b6-mic-btn" class="mic-circle ${mic.isRecording ? 'recording' : ''}" type="button">
                ${mic.isRecording ? '■' : '🎙'}
              </button>
              <div style="flex:1;min-width:0;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong style="font-size:13.5px;color:${mic.isRecording ? 'var(--green-700)' : 'var(--muted)'};">
                    ${mic.isRecording ? 'Đang thu âm Shadowing...' : 'Bấm Micro để bắt đầu luyện nói'}
                  </strong>
                </div>
                <canvas id="b6-wave" class="waveform" width="440" height="64"></canvas>
              </div>
            </div>

            <div id="b6-live-wrap" class="card-subtle" style="margin-top:12px;display:${spLiveTranscript ? 'block' : 'none'};">
              <strong class="small" style="color:var(--green-800);">Nhận diện giọng nói (Transcript tự động):</strong>
              <p id="b6-live-text" class="small" style="margin:6px 0 0;">${escapeHtml(spLiveTranscript)}</p>
            </div>

            <div style="margin-top:14px;">
              <strong style="font-size:14px;">Bản thu Shadowing (${spRecordings.length})</strong>
              ${spRecordings.length === 0 ? '<p class="small muted" style="margin:6px 0;">Chưa có bản thu nào.</p>' : `
                <div style="display:grid;gap:8px;margin-top:8px;">
                  ${spRecordings.map((r, idx) => `
                    <div class="card" style="padding:10px;">
                      <span class="badge">Bản #${spRecordings.length - idx} • Đề ${r.testId} Part ${r.part} • ${r.durationStr}</span>
                      <audio controls src="${r.url}" style="width:100%;height:34px;margin-top:6px;"></audio>
                      ${r.transcript ? `<div class="small muted" style="margin-top:4px;">${escapeHtml(r.transcript)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              `}
            </div>
          </div>
        </div>
      `}
    `;
  }

  function render() {
    let tabContent = '';
    if (activeTab === 'planner') tabContent = renderPlannerTab();
    else if (activeTab === 'hard-reading') tabContent = renderHardReadingTab();
    else if (activeTab === 'dictation') tabContent = renderDictationTab();
    else if (activeTab === 'vocab') tabContent = renderVocabTab();
    else if (activeTab === 'ws-boost') tabContent = renderWsBoostTab();

    root.innerHTML = `
      <div class="section-header" style="margin-bottom:14px;">
        <div>
          <span class="badge badge-amber" style="margin-bottom:6px;">Lộ trình VSTEP 6+ (Chuẩn B2: 6.0 – 8.0)</span>
          <h1>Trung tâm Luyện thi Bứt phá 6+</h1>
          <p class="small muted" style="margin:3px 0 0;">Tổng hợp toàn bộ câu bẫy Reading, chép chính tả audio thật, Paraphrase 6+, nâng cấp câu Writing và Speaking mẫu có âm thanh.</p>
        </div>
      </div>

      <div class="pill-group" style="margin-bottom:16px;">
        ${[
          { id: 'planner', label: '1. Mục tiêu & Ôn câu sai' },
          { id: 'hard-reading', label: '2. Reading 6+ (Câu hỏi khó)' },
          { id: 'dictation', label: '3. Nghe Chép chính tả (12 bài)' },
          { id: 'vocab', label: `4. Từ vựng & Paraphrase (${vocabList.length})` },
          { id: 'ws-boost', label: '5. Nâng cấp Viết & Nói 6.5+' }
        ].map(t => `
          <button class="btn btn-sm ${activeTab === t.id ? 'btn-primary' : ''}" data-b6-tab="${t.id}" type="button">${t.label}</button>
        `).join('')}
      </div>

      ${tabContent}
    `;

    bindEvents();
  }

  function bindEvents() {
    root.querySelectorAll('[data-b6-tab]').forEach(btn => {
      btn.onclick = () => {
        stopSpeech();
        mic.stop();
        activeTab = btn.dataset.b6Tab;
        render();
      };
    });

    if (activeTab === 'planner') {
      root.querySelectorAll('[data-target-score]').forEach(btn => {
        btn.onclick = () => {
          state.profile.targetScore = Number(btn.dataset.targetScore);
          saveState(state);
          showToast(`Đã đặt mục tiêu ${state.profile.targetScore}/10 (B2).`);
          render();
        };
      });
      root.querySelectorAll('[data-jump-type]').forEach(btn => {
        btn.onclick = () => {
          hrType = btn.dataset.jumpType;
          hrIndex = 0;
          activeTab = 'hard-reading';
          render();
        };
      });
      const retestItems = getRetestItems();
      const curItem = retestItems[retestIndex];
      const prev = root.querySelector('#rt-prev');
      const next = root.querySelector('#rt-next');
      if (prev) prev.onclick = () => { if (retestIndex > 0) { retestIndex--; render(); } };
      if (next) next.onclick = () => { if (retestIndex < retestItems.length - 1) { retestIndex++; render(); } };
      root.querySelectorAll('input[name="rt-opt"]').forEach(inp => {
        inp.onchange = () => {
          if (curItem) {
            retestAnswers[curItem.key] = inp.value;
            render();
          }
        };
      });
      const chkBtn = root.querySelector('#rt-check');
      if (chkBtn && curItem) {
        chkBtn.onclick = () => {
          retestChecked[curItem.key] = true;
          const ok = retestAnswers[curItem.key] === curItem.q.answer;
          if (ok && curItem.fromWrongList) {
            retestResolvedMap[curItem.key] = { ...curItem, fromWrongList: false, resolvedNow: true };
            state.stats.wrongQuestions = (state.stats.wrongQuestions || []).filter(w => (w.key || `${w.skill}-${w.testId}-${w.q}`) !== curItem.key);
            retestSolvedCount++;
            saveState(state);
            showToast('Chính xác! Đã gỡ câu này khỏi danh sách làm sai.');
          }
          render();
        };
      }
    } else if (activeTab === 'hard-reading') {
      const list = buildHardReadingList();
      const item = list[hrIndex];
      root.querySelectorAll('[data-hr-type]').forEach(btn => {
        btn.onclick = () => { hrType = btn.dataset.hrType; hrIndex = 0; render(); };
      });
      const tSel = root.querySelector('#hr-test-sel');
      if (tSel) tSel.onchange = () => { hrTestFilter = Number(tSel.value); hrIndex = 0; render(); };
      const prev = root.querySelector('#hr-prev');
      const next = root.querySelector('#hr-next');
      const next2 = root.querySelector('#hr-next-2');
      if (prev) prev.onclick = () => { if (hrIndex > 0) { hrIndex--; render(); } };
      if (next) next.onclick = () => { if (hrIndex < list.length - 1) { hrIndex++; render(); } };
      if (next2) next2.onclick = () => { if (hrIndex < list.length - 1) { hrIndex++; render(); } };
      root.querySelectorAll('[data-hr-jump]').forEach(b => {
        b.onclick = () => { hrIndex = Number(b.dataset.hrJump); render(); };
      });
      root.querySelectorAll('input[name="hr-opt"]').forEach(inp => {
        inp.onchange = () => {
          if (item) { hrAnswers[item.key] = inp.value; render(); }
        };
      });
      root.querySelectorAll('[data-sq-pick]').forEach(btn => {
        btn.onclick = () => {
          if (item && item.q.type === 'Text completion') {
            hrAnswers[item.key] = btn.dataset.sqPick;
            render();
          }
        };
      });
      const chk = root.querySelector('#hr-check');
      if (chk && item) {
        chk.onclick = () => {
          hrChecked[item.key] = true;
          render();
        };
      }
    } else if (activeTab === 'dictation') {
      const clip = dictationClips[dicIdx];
      const audioEl = root.querySelector('#b6-dic-audio');
      if (audioEl) audioEl.playbackRate = dicRate;

      root.querySelectorAll('[data-dic-idx]').forEach(b => {
        b.onclick = () => { dicIdx = Number(b.dataset.dicIdx); render(); };
      });
      root.querySelectorAll('[data-dic-rate]').forEach(b => {
        b.onclick = () => {
          dicRate = Number(b.dataset.dicRate);
          if (audioEl) audioEl.playbackRate = dicRate;
          render();
        };
      });
      const rw = root.querySelector('#dic-rewind');
      if (rw && audioEl) {
        rw.onclick = () => {
          audioEl.currentTime = Math.max(0, audioEl.currentTime - 5);
          audioEl.play().catch(() => {});
        };
      }
      root.querySelectorAll('[data-dic-blank]').forEach(inp => {
        inp.oninput = () => {
          if (!dicInputs[clip.id]) dicInputs[clip.id] = clip.blanks.map(() => '');
          dicInputs[clip.id][Number(inp.dataset.dicBlank)] = inp.value;
        };
      });
      const chk = root.querySelector('#dic-check');
      if (chk && clip) {
        chk.onclick = () => {
          if (!dicInputs[clip.id]) dicInputs[clip.id] = clip.blanks.map(() => '');
          dicChecked[clip.id] = true;
          let okCount = 0;
          clip.blanks.forEach((ans, i) => {
            if ((dicInputs[clip.id][i] || '').trim().toLowerCase() === ans.trim().toLowerCase()) okCount++;
          });
          if (!state.stats.dictationScores) state.stats.dictationScores = {};
          const prevBest = state.stats.dictationScores[clip.id]?.correct || 0;
          state.stats.dictationScores[clip.id] = {
            correct: Math.max(prevBest, okCount),
            total: clip.blanks.length
          };
          saveState(state);
          render();
        };
      }
      const hint = root.querySelector('#dic-hint');
      if (hint && clip) {
        hint.onclick = () => {
          if (!dicInputs[clip.id]) dicInputs[clip.id] = clip.blanks.map(() => '');
          clip.blanks.forEach((ans, i) => {
            const cur = (dicInputs[clip.id][i] || '').trim();
            if (cur.toLowerCase() !== ans.trim().toLowerCase()) {
              dicInputs[clip.id][i] = ans.slice(0, 1);
            }
          });
          dicChecked[clip.id] = false;
          render();
        };
      }
      const full = root.querySelector('#dic-toggle-full');
      if (full && clip) full.onclick = () => { dicShowFull[clip.id] = !dicShowFull[clip.id]; render(); };
      const rst = root.querySelector('#dic-reset');
      if (rst && clip) {
        rst.onclick = () => {
          dicInputs[clip.id] = clip.blanks.map(() => '');
          dicChecked[clip.id] = false;
          dicShowFull[clip.id] = false;
          render();
        };
      }
    } else if (activeTab === 'vocab') {
      root.querySelectorAll('[data-vmode]').forEach(b => {
        b.onclick = () => { stopSpeech(); vocabMode = b.dataset.vmode; render(); };
      });
      root.querySelectorAll('[data-vfilter]').forEach(b => {
        b.onclick = () => { stopSpeech(); vocabFilter = b.dataset.vfilter; cardIdx = 0; cardFlipped = false; render(); };
      });
      if (vocabMode === 'flashcards') {
        const filtered = getFilteredVocab();
        const card = filtered[cardIdx];
        const flip = root.querySelector('#fc-flip');
        if (flip) flip.onclick = () => { cardFlipped = !cardFlipped; render(); };
        const sayW = root.querySelector('#fc-say-word');
        if (sayW && card) sayW.onclick = (e) => { e.stopPropagation(); speakEnglish(card.word, 0.9); };
        const sayEx = root.querySelector('#fc-say-ex');
        if (sayEx && card) sayEx.onclick = (e) => { e.stopPropagation(); speakEnglish(card.example, 0.95); };
        const prev = root.querySelector('#fc-prev');
        const next = root.querySelector('#fc-next');
        if (prev) prev.onclick = () => { if (cardIdx > 0) { stopSpeech(); cardIdx--; cardFlipped = false; render(); } };
        if (next) next.onclick = () => { if (cardIdx < filtered.length - 1) { stopSpeech(); cardIdx++; cardFlipped = false; render(); } };
        const masterBtn = root.querySelector('#fc-toggle-master');
        if (masterBtn && card) {
          masterBtn.onclick = () => {
            const set = new Set(state.stats.masteredVocab || []);
            if (set.has(card.id)) set.delete(card.id);
            else set.add(card.id);
            state.stats.masteredVocab = Array.from(set);
            saveState(state);
            render();
          };
        }
      } else {
        root.querySelectorAll('[data-vq-pick]').forEach(b => {
          b.onclick = () => {
            if (quizPicked !== null) return;
            const qItem = quizItems[quizIdx];
            quizPicked = qItem.options[Number(b.dataset.vqPick)];
            if (quizPicked === qItem.card.synonym) quizScore++;
            render();
          };
        });
        const vNext = root.querySelector('#vq-next');
        if (vNext) {
          vNext.onclick = () => {
            if (quizIdx < quizItems.length - 1) { quizIdx++; quizPicked = null; }
            else quizFinished = true;
            render();
          };
        }
        const vRestart = root.querySelector('#vq-restart');
        if (vRestart) vRestart.onclick = () => { startNewVocabQuiz(); render(); };
      }
    } else if (activeTab === 'ws-boost') {
      root.querySelectorAll('[data-ws-mode]').forEach(b => {
        b.onclick = () => { stopSpeech(); mic.stop(); wsSubMode = b.dataset.wsMode; render(); };
      });
      if (wsSubMode === 'writing') {
        root.querySelectorAll('[data-wc-filter]').forEach(b => {
          b.onclick = () => { wClinicFilter = b.dataset.wcFilter; render(); };
        });
        root.querySelectorAll('[data-copy-phrase]').forEach(b => {
          b.onclick = async () => {
            try {
              await navigator.clipboard.writeText(b.dataset.copyPhrase);
              showToast('Đã sao chép cụm câu!');
            } catch {
              showToast(b.dataset.copyPhrase);
            }
          };
        });
        root.querySelectorAll('[data-clinic-input]').forEach(ta => {
          ta.oninput = () => { clinicAttempts[ta.dataset.clinicInput] = ta.value; };
        });
        root.querySelectorAll('[data-clinic-reveal]').forEach(b => {
          b.onclick = () => {
            const id = b.dataset.clinicReveal;
            clinicRevealed[id] = !clinicRevealed[id];
            render();
          };
        });
      } else {
        const waveCanvas = root.querySelector('#b6-wave');
        if (waveCanvas && !mic.isRecording) drawIdleWave(waveCanvas);
        const m = speakingModels[String(spTestId)] || {};
        const speechMap = { p2: m.part2 || '', p3: m.part3 || '' };
        (m.part1 || []).forEach((t, ti) => (t.qa || []).forEach((qa, qi) => { speechMap[`p1-${ti}-${qi}`] = qa.a; }));
        (m.followUp || []).forEach((fq, fi) => { speechMap[`fu-${fi}`] = fq.a; });

        root.querySelectorAll('[data-sp-test]').forEach(b => {
          b.onclick = () => { stopSpeech(); spTestId = Number(b.dataset.spTest); render(); };
        });
        root.querySelectorAll('[data-sp-part]').forEach(b => {
          b.onclick = () => { stopSpeech(); spPart = Number(b.dataset.spPart); render(); };
        });
        root.querySelectorAll('[data-sp-say]').forEach(b => {
          b.onclick = () => {
            const txt = speechMap[b.dataset.spSay];
            if (txt) speakEnglish(txt, Number(b.dataset.rate) || 0.95);
          };
        });
        const stopBtn = root.querySelector('#b6-sp-stop');
        if (stopBtn) stopBtn.onclick = () => stopSpeech();

        const micBtn = root.querySelector('#b6-mic-btn');
        if (micBtn) {
          micBtn.onclick = async () => {
            if (mic.isRecording) {
              mic.stop();
              micBtn.classList.remove('recording');
            } else {
              try {
                spLiveTranscript = '';
                spRecStart = Date.now();
                await mic.start(
                  root.querySelector('#b6-wave'),
                  (txt) => {
                    spLiveTranscript = txt;
                    const wrap = root.querySelector('#b6-live-wrap');
                    const p = root.querySelector('#b6-live-text');
                    if (wrap && p && txt) { wrap.style.display = 'block'; p.textContent = txt; }
                  },
                  (url, _blob, finalTxt) => {
                    const dur = Math.max(1, Math.round((Date.now() - spRecStart) / 1000));
                    spRecordings.unshift({
                      id: Date.now(),
                      testId: spTestId,
                      part: spPart,
                      url,
                      durationStr: formatTime(dur),
                      transcript: finalTxt
                    });
                    spLiveTranscript = finalTxt;
                    showToast('Đã lưu bản ghi âm Shadowing!');
                    render();
                  }
                );
                render();
              } catch (err) {
                showToast(err.message || 'Không thể truy cập Micro. Hãy cấp quyền Micro trên trình duyệt.');
              }
            }
          };
        }
      }
    }
  }

  render();
  return cleanup;
}
