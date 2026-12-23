import { escapeHtml, formatTime, rawToVstepScore, saveState, showToast } from './state.js';

export function formatPassageHtml(paragraphs, highlightedSentence, selectedSq, userHighlights = []) {
  return paragraphs.map((para, idx) => {
    let safe = escapeHtml(para);
    if (highlightedSentence) {
      const target = escapeHtml(highlightedSentence);
      if (safe.includes(target)) {
        safe = safe.replace(target, `<span class="hl-sentence">${target}</span>`);
      }
    }
    for (const phrase of userHighlights) {
      const pSafe = escapeHtml(phrase);
      if (pSafe.length >= 3 && safe.includes(pSafe)) {
        safe = safe.replaceAll(pSafe, `<mark class="user-hl">${pSafe}</mark>`);
      }
    }
    // Interactive [A]..[D] markers
    safe = safe.replace(/\[(A|B|C|D)\]/g, (_, letter) => {
      const sel = selectedSq === letter ? 'selected' : '';
      return `<button type="button" class="sq-marker ${sel}" data-sq-pick="${letter}" title="Chọn vị trí [${letter}]">[${letter}]</button>`;
    });
    return `<p class="passage-para"><span class="para-num">Đoạn ${idx + 1}</span>${safe}</p>`;
  }).join('');
}

export function renderReadingView(root, ctx) {
  const { data, extraData, state } = ctx;
  let sourceMode = 'collections'; // 'collections' | 'extras'
  let testId = ctx.params?.testId || 1;
  let passageIdx = 0; // 0..3
  let extraIdx = 0;
  let answers = {}; // { qNum: 'A' }
  let flags = new Set();
  let submitted = false;
  let showHints = false;
  let userHighlights = []; // strings highlighted by learner
  let fontSize = state.prefs.readingFontSize || 15.5;
  let timerSec = 60 * 60;
  let timerRunning = false;
  let timerHandle = null;

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
    timerRunning = false;
  }

  function getActiveCollection() {
    return data.collections.find(c => c.id === testId) || data.collections[0];
  }

  function render() {
    if (sourceMode === 'extras') {
      renderExtraReading();
      return;
    }
    const test = getActiveCollection();
    const passage = test.reading.passages[passageIdx];
    const allQs = test.reading.passages.flatMap(p => p.questions);
    const curQs = passage.questions;
    const sqQ = curQs.find(q => q.q === 30 || q.q === 40);
    const selectedSq = sqQ ? answers[sqQ.q] : null;

    const totalAnswered = allQs.filter(q => answers[q.q]).length;
    const totalCorrect = allQs.filter(q => answers[q.q] === q.answer).length;
    const pCorrect = curQs.filter(q => answers[q.q] === q.answer).length;

    // Breakdown by question type when submitted
    const typeStats = {};
    if (submitted) {
      allQs.forEach(q => {
        if (!typeStats[q.type]) typeStats[q.type] = { ok: 0, total: 0 };
        typeStats[q.type].total++;
        if (answers[q.q] === q.answer) typeStats[q.type].ok++;
      });
    }

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Luyện Đọc hiểu — VSTEP Reading</h1>
          <p class="muted small" style="margin:4px 0 0;">5 bộ đề chuẩn (200 câu) & kho bài đọc bổ sung với chia đoạn, câu tô đậm và phân tích dạng câu hỏi.</p>
        </div>
        <div class="pill-group">
          <span class="badge badge-blue">Đồng hồ: ${formatTime(timerSec)}</span>
          <button id="r-timer-toggle" class="btn btn-sm" type="button">${timerRunning ? 'Tạm dừng' : 'Bấm giờ 60p'}</button>
          <button id="r-reset-btn" class="btn btn-sm" type="button">Làm lại</button>
        </div>
      </div>

      <div class="toolbar-card">
        <div class="pill-group">
          <strong class="small muted">Nguồn:</strong>
          ${data.collections.map(c => `<button class="pill ${sourceMode === 'collections' && c.id === testId ? 'active' : ''}" data-test="${c.id}" type="button">Đề ${c.id}</button>`).join('')}
          <button class="pill ${sourceMode === 'extras' ? 'active' : ''}" id="r-extras-tab" type="button">Bài đọc bổ sung (${extraData.readingExtras.length})</button>
        </div>
        <div class="pill-group">
          ${test.reading.passages.map((p, idx) => {
            const qStart = p.questions[0].q;
            const qEnd = p.questions[p.questions.length - 1].q;
            return `<button class="pill ${idx === passageIdx ? 'active' : ''}" data-pidx="${idx}" type="button">Bài ${p.p} (Q${qStart}–${qEnd})</button>`;
          }).join('')}
        </div>
      </div>

      <div class="split-pane">
        <div class="pane-scroll" id="r-passage-pane">
          <div class="section-header" style="margin-bottom:12px;">
            <div>
              <span class="badge badge-indigo">PASSAGE ${passage.p}</span>
              <h2 style="font-size:18px;margin-top:6px;">${escapeHtml(passage.title)}</h2>
            </div>
            <div class="pill-group">
              <button id="r-font-dec" class="btn btn-xs" type="button" title="Giảm cỡ chữ">A-</button>
              <button id="r-font-inc" class="btn btn-xs" type="button" title="Tăng cỡ chữ">A+</button>
              <button id="r-hl-selection" class="btn btn-xs btn-soft-amber" type="button" title="Bôi đen chữ trong bài rồi nhấn để tô vàng">Tô vàng từ chọn</button>
              ${userHighlights.length ? '<button id="r-hl-clear" class="btn btn-xs" type="button">Xóa tô</button>' : ''}
            </div>
          </div>

          <div class="passage-text" style="font-size:${fontSize}px;">
            ${formatPassageHtml(passage.paragraphs, passage.highlightedSentence, selectedSq, userHighlights)}
          </div>
        </div>

        <div class="pane-scroll" id="r-questions-pane">
          <div class="section-header" style="margin-bottom:10px;">
            <strong style="font-size:15px;">Câu hỏi Passage ${passage.p} (${curQs.filter(q => answers[q.q]).length}/${curQs.length})</strong>
            <span class="small muted">Tổng đề: ${totalAnswered}/40</span>
          </div>

          <div class="q-palette" style="margin-bottom:14px;">
            ${curQs.map(q => {
              let cls = '';
              if (submitted) cls = answers[q.q] === q.answer ? 'correct' : 'wrong';
              else if (answers[q.q]) cls = 'answered';
              if (flags.has(q.q)) cls += ' flagged';
              return `<button class="q-dot ${cls}" data-jump="${q.q}" type="button">${q.q}</button>`;
            }).join('')}
          </div>

          ${submitted ? `
            <div class="card-subtle" style="margin-bottom:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                <div>
                  <strong>Bài ${passage.p}: ${pCorrect}/10 đúng • Toàn đề ${testId}: ${totalCorrect}/40</strong>
                  <div class="small muted">Quy đổi VSTEP Reading: <strong style="color:var(--green-700);font-size:16px;">${rawToVstepScore(totalCorrect, 40)} / 10</strong></div>
                </div>
              </div>
              <div class="pill-group">
                ${Object.entries(typeStats).map(([tp, st]) => `<span class="badge badge-blue">${escapeHtml(tp)}: ${st.ok}/${st.total}</span>`).join('')}
              </div>
            </div>
          ` : ''}

          ${curQs.map(q => {
            const picked = answers[q.q];
            const isCorrect = submitted && picked === q.answer;
            return `
              <div class="q-card ${flags.has(q.q) ? 'flagged' : ''}" id="rq-${q.q}">
                <div class="q-head">
                  <div class="pill-group">
                    <span class="badge badge-muted">Câu ${q.q}</span>
                    <span class="badge">${escapeHtml(q.type)}</span>
                  </div>
                  <div class="pill-group">
                    ${submitted ? (isCorrect ? '<span class="badge">Đúng</span>' : `<span class="badge badge-danger">Đáp án: ${q.answer}</span>`) : ''}
                    <button class="btn btn-xs" data-flag="${q.q}" type="button">${flags.has(q.q) ? 'Bỏ cờ' : 'Đánh dấu'}</button>
                  </div>
                </div>
                <p class="q-stem">${escapeHtml(q.stem)}</p>
                ${q.insertSentence ? `<div class="insert-box">${escapeHtml(q.insertSentence)}</div>` : ''}
                <div class="options-list">
                  ${['A', 'B', 'C', 'D'].map(letter => {
                    let cls = '';
                    if (submitted) {
                      if (letter === q.answer) cls = 'correct';
                      else if (picked === letter) cls = 'wrong';
                    } else if (picked === letter) {
                      cls = 'selected';
                    }
                    return `
                      <button class="opt-btn ${cls}" data-q="${q.q}" data-opt="${letter}" ${submitted ? 'disabled' : ''} type="button">
                        <span class="opt-letter">${letter}</span>
                        <span>${escapeHtml(q.options[letter] || '')}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
                ${submitted && q.explainVi ? `
                  <div class="explain-box">
                    <strong>Giải thích (${escapeHtml(q.type)}):</strong> ${escapeHtml(q.explainVi)}
                    ${q.evidence ? `<div class="explain-quote">“${escapeHtml(q.evidence)}”</div>` : ''}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:12px;">
            <div class="pill-group">
              ${passageIdx > 0 ? '<button id="r-prev-p" class="btn btn-sm" type="button">← Bài trước</button>' : ''}
              ${passageIdx < 3 ? '<button id="r-next-p" class="btn btn-sm btn-soft" type="button">Bài tiếp →</button>' : ''}
            </div>
            ${!submitted
              ? `<button id="r-submit-btn" class="btn btn-primary" type="button">Nộp bài & Chấm toàn đề (${totalAnswered}/40)</button>`
              : `<button id="r-retry-btn" class="btn btn-soft" type="button">Làm lại đề này</button>`
            }
          </div>
        </div>
      </div>
    `;

    bindCommonEvents();
  }

  function renderExtraReading() {
    const item = extraData.readingExtras[extraIdx];
    const isMcq = item.mode === 'mcq';
    const qs = isMcq ? item.questions : item.guidedQuestions;
    const okCount = isMcq ? qs.filter(q => answers[`ex-${q.q}`] === q.answer).length : 0;

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Kho Bài đọc bổ sung — Reading Extras</h1>
          <p class="muted small" style="margin:4px 0 0;">Tổng hợp từ file <code>24.5.docx</code>, <code>Reading. BÀI MẪU.docx</code>, <code>READING.docx</code>, <code>Vstep B. May.docx</code>.</p>
        </div>
        <button id="r-back-main" class="btn btn-sm btn-soft" type="button">← Quay lại 5 đề chuẩn</button>
      </div>

      <div class="toolbar-card">
        <div class="pill-group">
          ${extraData.readingExtras.map((ex, i) => `
            <button class="pill ${i === extraIdx ? 'active' : ''}" data-exidx="${i}" type="button">
              ${escapeHtml(ex.title.split('—')[0].trim())} ${ex.mode === 'mcq' ? '(Trắc nghiệm)' : '(Phân tích)'}
            </button>
          `).join('')}
        </div>
        <span class="badge badge-muted">Nguồn: ${escapeHtml(item.source)}</span>
      </div>

      <div class="split-pane">
        <div class="pane-scroll">
          <h2 style="font-size:18px;margin:0 0 12px;">${escapeHtml(item.title)}</h2>
          <div class="passage-text" style="font-size:${fontSize}px;">
            ${formatPassageHtml(item.paragraphs, null, null, userHighlights)}
          </div>
        </div>

        <div class="pane-scroll">
          ${isMcq ? `
            ${submitted ? `<div class="card-subtle" style="margin-bottom:14px;"><strong>Kết quả: ${okCount}/${qs.length} câu đúng</strong></div>` : ''}
            ${qs.map(q => {
              const k = `ex-${q.q}`;
              const picked = answers[k];
              return `
                <div class="q-card">
                  <div class="q-head">
                    <span class="badge badge-muted">Câu ${q.q}</span>
                    <span class="badge">${escapeHtml(q.type)}</span>
                    ${submitted ? (picked === q.answer ? '<span class="badge">Đúng</span>' : `<span class="badge badge-danger">Đáp án: ${q.answer}</span>`) : ''}
                  </div>
                  <p class="q-stem">${escapeHtml(q.stem)}</p>
                  <div class="options-list">
                    ${['A', 'B', 'C', 'D'].map(letter => {
                      let cls = '';
                      if (submitted) {
                        if (letter === q.answer) cls = 'correct';
                        else if (picked === letter) cls = 'wrong';
                      } else if (picked === letter) cls = 'selected';
                      return `
                        <button class="opt-btn ${cls}" data-exq="${k}" data-opt="${letter}" ${submitted ? 'disabled' : ''} type="button">
                          <span class="opt-letter">${letter}</span>
                          <span>${escapeHtml(q.options[letter])}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
            <div style="display:flex;justify-content:flex-end;gap:10px;">
              ${!submitted
                ? '<button id="ex-submit" class="btn btn-primary" type="button">Chấm bài đọc này</button>'
                : '<button id="ex-retry" class="btn btn-soft" type="button">Làm lại</button>'}
            </div>
          ` : `
            <div class="section-header" style="margin-bottom:12px;">
              <strong style="font-size:15px;">Câu hỏi phân tích & Gợi ý trả lời</strong>
              <button id="ex-hints-btn" class="btn btn-sm ${showHints ? 'btn-soft' : ''}" type="button">${showHints ? 'Ẩn gợi ý' : 'Hiện gợi ý đáp án'}</button>
            </div>
            ${qs.map(q => `
              <div class="q-card">
                <div class="q-head"><span class="badge badge-muted">Câu ${q.q}</span></div>
                <p class="q-stem">${escapeHtml(q.stem)}</p>
                ${showHints ? `<div class="card-subtle small"><strong>Gợi ý:</strong> ${escapeHtml(q.hint)}</div>` : ''}
              </div>
            `).join('')}
          `}
        </div>
      </div>
    `;

    root.querySelector('#r-back-main').onclick = () => { sourceMode = 'collections'; submitted = false; render(); };
    root.querySelectorAll('[data-exidx]').forEach(b => {
      b.onclick = () => { extraIdx = Number(b.dataset.exidx); submitted = false; showHints = false; render(); };
    });
    root.querySelectorAll('[data-exq]').forEach(b => {
      b.onclick = () => { if (!submitted) { answers[b.dataset.exq] = b.dataset.opt; render(); } };
    });
    const exSub = root.querySelector('#ex-submit');
    if (exSub) exSub.onclick = () => { submitted = true; render(); };
    const exRet = root.querySelector('#ex-retry');
    if (exRet) exRet.onclick = () => { submitted = false; answers = {}; render(); };
    const exHint = root.querySelector('#ex-hints-btn');
    if (exHint) exHint.onclick = () => { showHints = !showHints; render(); };
  }

  function bindCommonEvents() {
    root.querySelectorAll('[data-test]').forEach(btn => {
      btn.onclick = () => {
        sourceMode = 'collections';
        testId = Number(btn.dataset.test);
        passageIdx = 0;
        answers = {};
        flags.clear();
        submitted = false;
        userHighlights = [];
        render();
      };
    });
    const exTab = root.querySelector('#r-extras-tab');
    if (exTab) exTab.onclick = () => { sourceMode = 'extras'; submitted = false; render(); };

    root.querySelectorAll('[data-pidx]').forEach(btn => {
      btn.onclick = () => { passageIdx = Number(btn.dataset.pidx); render(); };
    });
    const prevP = root.querySelector('#r-prev-p');
    if (prevP) prevP.onclick = () => { passageIdx--; render(); };
    const nextP = root.querySelector('#r-next-p');
    if (nextP) nextP.onclick = () => { passageIdx++; render(); };

    root.querySelector('#r-font-dec').onclick = () => {
      fontSize = Math.max(13, fontSize - 1);
      state.prefs.readingFontSize = fontSize;
      saveState(state);
      render();
    };
    root.querySelector('#r-font-inc').onclick = () => {
      fontSize = Math.min(21, fontSize + 1);
      state.prefs.readingFontSize = fontSize;
      saveState(state);
      render();
    };

    root.querySelector('#r-hl-selection').onclick = () => {
      const sel = window.getSelection()?.toString()?.trim();
      if (!sel || sel.length < 3) {
        showToast('Hãy bôi đen một từ hoặc cụm từ trong bài đọc trước.');
        return;
      }
      if (!userHighlights.includes(sel)) userHighlights.push(sel);
      render();
    };
    const clrHl = root.querySelector('#r-hl-clear');
    if (clrHl) clrHl.onclick = () => { userHighlights = []; render(); };

    root.querySelectorAll('[data-sq-pick]').forEach(btn => {
      btn.onclick = () => {
        if (submitted) return;
        const curP = getActiveCollection().reading.passages[passageIdx];
        const sqQ = curP.questions.find(q => q.q === 30 || q.q === 40);
        if (sqQ) {
          answers[sqQ.q] = btn.dataset.sqPick;
          render();
          const el = root.querySelector(`#rq-${sqQ.q}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      };
    });

    root.querySelectorAll('[data-jump]').forEach(btn => {
      btn.onclick = () => {
        const el = root.querySelector(`#rq-${btn.dataset.jump}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    });
    root.querySelectorAll('[data-flag]').forEach(btn => {
      btn.onclick = () => {
        const qn = Number(btn.dataset.flag);
        if (flags.has(qn)) flags.delete(qn); else flags.add(qn);
        render();
      };
    });
    root.querySelectorAll('.opt-btn').forEach(btn => {
      btn.onclick = () => {
        if (submitted) return;
        answers[Number(btn.dataset.q)] = btn.dataset.opt;
        render();
      };
    });

    const tBtn = root.querySelector('#r-timer-toggle');
    if (tBtn) {
      tBtn.onclick = () => {
        if (timerRunning) { stopTimer(); render(); }
        else {
          timerRunning = true;
          timerHandle = setInterval(() => {
            timerSec--;
            if (timerSec <= 0) { stopTimer(); timerSec = 0; showToast('Hết 60 phút phần Reading!'); }
            const b = root.querySelector('.section-header .badge');
            if (b) b.textContent = `Đồng hồ: ${formatTime(timerSec)}`;
          }, 1000);
          render();
        }
      };
    }

    const rBtn = root.querySelector('#r-reset-btn');
    if (rBtn) {
      rBtn.onclick = () => {
        stopTimer(); timerSec = 60 * 60; answers = {}; flags.clear(); submitted = false; userHighlights = []; render();
      };
    }

    const sBtn = root.querySelector('#r-submit-btn');
    if (sBtn) {
      sBtn.onclick = () => {
        submitted = true;
        stopTimer();
        const allQs = getActiveCollection().reading.passages.flatMap(p => p.questions);
        const ok = allQs.filter(q => answers[q.q] === q.answer).length;
        state.stats.readingAttempts.unshift({
          date: new Date().toISOString(),
          testId,
          correct: ok,
          total: 40,
          vstepScore: rawToVstepScore(ok, 40)
        });
        state.stats.readingAttempts = state.stats.readingAttempts.slice(0, 30);

        allQs.forEach(q => {
          const u = answers[q.q] || null;
          const key = `R-${testId}-${q.q}`;
          state.stats.wrongQuestions = state.stats.wrongQuestions.filter(w => w.key !== key);
          if (!state.stats.readingTypeStats[q.type]) state.stats.readingTypeStats[q.type] = { ok: 0, total: 0 };
          state.stats.readingTypeStats[q.type].total++;
          if (u === q.answer) {
            state.stats.readingTypeStats[q.type].ok++;
          } else {
            state.stats.wrongQuestions.unshift({
              key, skill: 'Reading', testId, q: q.q,
              stem: q.stem, userAns: u || 'Bỏ trống', correctAns: `${q.answer}. ${q.options[q.answer]}`
            });
          }
        });
        state.stats.wrongQuestions = state.stats.wrongQuestions.slice(0, 80);
        saveState(state);
        showToast(`Đã chấm Reading Đề ${testId}: ${ok}/40 câu đúng (${rawToVstepScore(ok, 40)}/10)!`);
        render();
      };
    }

    const retryBtn = root.querySelector('#r-retry-btn');
    if (retryBtn) {
      retryBtn.onclick = () => { answers = {}; submitted = false; render(); };
    }
  }

  render();
  return () => stopTimer();
}
