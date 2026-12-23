import { MicStudio, drawIdleWave, speakEnglish, stopSpeech } from './audio.js';
import { countWords, escapeHtml, formatTime, saveState, showToast } from './state.js';

export function renderMindmapHtml(mm) {
  const nodes = mm.nodes || [];
  return `
    <div class="mindmap-wrap">
      <div class="mindmap-grid">
        <div class="mm-node mm-top">${escapeHtml(nodes[0] || '')}</div>
        <div class="mm-node mm-left">${escapeHtml(nodes[1] || '')}</div>
        <div class="mm-node mm-center mm-mid">${escapeHtml(mm.center || '')}</div>
        <div class="mm-node mm-right">${escapeHtml(nodes[3] || 'Your own idea')}</div>
        <div class="mm-node mm-bottom">${escapeHtml(nodes[2] || '')}</div>
      </div>
    </div>
  `;
}

export function renderSpeakingView(root, ctx) {
  const { data, extraData, handbookData, boostData, state } = ctx;
  let sourceMode = 'collections'; // 'collections' | 'extras'
  let testId = ctx.params?.testId || 1;
  let partNum = 1; // 1 | 2 | 3
  let extraPart = 1;
  let extraIdx = 0;
  let showIdeas = false;
  let showBand6Model = false;
  let showTemplates = false;

  // Phase timer: Part 1 -> 180s speak; Part 2 -> 60s prep + 180s speak; Part 3 -> 60s prep + 240s speak
  let phase = 'idle'; // 'idle' | 'prep' | 'speak'
  let phaseSec = 0;
  let timerHandle = null;

  const mic = new MicStudio();
  let recordings = []; // { id, part, url, durationStr, transcript, words }
  let liveTranscript = '';
  let recStartTs = 0;

  function stopPhaseTimer() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  }

  function startGuidedTimer() {
    stopPhaseTimer();
    if (partNum === 1) {
      phase = 'speak';
      phaseSec = 3 * 60;
    } else {
      phase = 'prep';
      phaseSec = 60;
    }
    timerHandle = setInterval(() => {
      phaseSec--;
      if (phaseSec <= 0) {
        if (phase === 'prep') {
          phase = 'speak';
          phaseSec = partNum === 2 ? 3 * 60 : 4 * 60;
          showToast('Hết 1 phút chuẩn bị — Bắt đầu nói!');
        } else {
          stopPhaseTimer();
          phase = 'idle';
          phaseSec = 0;
          showToast(`Hoàn thành thời gian Part ${partNum}!`);
        }
      }
      const badge = root.querySelector('#s-phase-badge');
      if (badge) {
        badge.textContent = phase === 'prep'
          ? `1. Chuẩn bị (${formatTime(phaseSec)})`
          : (phase === 'speak' ? `2. Đang nói (${formatTime(phaseSec)})` : 'Sẵn sàng');
      }
    }, 1000);
    render();
  }

  function cleanup() {
    stopPhaseTimer();
    stopSpeech();
    mic.stop();
  }

  function render() {
    const test = data.collections.find(c => c.id === testId) || data.collections[0];
    const sp = test.speaking;
    const savedScore = state.stats.speakingSelfScores[`c${testId}`] ?? 5.5;
    const b6Model = boostData?.speakingModels?.[String(testId)] || null;
    const b6SpeechMap = {};
    let band6Html = '';

    if (sourceMode === 'collections' && b6Model) {
      if (partNum === 1) {
        band6Html = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <strong style="color:var(--amber-800);">Bài nói mẫu Band 6.5–7.0 • Part 1 (Có giải thích &amp; từ nối tự nhiên)</strong>
            <button id="s-b6-stop" class="btn btn-xs" type="button">⏹ Dừng giọng đọc</button>
          </div>
          ${(b6Model.part1 || []).map((t, ti) => `
            <div style="margin-top:8px;">
              <strong class="small" style="color:var(--green-700);">Chủ đề: ${escapeHtml(t.topic)}</strong>
              ${(t.qa || []).map((item, qi) => {
                const key = `p1-${ti}-${qi}`;
                b6SpeechMap[key] = item.a;
                return `
                  <div style="margin-top:6px;padding:8px 10px;background:#fff;border:1px solid var(--border);border-radius:8px;">
                    <div class="small"><strong>Q:</strong> ${escapeHtml(item.q)}</div>
                    <div class="small" style="margin-top:4px;line-height:1.55;"><strong>Mẫu 6.5+:</strong> ${escapeHtml(item.a)}</div>
                    <div class="pill-group" style="margin-top:6px;">
                      <button class="btn btn-xs" data-b6-say="${key}" data-rate="0.85" type="button">🔊 Nghe chậm (0.85x)</button>
                      <button class="btn btn-xs btn-soft" data-b6-say="${key}" data-rate="1.0" type="button">🔊 Nghe chuẩn (1.0x)</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `).join('')}
        `;
      } else if (partNum === 2) {
        b6SpeechMap.p2 = b6Model.part2 || '';
        band6Html = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <strong style="color:var(--amber-800);">Bài nói mẫu Band 6.5–7.0 • Part 2 (Lập luận &amp; phản biện 2 lựa chọn còn lại)</strong>
            <div class="pill-group">
              <button class="btn btn-xs" data-b6-say="p2" data-rate="0.85" type="button">🔊 Nghe 0.85x</button>
              <button class="btn btn-xs btn-soft" data-b6-say="p2" data-rate="1.0" type="button">🔊 Nghe 1.0x</button>
              <button id="s-b6-stop" class="btn btn-xs" type="button">⏹ Dừng</button>
            </div>
          </div>
          <p class="small" style="margin:0;line-height:1.65;white-space:pre-line;">${escapeHtml(b6Model.part2 || '')}</p>
        `;
      } else {
        b6SpeechMap.p3 = b6Model.part3 || '';
        band6Html = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <strong style="color:var(--amber-800);">Bài nói mẫu Band 6.5–7.0 • Part 3 (Triển khai 3 nhánh + Your own idea + Follow-up)</strong>
            <div class="pill-group">
              <button class="btn btn-xs" data-b6-say="p3" data-rate="0.85" type="button">🔊 Nghe 0.85x</button>
              <button class="btn btn-xs btn-soft" data-b6-say="p3" data-rate="1.0" type="button">🔊 Nghe 1.0x</button>
              <button id="s-b6-stop" class="btn btn-xs" type="button">⏹ Dừng</button>
            </div>
          </div>
          <p class="small" style="margin:0 0 10px;line-height:1.65;white-space:pre-line;">${escapeHtml(b6Model.part3 || '')}</p>
          ${(b6Model.followUp || []).length ? `
            <strong class="small" style="color:var(--green-700);">Trả lời mẫu câu hỏi mở rộng (Follow-up Questions):</strong>
            ${(b6Model.followUp || []).map((item, fi) => {
              const key = `fu-${fi}`;
              b6SpeechMap[key] = item.a;
              return `
                <div style="margin-top:6px;padding:8px 10px;background:#fff;border:1px solid var(--border);border-radius:8px;">
                  <div class="small"><strong>Q:</strong> ${escapeHtml(item.q)}</div>
                  <div class="small" style="margin-top:4px;line-height:1.55;"><strong>Mẫu 6.5+:</strong> ${escapeHtml(item.a)}</div>
                  <div class="pill-group" style="margin-top:6px;">
                    <button class="btn btn-xs" data-b6-say="${key}" data-rate="0.85" type="button">🔊 Nghe 0.85x</button>
                    <button class="btn btn-xs btn-soft" data-b6-say="${key}" data-rate="1.0" type="button">🔊 Nghe 1.0x</button>
                  </div>
                </div>
              `;
            }).join('')}
          ` : ''}
        `;
      }
    }

    let promptHtml = '';
    let ideasHtml = '';

    if (sourceMode === 'collections') {
      if (partNum === 1) {
        promptHtml = `
          <span class="badge">Part 1: Social Interaction (3 phút)</span>
          ${sp.part1.map((t, i) => `
            <div style="margin-top:14px;">
              <h3 style="font-size:15.5px;margin:0 0 6px;color:var(--green-800);">Chủ đề ${i + 1}: Let's talk about ${escapeHtml(t.topic)}</h3>
              <ul style="margin:0;padding-left:20px;">
                ${t.questions.map(q => `<li style="margin-bottom:5px;">${escapeHtml(q)}</li>`).join('')}
              </ul>
            </div>
          `).join('')}
        `;
        ideasHtml = sp.part1.map(t => `
          <div style="margin-bottom:10px;">
            <strong>${escapeHtml(t.topic)}:</strong>
            <ul class="small" style="margin:4px 0;padding-left:18px;">
              ${t.ideas.map(id => `<li>${escapeHtml(id)}</li>`).join('')}
            </ul>
          </div>
        `).join('');
      } else if (partNum === 2) {
        promptHtml = `
          <span class="badge">Part 2: Solution Discussion (4 phút: 1p chuẩn bị + 3p nói)</span>
          <div class="insert-box" style="margin-top:12px;font-style:normal;">${escapeHtml(sp.part2.situation)}</div>
          <div class="pill-group" style="margin-top:8px;">
            ${sp.part2.options.map((op, i) => `<span class="badge badge-muted">${i + 1}. ${escapeHtml(op)}</span>`).join('')}
          </div>
        `;
        ideasHtml = sp.part2.ideas.map(it => `
          <div style="margin-bottom:8px;" class="small">
            <strong>• ${escapeHtml(it.option)}:</strong> ${escapeHtml(it.points)}
          </div>
        `).join('');
      } else {
        promptHtml = `
          <span class="badge">Part 3: Topic Development (5 phút: 1p chuẩn bị + 4p nói)</span>
          <p style="margin:12px 0 6px;"><strong>Topic:</strong> ${escapeHtml(sp.part3.topic)}</p>
          ${renderMindmapHtml(sp.part3.mindmap)}
          <strong class="small">Câu hỏi mở rộng (Follow-up questions):</strong>
          <ul style="margin:6px 0 0;padding-left:20px;">
            ${sp.part3.followUp.map(q => `<li style="margin-bottom:4px;">${escapeHtml(q)}</li>`).join('')}
          </ul>
        `;
        ideasHtml = `<ul class="small" style="margin:0;padding-left:18px;">${sp.part3.ideas.map(x => `<li style="margin-bottom:5px;">${escapeHtml(x)}</li>`).join('')}</ul>`;
      }
    } else {
      // Extra Speaking bank
      if (extraPart === 1) {
        const list = extraData.speakingExtras.part1Topics;
        const item = list[extraIdx % list.length];
        promptHtml = `
          <span class="badge">Part 1 Mở rộng • ${escapeHtml(item.topic)}</span>
          <ul style="margin:12px 0 0;padding-left:20px;">
            ${item.questions.map(q => `<li style="margin-bottom:6px;">${escapeHtml(q)}</li>`).join('')}
          </ul>
        `;
        ideasHtml = '<p class="small muted">Áp dụng công thức mở rộng câu: Trả lời trực tiếp + Lý do (Because...) + Ví dụ thực tế.</p>';
      } else if (extraPart === 2) {
        const list = extraData.speakingExtras.part2Situations;
        const item = list[extraIdx % list.length];
        promptHtml = `
          <span class="badge">Part 2 Mở rộng • ${escapeHtml(item.topic)}</span>
          <div class="insert-box" style="margin-top:12px;font-style:normal;">${escapeHtml(item.situation)}</div>
          <div class="pill-group">${item.options.map((op, i) => `<span class="badge badge-muted">${i + 1}. ${escapeHtml(op)}</span>`).join('')}</div>
        `;
        ideasHtml = item.sampleAnswer
          ? `<div class="model-box">${escapeHtml(item.sampleAnswer)}</div>`
          : '<p class="small muted">Chọn phương án nhiều ý nhất, nêu 2 ưu điểm và so sánh nhược điểm của 2 phương án còn lại.</p>';
      } else {
        const list = extraData.speakingExtras.part3Topics;
        const item = list[extraIdx % list.length];
        promptHtml = `
          <span class="badge">Part 3 Mở rộng</span>
          <p style="margin:12px 0 6px;"><strong>Topic:</strong> ${escapeHtml(item.topic)}</p>
          ${renderMindmapHtml(item.mindmap)}
          <ul style="margin:6px 0 0;padding-left:20px;">
            ${item.followUp.map(q => `<li style="margin-bottom:4px;">${escapeHtml(q)}</li>`).join('')}
          </ul>
        `;
        ideasHtml = '<p class="small muted">Giới thiệu chủ đề → Lần lượt trình bày 3 ý cho sẵn + 1 ý của bạn kèm ví dụ → Kết luận.</p>';
      }
    }

    const activeGuide = handbookData.speakingGuide.parts[(sourceMode === 'collections' ? partNum : extraPart) - 1];

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Luyện Nói — VSTEP Speaking Studio</h1>
          <p class="muted small" style="margin:4px 0 0;">Tổng thời gian 12 phút (Part 1: 3p • Part 2: 4p • Part 3: 5p). Ghi âm, xem phổ âm thanh và nghe lại bài nói.</p>
        </div>
        <div class="pill-group">
          <span id="s-phase-badge" class="badge">
            ${phase === 'prep' ? `1. Chuẩn bị (${formatTime(phaseSec)})` : (phase === 'speak' ? `2. Đang nói (${formatTime(phaseSec)})` : 'Sẵn sàng')}
          </span>
          <button id="s-start-timer" class="btn btn-sm btn-soft" type="button">${phase === 'idle' ? 'Bắt đầu bấm giờ chuẩn' : 'Dừng đồng hồ'}</button>
        </div>
      </div>

      <div class="toolbar-card">
        <div class="pill-group">
          <strong class="small muted">Nguồn:</strong>
          ${data.collections.map(c => `<button class="pill ${sourceMode === 'collections' && c.id === testId ? 'active' : ''}" data-test="${c.id}" type="button">Đề ${c.id}</button>`).join('')}
          <button class="pill ${sourceMode === 'extras' ? 'active' : ''}" id="s-go-extras" type="button">Kho chủ đề mở rộng</button>
        </div>
        <div class="pill-group">
          ${[1, 2, 3].map(p => `<button class="pill ${(sourceMode === 'collections' ? partNum : extraPart) === p ? 'active' : ''}" data-part="${p}" type="button">Part ${p}</button>`).join('')}
        </div>
      </div>

      ${sourceMode === 'extras' ? `
        <div class="toolbar-card">
          <div class="pill-group">
            ${(extraPart === 1 ? extraData.speakingExtras.part1Topics : (extraPart === 2 ? extraData.speakingExtras.part2Situations : extraData.speakingExtras.part3Topics)).map((it, idx) => `
              <button class="pill ${idx === extraIdx ? 'active' : ''}" data-exidx="${idx}" type="button">${escapeHtml(it.topic.split('(')[0].slice(0, 28))}</button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="split-pane">
        <div class="pane-scroll">
          ${promptHtml}

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
            <button id="s-ideas-btn" class="btn btn-sm ${showIdeas ? 'btn-soft' : ''}" type="button">${showIdeas ? 'Ẩn gợi ý ý tưởng' : 'Xem gợi ý & Bài mẫu'}</button>
            ${sourceMode === 'collections' && b6Model ? `<button id="s-b6-btn" class="btn btn-sm ${showBand6Model ? 'btn-amber' : 'btn-soft-amber'}" type="button">${showBand6Model ? 'Ẩn Bài mẫu 6.5+' : 'Bài mẫu 6.5+ (Có âm thanh)'}</button>` : ''}
            <button id="s-tpl-btn" class="btn btn-sm ${showTemplates ? 'btn-indigo' : 'btn-soft-indigo'}" type="button">${showTemplates ? 'Ẩn Useful Language' : 'Khung Useful Language'}</button>
          </div>

          ${showIdeas ? `<div class="card-subtle" style="margin-top:12px;">${ideasHtml}</div>` : ''}
          ${sourceMode === 'collections' && showBand6Model && b6Model ? `<div class="card-amber" style="margin-top:12px;border-left:3.5px solid var(--amber-600);">${band6Html}</div>` : ''}
          ${showTemplates ? `
            <div class="card-subtle" style="margin-top:12px;">
              <strong style="color:var(--green-800);">${escapeHtml(activeGuide.part)}</strong>
              <ul class="small" style="margin:6px 0;padding-left:18px;">
                ${activeGuide.usefulPhrases.map(p => `<li>${escapeHtml(p)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}
        </div>

        <div class="pane-scroll">
          <h2 style="font-size:17px;margin:0 0 10px;">Phòng thu Micro &amp; Phổ âm thanh</h2>
          <p class="small muted" style="margin:0 0 12px;">Nhấn nút Micro để ghi âm bài nói của bạn. Trong phòng thi thật, thí sinh không bấm chuột/gõ phím khi đang ghi âm.</p>

          <div class="visualizer-box">
            <button id="s-mic-btn" class="mic-circle ${mic.isRecording ? 'recording' : ''}" type="button" title="${mic.isRecording ? 'Dừng ghi âm' : 'Bắt đầu ghi âm'}">
              ${mic.isRecording ? '■' : '🎙'}
            </button>
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <strong style="font-size:13.5px;color:${mic.isRecording ? 'var(--green-700)' : 'var(--muted)'};">
                  ${mic.isRecording ? 'Đang thu âm trực tiếp...' : 'Nhấn biểu tượng Micro để bắt đầu nói'}
                </strong>
                <span class="small muted">${mic.isRecording ? 'Đang nghe' : 'Sẵn sàng'}</span>
              </div>
              <canvas id="s-wave" class="waveform" width="460" height="64"></canvas>
            </div>
          </div>

          <div style="margin-top:12px;">
            <strong class="small muted">Ghi chú nháp nhanh (trong 1 phút chuẩn bị):</strong>
            <textarea id="s-notes" class="writing-textarea" style="min-height:90px;margin-top:6px;" placeholder="Gạch nhanh 3 từ khóa chính, 2 ưu điểm, 1 ví dụ..."></textarea>
          </div>

          <div id="s-live-wrap" class="card-subtle" style="margin-top:12px;display:${liveTranscript ? 'block' : 'none'};">
            <strong class="small" style="color:var(--green-800);">Nhận diện giọng nói trực tiếp (Speech-to-Text):</strong>
            <p id="s-live-text" class="small" style="margin:6px 0 0;">${escapeHtml(liveTranscript)}</p>
          </div>

          <div style="margin-top:14px;">
            <strong style="font-size:14.5px;">Bản ghi âm của bạn (${recordings.length})</strong>
            ${recordings.length === 0 ? '<p class="small muted" style="margin:6px 0;">Chưa có bản ghi nào trong phiên này.</p>' : `
              <div style="display:grid;gap:10px;margin-top:8px;">
                ${recordings.map((rec, i) => `
                  <div class="card" style="padding:12px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                      <span class="badge">Bản thu #${recordings.length - i} • Part ${rec.part} • ${rec.durationStr}</span>
                      <a class="btn btn-xs" href="${rec.url}" download="vstep-speaking-p${rec.part}.webm">Tải về</a>
                    </div>
                    <audio controls src="${rec.url}" style="width:100%;height:36px;"></audio>
                    ${rec.transcript ? `<div class="small muted" style="margin-top:6px;"><strong>Transcript (${rec.words} từ):</strong> ${escapeHtml(rec.transcript)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            `}
          </div>

          <div class="card-subtle" style="margin-top:16px;">
            <strong style="font-size:13.5px;color:var(--green-800);">5 Tiêu chí chấm Speaking B1 &amp; Tự chấm:</strong>
            <ul class="small muted" style="margin:6px 0 10px;padding-left:18px;">
              ${handbookData.speakingGuide.criteria.map(c => `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.b1)}</li>`).join('')}
            </ul>
            <label class="small">Điểm Speaking tự đánh giá (Đề ${testId}):
              <select id="s-self-score" style="padding:4px 8px;border:1px solid var(--border-strong);border-radius:6px;background:#fff;margin-left:6px;">
                ${[0,1,2,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10].map(v => `<option value="${v}" ${v == savedScore ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </label>
          </div>
        </div>
      </div>
    `;

    const canvas = root.querySelector('#s-wave');
    if (canvas && !mic.isRecording) drawIdleWave(canvas);

    root.querySelectorAll('[data-test]').forEach(b => {
      b.onclick = () => { stopSpeech(); sourceMode = 'collections'; testId = Number(b.dataset.test); showIdeas = false; render(); };
    });
    const exBtn = root.querySelector('#s-go-extras');
    if (exBtn) exBtn.onclick = () => { stopSpeech(); sourceMode = 'extras'; extraIdx = 0; showIdeas = false; render(); };

    root.querySelectorAll('[data-part]').forEach(b => {
      b.onclick = () => {
        stopSpeech();
        const p = Number(b.dataset.part);
        if (sourceMode === 'collections') partNum = p;
        else { extraPart = p; extraIdx = 0; }
        stopPhaseTimer();
        phase = 'idle';
        showIdeas = false;
        render();
      };
    });

    root.querySelectorAll('[data-exidx]').forEach(b => {
      b.onclick = () => { extraIdx = Number(b.dataset.exidx); showIdeas = false; render(); };
    });

    root.querySelector('#s-ideas-btn').onclick = () => { showIdeas = !showIdeas; render(); };
    const b6Btn = root.querySelector('#s-b6-btn');
    if (b6Btn) b6Btn.onclick = () => { if (showBand6Model) stopSpeech(); showBand6Model = !showBand6Model; render(); };
    root.querySelectorAll('[data-b6-say]').forEach(btn => {
      btn.onclick = () => {
        const text = b6SpeechMap[btn.dataset.b6Say];
        if (text) speakEnglish(text, Number(btn.dataset.rate) || 0.95);
      };
    });
    const b6Stop = root.querySelector('#s-b6-stop');
    if (b6Stop) b6Stop.onclick = () => stopSpeech();
    root.querySelector('#s-tpl-btn').onclick = () => { showTemplates = !showTemplates; render(); };

    root.querySelector('#s-start-timer').onclick = () => {
      if (phase === 'idle') startGuidedTimer();
      else { stopPhaseTimer(); phase = 'idle'; render(); }
    };

    const micBtn = root.querySelector('#s-mic-btn');
    micBtn.onclick = async () => {
      if (mic.isRecording) {
        mic.stop();
        micBtn.classList.remove('recording');
      } else {
        try {
          liveTranscript = '';
          recStartTs = Date.now();
          await mic.start(
            root.querySelector('#s-wave'),
            (txt) => {
              liveTranscript = txt;
              const wrap = root.querySelector('#s-live-wrap');
              const p = root.querySelector('#s-live-text');
              if (wrap && p && txt) { wrap.style.display = 'block'; p.textContent = txt; }
            },
            (url, _blob, finalTxt) => {
              const dur = Math.max(1, Math.round((Date.now() - recStartTs) / 1000));
              recordings.unshift({
                id: Date.now(),
                part: sourceMode === 'collections' ? partNum : extraPart,
                url,
                durationStr: formatTime(dur),
                transcript: finalTxt,
                words: countWords(finalTxt)
              });
              liveTranscript = finalTxt;
              showToast('Đã lưu bản ghi âm bài nói!');
              render();
            }
          );
          render();
        } catch (err) {
          showToast(err.message || 'Không thể truy cập Micro. Hãy cấp quyền Micro trên trình duyệt.');
        }
      }
    };

    const sc = root.querySelector('#s-self-score');
    if (sc) {
      sc.onchange = () => {
        state.stats.speakingSelfScores[`c${testId}`] = Number(sc.value);
        saveState(state);
        showToast('Đã lưu điểm tự đánh giá Speaking.');
      };
    }
  }

  render();
  return cleanup;
}
