import { analyzeWritingText, calcWritingScore, countWords, escapeHtml, formatTime, saveState, showToast } from './state.js';

export function renderWritingView(root, ctx) {
  const { data, extraData, handbookData, state, navigate } = ctx;
  let mode = 'collections'; // 'collections' | 'extras'
  let testId = ctx.params?.testId || 1;
  let taskKey = 'task1'; // 'task1' | 'task2'
  let extraTab = 'sample'; // 'sample' | 'prompts'
  let extraPromptIdx = 0;
  let showModel = false;
  let showTemplates = false;
  let showAnalysis = false;
  let checkedItems = {};
  let timerSec = 20 * 60;
  let timerRunning = false;
  let timerHandle = null;

  function stopTimer() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
    timerRunning = false;
  }

  function draftStorageKey() {
    if (mode === 'extras') {
      return extraTab === 'sample' ? 'extra-jane' : extraData.writingExtras.extraTask2Prompts[extraPromptIdx].id;
    }
    return `c${testId}-${taskKey}`;
  }

  function getDraft() {
    return state.stats.writingDrafts[draftStorageKey()] || { text: '', selfScore1: 5.5, selfScore2: 5.5, updatedAt: null };
  }

  function saveDraft(text, patch = {}) {
    const k = draftStorageKey();
    const prev = getDraft();
    state.stats.writingDrafts[k] = {
      ...prev,
      text,
      updatedAt: new Date().toISOString(),
      ...patch
    };
    saveState(state);
  }

  function render() {
    if (mode === 'extras') {
      renderExtras();
      return;
    }
    const test = data.collections.find(c => c.id === testId) || data.collections[0];
    const tObj = test.writing[taskKey];
    const minW = tObj.minWords;
    const draft = getDraft();
    const words = countWords(draft.text);
    const analysis = analyzeWritingText(draft.text, minW);

    const d1 = state.stats.writingDrafts[`c${testId}-task1`] || {};
    const d2 = state.stats.writingDrafts[`c${testId}-task2`] || {};
    const t1Score = d1.selfScore ?? 5.5;
    const t2Score = d2.selfScore ?? 5.5;
    const totalW = calcWritingScore(t1Score, t2Score);

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Luyện Viết — VSTEP Writing</h1>
          <p class="muted small" style="margin:4px 0 0;">Task 1: Thư/Email ≥ 120 từ (20p • 1/3 điểm) &amp; Task 2: Bài luận ≥ 250 từ (40p • 2/3 điểm).</p>
        </div>
        <div class="pill-group">
          <span class="badge">Đồng hồ: ${formatTime(timerSec)}</span>
          <button id="w-timer-btn" class="btn btn-sm" type="button">${timerRunning ? 'Tạm dừng' : 'Bắt đầu bấm giờ'}</button>
        </div>
      </div>

      <div class="toolbar-card">
        <div class="pill-group">
          <strong class="small muted">Chọn đề:</strong>
          ${data.collections.map(c => `<button class="pill ${c.id === testId ? 'active' : ''}" data-test="${c.id}" type="button">Đề ${c.id}</button>`).join('')}
          <button class="pill" id="w-go-extras" type="button">Đề mở rộng &amp; Phân tích Band 4</button>
        </div>
        <div class="pill-group">
          <button class="pill ${taskKey === 'task1' ? 'active' : ''}" data-task="task1" type="button">Task 1 — Thư/Email (1/3)</button>
          <button class="pill ${taskKey === 'task2' ? 'active' : ''}" data-task="task2" type="button">Task 2 — Bài luận (2/3)</button>
        </div>
      </div>

      <div class="split-pane">
        <div class="pane-scroll">
          <div class="section-header" style="margin-bottom:10px;">
            <span class="badge">${taskKey === 'task1' ? 'TASK 1 • 20 phút • ≥ 120 từ' : `TASK 2 • 40 phút • ≥ 250 từ • ${escapeHtml(tObj.essayType)}`}</span>
            <div class="pill-group">
              <button id="w-tpl-btn" class="btn btn-xs ${showTemplates ? 'btn-soft' : ''}" type="button">${showTemplates ? 'Ẩn dàn ý mẫu' : 'Khung & Mẫu câu'}</button>
              <button id="w-model-btn" class="btn btn-xs ${showModel ? 'btn-soft' : ''}" type="button">${showModel ? 'Ẩn bài mẫu' : 'Xem bài mẫu'}</button>
            </div>
          </div>

          ${taskKey === 'task1' ? `
            <p style="margin-top:0;"><strong>${escapeHtml(tObj.context)}</strong></p>
            <div class="insert-box" style="font-style:normal;white-space:pre-line;">${escapeHtml(tObj.sourceEmail)}</div>
            <p><em>${escapeHtml(tObj.instruction)}</em></p>
            <div class="card-indigo" style="margin-top:14px;">
              <strong style="font-size:13.5px;color:var(--indigo-800);">Checklist các ý bắt buộc (Task Fulfillment):</strong>
              <div style="margin-top:8px;">
                ${tObj.checklist.map((item, idx) => {
                  const ck = `${testId}-t1-${idx}`;
                  return `
                    <label class="checklist-item">
                      <input type="checkbox" data-ck="${ck}" ${checkedItems[ck] ? 'checked' : ''} />
                      <span>${escapeHtml(item)}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>
          ` : `
            <div class="insert-box" style="font-style:normal;white-space:pre-line;">${escapeHtml(tObj.prompt)}</div>
            <div class="card-amber small">
              <strong style="color:var(--amber-800);">Lưu ý Task 2:</strong> Cần chia rõ <em>Introduction → Body 1 → Body 2 → Conclusion</em>, kèm lý do và ví dụ minh họa cụ thể. Task 2 chiếm <strong>2/3 tổng điểm Writing</strong>!
            </div>
          `}

          ${showTemplates ? `
            <div class="card-indigo" style="margin-top:14px;">
              <strong style="color:var(--indigo-800);">Khung cấu trúc &amp; Mẫu câu (Writing skills.pptx):</strong>
              ${taskKey === 'task1' ? `
                <ul class="small" style="margin:8px 0;padding-left:18px;">
                  ${handbookData.writingGuide.letterStructure.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
                </ul>
                <div class="small"><strong>Mở bài gợi ý:</strong><br/>${handbookData.writingGuide.task1Openers.map(s => `• ${escapeHtml(s)}`).join('<br/>')}</div>
                <div class="small" style="margin-top:6px;"><strong>Kết bài gợi ý:</strong><br/>${handbookData.writingGuide.task1Closers.map(s => `• ${escapeHtml(s)}`).join('<br/>')}</div>
              ` : `
                <ul class="small" style="margin:8px 0;padding-left:18px;">
                  ${handbookData.writingGuide.task2Structure.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
                </ul>
                <div class="small"><strong>Các dạng luận:</strong><br/>${handbookData.writingGuide.essayTypes.map(s => `• ${escapeHtml(s)}`).join('<br/>')}</div>
              `}
            </div>
          ` : ''}

          ${showModel ? `
            <div style="margin-top:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <strong style="color:var(--green-800);">Bài mẫu tham khảo — Đề ${testId} ${taskKey.toUpperCase()}</strong>
                <span class="badge">${tObj.modelWordCount} từ</span>
              </div>
              <div class="model-box">${escapeHtml(tObj.modelAnswer)}</div>
            </div>
          ` : ''}
        </div>

        <div class="pane-scroll">
          <div class="section-header" style="margin-bottom:10px;">
            <div>
              <strong style="font-size:15px;">Bài làm của bạn</strong>
              <div class="small muted">${draft.updatedAt ? `Lưu gần nhất: ${new Date(draft.updatedAt).toLocaleTimeString('vi-VN')}` : 'Chưa lưu bản nháp'}</div>
            </div>
            <span id="w-word-badge" class="badge ${words >= minW ? '' : 'badge-warn'}">${words} / ${minW}+ từ</span>
          </div>

          <textarea id="w-editor" class="writing-textarea" placeholder="${taskKey === 'task1' ? 'Dear ...,\n\nI was very happy to receive your email...' : 'In recent years, ...'}">${escapeHtml(draft.text)}</textarea>

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;">
            <div class="pill-group">
              <button id="w-save-btn" class="btn btn-primary btn-sm" type="button">Lưu bài nháp</button>
              <button id="w-analyze-btn" class="btn btn-soft-indigo btn-sm" type="button">${showAnalysis ? 'Ẩn phân tích' : 'Kiểm tra & Phân tích bài'}</button>
            </div>
            <button id="w-clear-btn" class="btn btn-xs btn-danger-outline" type="button">Xóa trắng</button>
          </div>

          ${showAnalysis ? `
            <div class="card-indigo" style="margin-top:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <strong style="color:var(--indigo-800);">Đánh giá tự động &amp; Mức sẵn sàng 6+:</strong>
                <span class="badge badge-indigo">${escapeHtml(analysis.estTier)}</span>
              </div>
              <div class="meter-track"><div class="meter-fill" style="width:${Math.round((analysis.b2ScorePts / 6) * 100)}%"></div></div>
              <div class="grid-2" style="margin-top:10px;gap:10px;">
                <div class="card" style="padding:12px;">
                  <div class="small muted">Độ dài (Mục tiêu 6+: ≥ ${analysis.target6Words} từ)</div>
                  <strong style="color:${analysis.meets6PlusWords ? 'var(--green-700)' : (analysis.meetsMinWords ? 'var(--text)' : 'var(--warn)')};">
                    ${analysis.words} từ ${analysis.meets6PlusWords ? '(Đạt mức 6+)' : (analysis.meetsMinWords ? `(Đạt tối thiểu ${minW})` : `(Thiếu ${minW - analysis.words} từ)`)}
                  </strong>
                </div>
                <div class="card" style="padding:12px;">
                  <div class="small muted">Bố cục đoạn văn (Organization)</div>
                  <strong>${analysis.paragraphs} đoạn • ${analysis.sentences} câu</strong>
                </div>
                <div class="card" style="padding:12px;">
                  <div class="small muted">Cấu trúc câu phức &amp; Đa dạng từ</div>
                  <strong>${analysis.complexSignals.length} dấu hiệu câu phức • ${analysis.uniqueRatio}% từ mới</strong>
                  <div class="small muted">${analysis.complexSignals.length ? analysis.complexSignals.join(', ') : 'Gợi ý: thêm although, whereas, which, so that...'}</div>
                </div>
                <div class="card" style="padding:12px;">
                  <div class="small muted">Từ nối (${analysis.usedLinkers.length}) &amp; Từ vựng B2 (${analysis.b2VocabHits.length})</div>
                  <div class="small">${analysis.usedLinkers.length ? analysis.usedLinkers.map(w => `<code>${escapeHtml(w)}</code>`).join(', ') : 'Chưa thấy từ nối phổ biến'}</div>
                </div>
              </div>
              <div style="margin-top:10px;text-align:right;">
                <button id="w-jump-clinic" class="btn btn-xs btn-soft-amber" type="button">Mở phòng luyện nâng cấp câu Band 4 → 6+ →</button>
              </div>
            </div>
          ` : ''}

          <div class="card-subtle" style="margin-top:14px;">
            <strong style="font-size:13.5px;color:var(--indigo-800);">Tự chấm &amp; Tính điểm tổng Writing — Đề ${testId}:</strong>
            <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-top:8px;">
              <label class="small">Task 1 (1/3):
                <select id="w-score-1" style="padding:4px 8px;border:1px solid var(--border-strong);border-radius:6px;background:#fff;">
                  ${[0,1,2,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10].map(v => `<option value="${v}" ${v == t1Score ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <label class="small">Task 2 (2/3):
                <select id="w-score-2" style="padding:4px 8px;border:1px solid var(--border-strong);border-radius:6px;background:#fff;">
                  ${[0,1,2,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10].map(v => `<option value="${v}" ${v == t2Score ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <span class="badge badge-indigo">Tổng Writing: ${totalW} / 10</span>
            </div>
          </div>
        </div>
      </div>
    `;

    bindEvents(minW);
  }

  function renderExtras() {
    const sample = extraData.writingExtras.sampleComparison;
    const prompts = extraData.writingExtras.extraTask2Prompts;
    const activeP = prompts[extraPromptIdx];
    const draft = getDraft();
    const minW = extraTab === 'sample' ? 120 : 250;
    const words = countWords(draft.text);

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Writing Mở rộng &amp; Phân tích Bài chấm Band 4</h1>
          <p class="muted small" style="margin:4px 0 0;">Học qua nhận xét thật của giám khảo từ <code>Writing skills.pptx</code> và các đề Task 2 từ <code>Vstep B. May.docx</code>.</p>
        </div>
        <button id="w-back-main" class="btn btn-sm btn-soft" type="button">← Quay lại 5 đề chuẩn</button>
      </div>

      <div class="toolbar-card">
        <div class="pill-group">
          <button class="pill ${extraTab === 'sample' ? 'active' : ''}" id="w-tab-sample" type="button">Phân tích Band 4 vs Bài mẫu (Jane &amp; An)</button>
          <button class="pill ${extraTab === 'prompts' ? 'active' : ''}" id="w-tab-prompts" type="button">Kho đề Task 2 bổ sung (${prompts.length})</button>
        </div>
      </div>

      ${extraTab === 'sample' ? `
        <div class="grid-2">
          <div class="card">
            <span class="badge badge-indigo">Đề bài Task 1 (Writing skills.pptx)</span>
            <div class="insert-box" style="margin-top:10px;font-style:normal;white-space:pre-line;">${escapeHtml(sample.task1Prompt)}</div>
            <h3 style="font-size:15px;margin:14px 0 8px;color:var(--danger);">${escapeHtml(sample.band4Sample.label)}</h3>
            <div class="model-box" style="border-color:var(--danger-border);background:#fffafa;">${escapeHtml(sample.band4Sample.text)}</div>
            <h4 style="font-size:14px;margin:14px 0 8px;">Nhận xét của giám khảo (Rater's Comments):</h4>
            <div class="table-wrap">
            <table class="clean-table">
              <thead><tr><th>Tiêu chí</th><th>Band</th><th>Nhận xét chi tiết</th></tr></thead>
              <tbody>
                ${sample.band4Sample.raterComments.map(r => `
                  <tr><td><strong>${escapeHtml(r.subscale)}</strong></td><td><strong>${r.band}</strong></td><td>${escapeHtml(r.comment)}</td></tr>
                `).join('')}
              </tbody>
            </table>
            </div>
          </div>
          <div class="card">
            <span class="badge">So sánh với bài triển khai ý đầy đủ</span>
            <h3 style="font-size:15px;margin:10px 0 8px;color:var(--green-800);">${escapeHtml(sample.highSample.label)}</h3>
            <div class="model-box">${escapeHtml(sample.highSample.text)}</div>
            <div style="margin-top:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <strong>Tập viết lại đề này:</strong>
                <span id="w-word-badge" class="badge ${words >= 120 ? '' : 'badge-warn'}">${words} / 120+ từ</span>
              </div>
              <textarea id="w-editor" class="writing-textarea" style="min-height:200px;" placeholder="Dear Jane,...">${escapeHtml(draft.text)}</textarea>
              <button id="w-save-btn" class="btn btn-primary btn-sm" style="margin-top:8px;" type="button">Lưu bài luyện</button>
            </div>
          </div>
        </div>
      ` : `
        <div class="toolbar-card">
          <div class="pill-group">
            ${prompts.map((p, i) => `<button class="pill ${i === extraPromptIdx ? 'active' : ''}" data-ep="${i}" type="button">Đề ${i + 1}: ${escapeHtml(p.essayType)}</button>`).join('')}
          </div>
          <span class="badge badge-muted">Nguồn: ${escapeHtml(activeP.source)}</span>
        </div>
        <div class="split-pane">
          <div class="card">
            <span class="badge">Task 2 • ${escapeHtml(activeP.essayType)} • ≥ 250 từ</span>
            <div class="insert-box" style="margin-top:12px;font-style:normal;white-space:pre-line;">${escapeHtml(activeP.prompt)}</div>
            <ul class="small muted" style="padding-left:18px;">
              ${handbookData.writingGuide.task2Structure.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
            </ul>
          </div>
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong>Bài viết của bạn</strong>
              <span id="w-word-badge" class="badge ${words >= 250 ? '' : 'badge-warn'}">${words} / 250+ từ</span>
            </div>
            <textarea id="w-editor" class="writing-textarea" placeholder="Write your essay here...">${escapeHtml(draft.text)}</textarea>
            <button id="w-save-btn" class="btn btn-primary btn-sm" style="margin-top:10px;" type="button">Lưu bài nháp</button>
          </div>
        </div>
      `}
    `;

    root.querySelector('#w-back-main').onclick = () => { mode = 'collections'; render(); };
    root.querySelector('#w-tab-sample').onclick = () => { extraTab = 'sample'; render(); };
    root.querySelector('#w-tab-prompts').onclick = () => { extraTab = 'prompts'; render(); };
    root.querySelectorAll('[data-ep]').forEach(b => { b.onclick = () => { extraPromptIdx = Number(b.dataset.ep); render(); }; });
    bindEditorEvents(minW);
  }

  function bindEditorEvents(minW) {
    const ed = root.querySelector('#w-editor');
    const badge = root.querySelector('#w-word-badge');
    if (ed) {
      ed.addEventListener('input', () => {
        const wc = countWords(ed.value);
        if (badge) {
          badge.textContent = `${wc} / ${minW}+ từ`;
          badge.className = `badge ${wc >= minW ? '' : 'badge-warn'}`;
        }
        saveDraft(ed.value);
      });
    }
    const sBtn = root.querySelector('#w-save-btn');
    if (sBtn && ed) {
      sBtn.onclick = () => { saveDraft(ed.value); showToast('Đã lưu bài viết vào bộ nhớ trình duyệt!'); render(); };
    }
  }

  function bindEvents(minW) {
    root.querySelectorAll('[data-test]').forEach(b => {
      b.onclick = () => { testId = Number(b.dataset.test); showModel = false; showAnalysis = false; render(); };
    });
    root.querySelectorAll('[data-task]').forEach(b => {
      b.onclick = () => {
        taskKey = b.dataset.task;
        stopTimer();
        timerSec = taskKey === 'task1' ? 20 * 60 : 40 * 60;
        showModel = false;
        showAnalysis = false;
        render();
      };
    });
    const goEx = root.querySelector('#w-go-extras');
    if (goEx) goEx.onclick = () => { mode = 'extras'; stopTimer(); render(); };

    root.querySelector('#w-tpl-btn').onclick = () => { showTemplates = !showTemplates; render(); };
    root.querySelector('#w-model-btn').onclick = () => { showModel = !showModel; render(); };
    root.querySelector('#w-analyze-btn').onclick = () => { showAnalysis = !showAnalysis; render(); };
    const jumpClinic = root.querySelector('#w-jump-clinic');
    if (jumpClinic) {
      jumpClinic.onclick = () => navigate('boost6', { tab: 'ws-boost', wTask: taskKey });
    }

    root.querySelectorAll('[data-ck]').forEach(cb => {
      cb.onchange = () => { checkedItems[cb.dataset.ck] = cb.checked; };
    });

    const clrBtn = root.querySelector('#w-clear-btn');
    if (clrBtn) {
      clrBtn.onclick = () => {
        if (confirm('Xóa nội dung bài đang gõ để viết lại từ đầu?')) {
          saveDraft('');
          render();
        }
      };
    }

    const tBtn = root.querySelector('#w-timer-btn');
    if (tBtn) {
      tBtn.onclick = () => {
        if (timerRunning) { stopTimer(); render(); }
        else {
          timerRunning = true;
          timerHandle = setInterval(() => {
            timerSec--;
            if (timerSec <= 0) { stopTimer(); timerSec = 0; showToast(`Hết giờ gợi ý cho ${taskKey.toUpperCase()}!`); }
            const b = root.querySelector('.section-header .badge');
            if (b) b.textContent = `Đồng hồ: ${formatTime(timerSec)}`;
          }, 1000);
          render();
        }
      };
    }

    const s1 = root.querySelector('#w-score-1');
    const s2 = root.querySelector('#w-score-2');
    if (s1) s1.onchange = () => {
      const k = `c${testId}-task1`;
      state.stats.writingDrafts[k] = { ...(state.stats.writingDrafts[k] || { text: '' }), selfScore: Number(s1.value) };
      saveState(state);
      render();
    };
    if (s2) s2.onchange = () => {
      const k = `c${testId}-task2`;
      state.stats.writingDrafts[k] = { ...(state.stats.writingDrafts[k] || { text: '' }), selfScore: Number(s2.value) };
      saveState(state);
      render();
    };

    bindEditorEvents(minW);
  }

  render();
  return () => stopTimer();
}
