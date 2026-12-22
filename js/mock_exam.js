import { MicStudio, drawIdleWave, playTestTone } from './audio.js';
import { formatPassageHtml } from './reading.js';
import { renderMindmapHtml } from './speaking.js';
import {
  calcOverallScore,
  calcWritingScore,
  countWords,
  escapeHtml,
  formatTime,
  getCefrBand,
  rawToVstepScore,
  saveState,
  showToast
} from './state.js';

const SKILL_META = {
  listening: { label: 'Nghe hiểu', duration: 40 * 60 },
  reading: { label: 'Đọc hiểu', duration: 60 * 60 },
  writing: { label: 'Viết', duration: 60 * 60 },
  speaking: { label: 'Nói', duration: 12 * 60 }
};

export function renderMockExamView(root, ctx) {
  const { data, state, setExamMode, navigate } = ctx;
  let stage = 'lobby'; // 'lobby' | 'running' | 'result'
  let testId = ctx.params?.testId || 1;
  let selectedSkills = ['listening', 'reading', 'writing', 'speaking'];
  let strictAudio = true;
  let wantFullscreen = false;

  // Device check state
  let headphoneTested = false;
  let headphoneOk = false;
  let micTested = false;
  let micOk = false;
  let micTestUrl = '';
  let agreedRules = false;

  // Running exam state
  let activeSkillIdx = 0;
  let skillTimeLeft = 0;
  let skillTimer = null;
  let isDirty = false;

  // Exam data collected
  let lPart = 1;
  let lAnswers = {};
  let lPlayedParts = new Set();

  let rPassageIdx = 0;
  let rAnswers = {};

  let wTaskKey = 'task1';
  let wTexts = { task1: '', task2: '' };

  let sPart = 1; // 1 | 2 | 3
  let sPhase = 'idle'; // 'idle' | 'prep' | 'speak'
  let sPhaseSec = 0;
  let sTimer = null;
  let sRecordings = {}; // { 1: url, 2: url, 3: url }

  // Result self-scores
  let selfW1 = 5.5;
  let selfW2 = 5.5;
  let selfS = 5.5;
  let resultSaved = false;

  const mic = new MicStudio();

  function getTest() {
    return data.collections.find(c => c.id === testId) || data.collections[0];
  }

  function stopAllTimers() {
    if (skillTimer) { clearInterval(skillTimer); skillTimer = null; }
    if (sTimer) { clearInterval(sTimer); sTimer = null; }
    mic.stop();
  }

  function cleanup() {
    stopAllTimers();
    setExamMode(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }

  function enterSkill(idx) {
    stopAllTimers();
    activeSkillIdx = idx;
    const sk = selectedSkills[idx];
    skillTimeLeft = SKILL_META[sk].duration;
    isDirty = false;

    skillTimer = setInterval(() => {
      skillTimeLeft--;
      if (skillTimeLeft <= 0) {
        skillTimeLeft = 0;
        clearInterval(skillTimer);
        skillTimer = null;
        showToast(`Hết thời gian phần ${SKILL_META[sk].label}!`);
        advanceSkillOrFinish(true);
        return;
      }
      updateTimerDom(sk);
    }, 1000);

    if (sk === 'speaking') {
      sPart = 1;
      startSpeakingPart(1);
    } else {
      render();
    }
  }

  function updateTimerDom(sk) {
    const clock = root.querySelector('#mock-clock');
    const fill = root.querySelector('#mock-progress-fill');
    if (clock) clock.textContent = formatTime(skillTimeLeft);
    if (fill) {
      const pct = Math.max(0, Math.min(100, (skillTimeLeft / SKILL_META[sk].duration) * 100));
      fill.style.width = `${pct}%`;
      fill.classList.toggle('urgent', skillTimeLeft <= 120);
    }
  }

  function startSpeakingPart(part) {
    if (sTimer) { clearInterval(sTimer); sTimer = null; }
    mic.stop();
    sPart = part;
    if (part === 1) {
      sPhase = 'speak';
      sPhaseSec = 3 * 60;
      beginSpeakingRec(1);
    } else {
      sPhase = 'prep';
      sPhaseSec = 60;
    }
    sTimer = setInterval(() => {
      sPhaseSec--;
      if (sPhaseSec <= 0) {
        if (sPhase === 'prep') {
          sPhase = 'speak';
          sPhaseSec = part === 2 ? 3 * 60 : 4 * 60;
          showToast(`Hết 1 phút chuẩn bị Part ${part} — Bắt đầu ghi âm!`);
          beginSpeakingRec(part);
          render();
        } else {
          mic.stop();
          if (part < 3) {
            startSpeakingPart(part + 1);
          } else {
            clearInterval(sTimer);
            sTimer = null;
            sPhase = 'idle';
            showToast('Hoàn thành cả 3 phần Speaking! Hãy nhấn Nộp bài.');
            render();
          }
        }
      } else {
        const spClock = root.querySelector('#mock-sp-clock');
        if (spClock) {
          spClock.textContent = `${sPhase === 'prep' ? '1. Chuẩn bị' : '2. Nói & Ghi âm'}: ${formatTime(sPhaseSec)}`;
        }
      }
    }, 1000);
    render();
  }

  async function beginSpeakingRec(part) {
    try {
      await mic.start(
        root.querySelector('#mock-sp-wave'),
        null,
        (url) => {
          sRecordings[part] = url;
        }
      );
    } catch {
      // Micro optional if unavailable or denied
    }
  }

  function advanceSkillOrFinish(auto = false) {
    if (!auto) {
      const sk = selectedSkills[activeSkillIdx];
      const hasNext = activeSkillIdx < selectedSkills.length - 1;
      const msg = hasNext
        ? `Chuyển sang kỹ năng tiếp theo (${SKILL_META[selectedSkills[activeSkillIdx + 1]].label})? Sau khi chuyển sẽ không quay lại phần ${SKILL_META[sk].label}.`
        : 'Xác nhận Nộp bài thi và xem kết quả tổng hợp?';
      if (!confirm(msg)) return;
    }
    mic.stop();
    if (activeSkillIdx < selectedSkills.length - 1) {
      enterSkill(activeSkillIdx + 1);
    } else {
      stopAllTimers();
      stage = 'result';
      setExamMode(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      saveMockResultIfNew();
      render();
    }
  }

  function computeScores() {
    const test = getTest();
    const lOk = test.listening.questions.filter(q => lAnswers[q.q] === q.answer).length;
    const rAll = test.reading.passages.flatMap(p => p.questions);
    const rOk = rAll.filter(q => rAnswers[q.q] === q.answer).length;

    const lScore = selectedSkills.includes('listening') ? rawToVstepScore(lOk, 35) : null;
    const rScore = selectedSkills.includes('reading') ? rawToVstepScore(rOk, 40) : null;
    const wScore = selectedSkills.includes('writing') ? calcWritingScore(selfW1, selfW2) : null;
    const sScore = selectedSkills.includes('speaking') ? Number(selfS) : null;

    const present = [lScore, rScore, wScore, sScore].filter(x => x !== null);
    const overall = present.length === 4
      ? calcOverallScore(lScore, rScore, wScore, sScore)
      : (present.length ? Math.round((present.reduce((a, b) => a + b, 0) / present.length) * 2) / 2 : 0);

    return { lOk, rOk, lScore, rScore, wScore, sScore, overall, cefr: getCefrBand(overall) };
  }

  function saveMockResultIfNew() {
    if (resultSaved) return;
    resultSaved = true;
    const sc = computeScores();
    state.stats.mockExams.unshift({
      id: Date.now(),
      date: new Date().toISOString(),
      testId,
      skills: [...selectedSkills],
      lScore: sc.lScore,
      rScore: sc.rScore,
      wScore: sc.wScore,
      sScore: sc.sScore,
      overall: sc.overall
    });
    state.stats.mockExams = state.stats.mockExams.slice(0, 20);
    saveState(state);
  }

  function render() {
    if (stage === 'lobby') renderLobby();
    else if (stage === 'running') renderExamRoom();
    else renderResult();
  }

  function renderLobby() {
    setExamMode(false);
    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Phòng thi thử VSTEP B1 Trực tuyến</h1>
          <p class="muted small" style="margin:4px 0 0;">Mô phỏng đầy đủ quy trình chuẩn bị &amp; làm bài thi 4 kỹ năng theo <em>Hướng dẫn thí sinh</em>.</p>
        </div>
        <span class="badge">Ngưỡng đạt B1: 4.0 – 5.5 / 10</span>
      </div>

      <div class="grid-2">
        <div class="card">
          <h2 style="font-size:17px;margin:0 0 12px;">1. Thông tin thí sinh &amp; Chọn đề thi</h2>
          <div class="grid-2" style="gap:10px;margin-bottom:14px;">
            <label class="small">
              <strong>Họ và tên thí sinh:</strong>
              <input id="m-name" type="text" value="${escapeHtml(state.profile.name)}" style="width:100%;margin-top:4px;padding:8px 10px;border:1px solid var(--border-strong);border-radius:8px;" />
            </label>
            <label class="small">
              <strong>Số báo danh (SBD):</strong>
              <input id="m-sbd" type="text" value="${escapeHtml(state.profile.sbd)}" style="width:100%;margin-top:4px;padding:8px 10px;border:1px solid var(--border-strong);border-radius:8px;" />
            </label>
          </div>

          <div style="margin-bottom:14px;">
            <strong class="small">Chọn Bộ đề thi:</strong>
            <div class="pill-group" style="margin-top:6px;">
              ${data.collections.map(c => `<button class="pill ${c.id === testId ? 'active' : ''}" data-mtest="${c.id}" type="button">Đề số ${c.id}</button>`).join('')}
            </div>
          </div>

          <div style="margin-bottom:14px;">
            <strong class="small">Chọn hình thức thi:</strong>
            <div class="pill-group" style="margin-top:6px;">
              <button class="pill ${selectedSkills.length === 4 ? 'active' : ''}" id="m-mode-full" type="button">Thi đủ 4 kỹ năng (172 phút)</button>
              <button class="pill ${selectedSkills.length < 4 ? 'active' : ''}" id="m-mode-custom" type="button">Tùy chọn kỹ năng</button>
            </div>
            <div class="pill-group" style="margin-top:8px;">
              ${['listening', 'reading', 'writing', 'speaking'].map(sk => `
                <label class="small" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border:1px solid var(--border);border-radius:8px;cursor:pointer;">
                  <input type="checkbox" data-mskill="${sk}" ${selectedSkills.includes(sk) ? 'checked' : ''} style="accent-color:var(--green-700);" />
                  ${SKILL_META[sk].label} (${SKILL_META[sk].duration / 60}p)
                </label>
              `).join('')}
            </div>
          </div>

          <div class="card-subtle small">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;">
              <input id="m-strict-audio" type="checkbox" ${strictAudio ? 'checked' : ''} style="accent-color:var(--green-700);" />
              <span>Khóa tua lùi audio Listening (nghe 1 lần đúng chuẩn phòng thi)</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input id="m-fullscreen" type="checkbox" ${wantFullscreen ? 'checked' : ''} style="accent-color:var(--green-700);" />
              <span>Phóng to toàn màn hình (Fullscreen) khi vào thi</span>
            </label>
          </div>
        </div>

        <div class="card">
          <h2 style="font-size:17px;margin:0 0 12px;">2. Kiểm tra Thiết bị (Tai nghe &amp; Micro)</h2>
          <p class="small muted" style="margin:0 0 12px;">Theo quy định, thí sinh cần kiểm tra loa/tai nghe và micro trước khi bấm "Nhận đề".</p>

          <div class="card-subtle" style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <strong>a. Kiểm tra Tai nghe / Loa</strong>
              ${headphoneOk ? '<span class="badge">Đã xác nhận nghe rõ</span>' : '<span class="badge badge-muted">Chưa xác nhận</span>'}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <button id="m-test-hp" class="btn btn-sm btn-soft" type="button">🔊 Phát âm thanh mẫu</button>
              ${headphoneTested ? `
                <button id="m-hp-ok" class="btn btn-sm ${headphoneOk ? 'btn-primary' : ''}" type="button">✓ Nghe rõ</button>
                <button id="m-hp-fail" class="btn btn-sm btn-danger-outline" type="button">✕ Không nghe thấy</button>
              ` : ''}
            </div>
          </div>

          <div class="card-subtle" style="margin-bottom:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
              <strong>b. Kiểm tra Thiết bị ghi âm (Micro)</strong>
              ${micOk ? '<span class="badge">Micro hoạt động tốt</span>' : '<span class="badge badge-muted">Chưa xác nhận</span>'}
            </div>
            <div class="visualizer-box" style="padding:10px;">
              <button id="m-test-mic" class="mic-circle ${mic.isRecording ? 'recording' : ''}" style="width:46px;height:46px;font-size:18px;" type="button">${mic.isRecording ? '■' : '🎙'}</button>
              <canvas id="m-test-wave" class="waveform" width="320" height="48" style="height:48px;"></canvas>
            </div>
            ${micTestUrl ? `<audio controls src="${micTestUrl}" style="width:100%;height:34px;margin-top:8px;"></audio>` : ''}
            ${micTested ? `
              <div style="display:flex;gap:8px;margin-top:8px;">
                <button id="m-mic-ok" class="btn btn-sm ${micOk ? 'btn-primary' : ''}" type="button">✓ Nghe rõ giọng thu</button>
                <button id="m-mic-fail" class="btn btn-sm btn-danger-outline" type="button">✕ Lỗi Micro</button>
              </div>
            ` : ''}
          </div>

          <div style="border-top:1px solid var(--border);padding-top:12px;">
            <label class="checklist-item">
              <input id="m-agree" type="checkbox" ${agreedRules ? 'checked' : ''} />
              <span>Tôi đã đọc và chấp nhận các điều khoản phòng thi (tự bấm Lưu bài, không thoát trang khi đang làm bài, tự bấm Nộp bài khi kết thúc).</span>
            </label>
            <button id="m-start-btn" class="btn btn-primary" style="width:100%;margin-top:10px;padding:12px;" ${agreedRules && selectedSkills.length ? '' : 'disabled'} type="button">
              Nhận đề &amp; Bắt đầu thi thử (${selectedSkills.length} kỹ năng)
            </button>
          </div>
        </div>
      </div>
    `;

    drawIdleWave(root.querySelector('#m-test-wave'));

    root.querySelector('#m-name').oninput = (e) => { state.profile.name = e.target.value; saveState(state); };
    root.querySelector('#m-sbd').oninput = (e) => { state.profile.sbd = e.target.value; saveState(state); };
    root.querySelectorAll('[data-mtest]').forEach(b => { b.onclick = () => { testId = Number(b.dataset.mtest); render(); }; });
    root.querySelector('#m-mode-full').onclick = () => { selectedSkills = ['listening', 'reading', 'writing', 'speaking']; render(); };
    root.querySelector('#m-mode-custom').onclick = () => { showToast('Tick chọn các kỹ năng bạn muốn thi bên dưới.'); };

    root.querySelectorAll('[data-mskill]').forEach(cb => {
      cb.onchange = () => {
        const order = ['listening', 'reading', 'writing', 'speaking'];
        const chosen = Array.from(root.querySelectorAll('[data-mskill]:checked')).map(x => x.dataset.mskill);
        selectedSkills = order.filter(s => chosen.includes(s));
        render();
      };
    });

    root.querySelector('#m-strict-audio').onchange = (e) => { strictAudio = e.target.checked; };
    root.querySelector('#m-fullscreen').onchange = (e) => { wantFullscreen = e.target.checked; };

    root.querySelector('#m-test-hp').onclick = () => {
      playTestTone();
      headphoneTested = true;
      render();
    };
    const hpOkBtn = root.querySelector('#m-hp-ok');
    if (hpOkBtn) hpOkBtn.onclick = () => { headphoneOk = true; render(); };
    const hpFailBtn = root.querySelector('#m-hp-fail');
    if (hpFailBtn) hpFailBtn.onclick = () => { headphoneOk = false; showToast('Hãy kiểm tra lại cổng cắm loa / tai nghe và âm lượng thiết bị.'); render(); };

    root.querySelector('#m-test-mic').onclick = async () => {
      if (mic.isRecording) {
        mic.stop();
      } else {
        try {
          await mic.start(root.querySelector('#m-test-wave'), null, (url) => {
            micTestUrl = url;
            micTested = true;
            render();
          });
          setTimeout(() => { if (mic.isRecording) mic.stop(); }, 3500);
          render();
        } catch (err) {
          showToast(err.message || 'Không mở được Micro.');
        }
      }
    };
    const micOkBtn = root.querySelector('#m-mic-ok');
    if (micOkBtn) micOkBtn.onclick = () => { micOk = true; render(); };
    const micFailBtn = root.querySelector('#m-mic-fail');
    if (micFailBtn) micFailBtn.onclick = () => { micOk = false; showToast('Hãy cấp quyền Micro hoặc kiểm tra giắc cắm.'); render(); };

    root.querySelector('#m-agree').onchange = (e) => { agreedRules = e.target.checked; render(); };

    root.querySelector('#m-start-btn').onclick = () => {
      if (mic.isRecording) mic.stop();
      lAnswers = {};
      lPlayedParts.clear();
      rAnswers = {};
      wTexts = { task1: '', task2: '' };
      sRecordings = {};
      resultSaved = false;
      lPart = 1;
      rPassageIdx = 0;
      wTaskKey = 'task1';
      stage = 'running';
      setExamMode(true);
      if (wantFullscreen && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
      enterSkill(0);
    };
  }

  function renderExamRoom() {
    const test = getTest();
    const sk = selectedSkills[activeSkillIdx];
    const pct = Math.max(0, Math.min(100, (skillTimeLeft / SKILL_META[sk].duration) * 100));

    let bodyHtml = '';
    let partControlsHtml = '';
    let answeredLabel = '';

    if (sk === 'listening') {
      const pQs = test.listening.questions.filter(q => q.part === lPart);
      const totalAns = test.listening.questions.filter(q => lAnswers[q.q]).length;
      answeredLabel = `Đã trả lời: ${totalAns}/35`;
      partControlsHtml = [1, 2, 3].map(p => `<button class="pill ${lPart === p ? 'active' : ''}" data-lpart="${p}" type="button">Part ${p}</button>`).join('');
      const audioSrc = test.listening.audio[`part${lPart}`];
      bodyHtml = `
        <div class="audio-bar">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
            <strong>Listening Part ${lPart} ${lPart === 1 ? '(Q1–8)' : (lPart === 2 ? '(Q9–20)' : '(Q21–35)')}</strong>
            <span class="small muted">${strictAudio ? 'Chế độ thi thật: mỗi Part chỉ nghe 1 lần' : 'Nghe tự do'}</span>
          </div>
          <audio id="mock-audio" controls ${strictAudio ? 'controlsList="nodownload noplaybackrate"' : ''} src="./${encodeURI(audioSrc)}" style="width:100%;height:40px;"></audio>
        </div>
        <div class="split-pane">
          <div class="pane-scroll">
            <h3 style="margin:0 0 10px;font-size:16px;">Bảng câu hỏi (1–35)</h3>
            <div class="q-palette">
              ${test.listening.questions.map(q => `<button class="q-dot ${lAnswers[q.q] ? 'answered' : ''}" data-ljump="${q.q}" data-lpart-ref="${q.part}" type="button">${q.q}</button>`).join('')}
            </div>
          </div>
          <div class="pane-scroll">
            ${pQs.map(q => `
              <div class="q-card" id="mlq-${q.q}">
                <p class="q-stem">Question ${q.q}: ${escapeHtml(q.stem)}</p>
                <div class="options-list">
                  ${['A', 'B', 'C', 'D'].map(letter => `
                    <button class="opt-btn ${lAnswers[q.q] === letter ? 'selected' : ''}" data-lq="${q.q}" data-opt="${letter}" type="button">
                      <span class="opt-letter">${letter}</span>
                      <span>${escapeHtml(q.options[letter] || '')}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    } else if (sk === 'reading') {
      const passage = test.reading.passages[rPassageIdx];
      const allQs = test.reading.passages.flatMap(p => p.questions);
      const totalAns = allQs.filter(q => rAnswers[q.q]).length;
      answeredLabel = `Đã trả lời: ${totalAns}/40`;
      partControlsHtml = [0, 1, 2, 3].map(idx => `<button class="pill ${rPassageIdx === idx ? 'active' : ''}" data-rp="${idx}" type="button">Bài ${idx + 1}</button>`).join('');
      const sqQ = passage.questions.find(q => q.q === 30 || q.q === 40);
      bodyHtml = `
        <div class="split-pane">
          <div class="pane-scroll">
            <span class="badge">PASSAGE ${passage.p}</span>
            <h2 style="font-size:18px;margin:8px 0 12px;">${escapeHtml(passage.title)}</h2>
            <div class="passage-text">
              ${formatPassageHtml(passage.paragraphs, passage.highlightedSentence, sqQ ? rAnswers[sqQ.q] : null)}
            </div>
          </div>
          <div class="pane-scroll">
            <div class="q-palette" style="margin-bottom:12px;">
              ${passage.questions.map(q => `<button class="q-dot ${rAnswers[q.q] ? 'answered' : ''}" data-rjump="${q.q}" type="button">${q.q}</button>`).join('')}
            </div>
            ${passage.questions.map(q => `
              <div class="q-card" id="mrq-${q.q}">
                <p class="q-stem">${q.q}. ${escapeHtml(q.stem)}</p>
                ${q.insertSentence ? `<div class="insert-box">${escapeHtml(q.insertSentence)}</div>` : ''}
                <div class="options-list">
                  ${['A', 'B', 'C', 'D'].map(letter => `
                    <button class="opt-btn ${rAnswers[q.q] === letter ? 'selected' : ''}" data-rq="${q.q}" data-opt="${letter}" type="button">
                      <span class="opt-letter">${letter}</span>
                      <span>${escapeHtml(q.options[letter] || '')}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    } else if (sk === 'writing') {
      const tObj = test.writing[wTaskKey];
      const wc = countWords(wTexts[wTaskKey]);
      answeredLabel = `Task 1: ${countWords(wTexts.task1)} từ • Task 2: ${countWords(wTexts.task2)} từ`;
      partControlsHtml = `
        <button class="pill ${wTaskKey === 'task1' ? 'active' : ''}" data-wt="task1" type="button">Task 1 (120+ từ)</button>
        <button class="pill ${wTaskKey === 'task2' ? 'active' : ''}" data-wt="task2" type="button">Task 2 (250+ từ)</button>
      `;
      bodyHtml = `
        <div class="split-pane">
          <div class="pane-scroll">
            <span class="badge">${wTaskKey === 'task1' ? 'TASK 1 • 20 phút • ≥ 120 từ' : 'TASK 2 • 40 phút • ≥ 250 từ'}</span>
            ${wTaskKey === 'task1' ? `
              <p style="margin-top:12px;"><strong>${escapeHtml(tObj.context)}</strong></p>
              <div class="insert-box" style="font-style:normal;white-space:pre-line;">${escapeHtml(tObj.sourceEmail)}</div>
              <p><em>${escapeHtml(tObj.instruction)}</em></p>
            ` : `
              <div class="insert-box" style="margin-top:12px;font-style:normal;white-space:pre-line;">${escapeHtml(tObj.prompt)}</div>
            `}
          </div>
          <div class="pane-scroll">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong>Bài viết ${wTaskKey.toUpperCase()}</strong>
              <span id="mock-wc" class="badge ${wc >= tObj.minWords ? '' : 'badge-warn'}">${wc} / ${tObj.minWords}+ từ</span>
            </div>
            <textarea id="mock-w-ed" class="writing-textarea" placeholder="Nhập bài viết của bạn...">${escapeHtml(wTexts[wTaskKey])}</textarea>
          </div>
        </div>
      `;
    } else {
      // Speaking
      const sp = test.speaking;
      answeredLabel = `Part ${sPart} / 3`;
      partControlsHtml = [1, 2, 3].map(p => `<button class="pill ${sPart === p ? 'active' : ''}" data-sp="${p}" type="button">Part ${p}</button>`).join('');
      let spPrompt = '';
      if (sPart === 1) {
        spPrompt = sp.part1.map((t, i) => `
          <h3 style="font-size:15px;margin:10px 0 6px;color:var(--green-800);">Topic ${i + 1}: ${escapeHtml(t.topic)}</h3>
          <ul>${t.questions.map(q => `<li>${escapeHtml(q)}</li>`).join('')}</ul>
        `).join('');
      } else if (sPart === 2) {
        spPrompt = `
          <div class="insert-box" style="font-style:normal;">${escapeHtml(sp.part2.situation)}</div>
          <div class="pill-group">${sp.part2.options.map((o, i) => `<span class="badge badge-muted">${i + 1}. ${escapeHtml(o)}</span>`).join('')}</div>
        `;
      } else {
        spPrompt = `
          <p><strong>Topic:</strong> ${escapeHtml(sp.part3.topic)}</p>
          ${renderMindmapHtml(sp.part3.mindmap)}
          <ul>${sp.part3.followUp.map(q => `<li>${escapeHtml(q)}</li>`).join('')}</ul>
        `;
      }
      bodyHtml = `
        <div class="split-pane">
          <div class="pane-scroll">
            <span class="badge">SPEAKING PART ${sPart}</span>
            ${spPrompt}
          </div>
          <div class="pane-scroll">
            <div class="card-subtle" style="margin-bottom:14px;">
              <strong id="mock-sp-clock" style="font-size:18px;color:var(--green-800);">
                ${sPhase === 'prep' ? `1. Chuẩn bị: ${formatTime(sPhaseSec)}` : (sPhase === 'speak' ? `2. Nói & Ghi âm: ${formatTime(sPhaseSec)}` : 'Hoàn thành')}
              </strong>
              <p class="small muted" style="margin:6px 0 0;">Lưu ý phòng thi thật: không gõ bàn phím hay nhấn chuột trong lúc nói.</p>
            </div>
            <div class="visualizer-box">
              <div class="mic-circle ${mic.isRecording ? 'recording' : ''}">🎙</div>
              <div style="flex:1;">
                <div class="small" style="margin-bottom:6px;"><strong>${mic.isRecording ? 'Micro đang ghi âm...' : (sPhase === 'prep' ? 'Đang chuẩn bị ý (chưa bật Micro)' : 'Micro tạm dừng')}</strong></div>
                <canvas id="mock-sp-wave" class="waveform" width="420" height="64"></canvas>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    root.innerHTML = `
      <div class="exam-shell">
        <div class="exam-topbar">
          <div>
            <strong>${escapeHtml(state.profile.name)}</strong>
            <span class="small muted" style="margin-left:8px;">SBD: ${escapeHtml(state.profile.sbd)} • Đề ${testId}</span>
          </div>
          <div class="exam-timer-bar">
            <strong class="small">${SKILL_META[sk].label}</strong>
            <div class="exam-progress-track">
              <div id="mock-progress-fill" class="exam-progress-fill ${skillTimeLeft <= 120 ? 'urgent' : ''}" style="width:${pct}%"></div>
            </div>
            <span id="mock-clock" class="exam-timer-clock">${formatTime(skillTimeLeft)}</span>
          </div>
          <button id="mock-exit-btn" class="btn btn-sm btn-danger-outline" type="button">Nộp bài sớm</button>
        </div>

        <div class="exam-body">${bodyHtml}</div>

        <div class="exam-bottombar">
          <div class="pill-group">
            ${selectedSkills.map((s, i) => `
              <span class="skill-step-pill ${i === activeSkillIdx ? 'current' : (i < activeSkillIdx ? 'done' : '')}">
                ${i + 1}. ${SKILL_META[s].label}
              </span>
            `).join('')}
          </div>
          <div class="pill-group">
            ${partControlsHtml}
            <span class="badge badge-muted">${answeredLabel}</span>
          </div>
          <div class="pill-group">
            <button id="mock-save-btn" class="btn btn-sm ${isDirty ? 'save-btn-dirty' : 'save-btn-saved'}" type="button">
              ${isDirty ? 'Lưu bài' : 'Đã lưu'}
            </button>
            <button id="mock-next-btn" class="btn btn-primary btn-sm" type="button">
              ${activeSkillIdx < selectedSkills.length - 1 ? 'Tiếp tục →' : 'Nộp bài thi'}
            </button>
          </div>
        </div>
      </div>
    `;

    // Bind active skill interactions
    if (sk === 'listening') {
      const aud = root.querySelector('#mock-audio');
      if (aud && strictAudio) {
        let maxT = 0;
        aud.addEventListener('play', () => {
          if (lPlayedParts.has(lPart) && aud.currentTime < 1) {
            aud.pause();
            showToast(`Part ${lPart} chỉ được nghe 1 lần.`);
          }
        });
        aud.addEventListener('timeupdate', () => { if (!aud.seeking && aud.currentTime > maxT) maxT = aud.currentTime; });
        aud.addEventListener('seeking', () => { if (Math.abs(aud.currentTime - maxT) > 1.5) aud.currentTime = maxT; });
        aud.addEventListener('ended', () => { lPlayedParts.add(lPart); });
      }
      root.querySelectorAll('[data-lpart]').forEach(b => { b.onclick = () => { lPart = Number(b.dataset.lpart); render(); }; });
      root.querySelectorAll('[data-ljump]').forEach(b => {
        b.onclick = () => {
          lPart = Number(b.dataset.lpartRef);
          render();
          setTimeout(() => root.querySelector(`#mlq-${b.dataset.ljump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 20);
        };
      });
      root.querySelectorAll('[data-lq]').forEach(b => {
        b.onclick = () => {
          const qn = Number(b.dataset.lq);
          const opt = b.dataset.opt;
          lAnswers[qn] = opt;
          isDirty = true;
          // Update classes in-place so #mock-audio playback is never interrupted!
          const card = root.querySelector(`#mlq-${qn}`);
          card?.querySelectorAll('.opt-btn').forEach(btn => btn.classList.toggle('selected', btn.dataset.opt === opt));
          root.querySelector(`.q-dot[data-ljump="${qn}"]`)?.classList.add('answered');
          const totalAns = test.listening.questions.filter(q => lAnswers[q.q]).length;
          const ansBadge = root.querySelector('.exam-bottombar .badge-muted');
          if (ansBadge) ansBadge.textContent = `Đã trả lời: ${totalAns}/35`;
          const sv = root.querySelector('#mock-save-btn');
          if (sv) { sv.className = 'btn btn-sm save-btn-dirty'; sv.textContent = 'Lưu bài'; }
        };
      });
    } else if (sk === 'reading') {
      root.querySelectorAll('[data-rp]').forEach(b => { b.onclick = () => { rPassageIdx = Number(b.dataset.rp); render(); }; });
      root.querySelectorAll('[data-rjump]').forEach(b => {
        b.onclick = () => root.querySelector(`#mrq-${b.dataset.rjump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      root.querySelectorAll('[data-rq]').forEach(b => {
        b.onclick = () => { rAnswers[Number(b.dataset.rq)] = b.dataset.opt; isDirty = true; render(); };
      });
      root.querySelectorAll('[data-sq-pick]').forEach(b => {
        b.onclick = () => {
          const sqQ = test.reading.passages[rPassageIdx].questions.find(q => q.q === 30 || q.q === 40);
          if (sqQ) { rAnswers[sqQ.q] = b.dataset.sqPick; isDirty = true; render(); }
        };
      });
    } else if (sk === 'writing') {
      root.querySelectorAll('[data-wt]').forEach(b => { b.onclick = () => { wTaskKey = b.dataset.wt; render(); }; });
      const ed = root.querySelector('#mock-w-ed');
      if (ed) {
        ed.oninput = () => {
          wTexts[wTaskKey] = ed.value;
          isDirty = true;
          const wc = countWords(ed.value);
          const badge = root.querySelector('#mock-wc');
          const minW = test.writing[wTaskKey].minWords;
          if (badge) {
            badge.textContent = `${wc} / ${minW}+ từ`;
            badge.className = `badge ${wc >= minW ? '' : 'badge-warn'}`;
          }
          const sv = root.querySelector('#mock-save-btn');
          if (sv) { sv.className = 'btn btn-sm save-btn-dirty'; sv.textContent = 'Lưu bài'; }
        };
      }
    } else {
      const wave = root.querySelector('#mock-sp-wave');
      if (wave && !mic.isRecording) drawIdleWave(wave);
      root.querySelectorAll('[data-sp]').forEach(b => {
        b.onclick = () => { startSpeakingPart(Number(b.dataset.sp)); };
      });
    }

    root.querySelector('#mock-save-btn').onclick = () => {
      isDirty = false;
      showToast('Đã lưu trạng thái bài làm!');
      const sv = root.querySelector('#mock-save-btn');
      if (sv) {
        sv.className = 'btn btn-sm save-btn-saved';
        sv.textContent = 'Đã lưu';
      }
    };
    root.querySelector('#mock-next-btn').onclick = () => advanceSkillOrFinish(false);
    root.querySelector('#mock-exit-btn').onclick = () => {
      if (confirm('Bạn muốn kết thúc và nộp bài thi thử ngay bây giờ?')) {
        stopAllTimers();
        stage = 'result';
        setExamMode(false);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        saveMockResultIfNew();
        render();
      }
    };
  }

  function renderResult() {
    const test = getTest();
    const sc = computeScores();
    const rAll = test.reading.passages.flatMap(p => p.questions);

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Phiếu Kết quả Thi thử — Đề ${testId}</h1>
          <p class="muted small" style="margin:4px 0 0;">Thí sinh: <strong>${escapeHtml(state.profile.name)}</strong> (${escapeHtml(state.profile.sbd)})</p>
        </div>
        <div class="pill-group">
          <button id="mr-retake" class="btn btn-soft" type="button">Thi lại đề khác</button>
          <button id="mr-home" class="btn btn-primary" type="button">Về Tổng quan</button>
        </div>
      </div>

      <div class="hero-card" style="grid-template-columns:1.2fr 1fr;">
        <div>
          <span class="badge">${escapeHtml(sc.cefr.label)}</span>
          <h1 style="font-size:34px;margin:10px 0;">Tổng điểm dự kiến: ${sc.overall} / 10</h1>
          <p class="muted" style="margin:0;">Điểm VSTEP được tính bằng trung bình cộng 4 kỹ năng, làm tròn đến 0.5 (ngưỡng B1 là 4.0 – 5.5).</p>
        </div>
        <div class="grid-2" style="gap:10px;">
          <div class="card" style="padding:12px;">
            <div class="small muted">Listening</div>
            <div class="stat-value" style="font-size:22px;">${sc.lScore !== null ? `${sc.lScore}/10` : '—'}</div>
            <div class="small muted">${sc.lScore !== null ? `${sc.lOk}/35 đúng` : 'Chưa thi'}</div>
          </div>
          <div class="card" style="padding:12px;">
            <div class="small muted">Reading</div>
            <div class="stat-value" style="font-size:22px;">${sc.rScore !== null ? `${sc.rScore}/10` : '—'}</div>
            <div class="small muted">${sc.rScore !== null ? `${sc.rOk}/40 đúng` : 'Chưa thi'}</div>
          </div>
          <div class="card" style="padding:12px;">
            <div class="small muted">Writing</div>
            <div class="stat-value" style="font-size:22px;">${sc.wScore !== null ? `${sc.wScore}/10` : '—'}</div>
            <div class="small muted">${sc.wScore !== null ? '(T1 + T2×2)/3' : 'Chưa thi'}</div>
          </div>
          <div class="card" style="padding:12px;">
            <div class="small muted">Speaking</div>
            <div class="stat-value" style="font-size:22px;">${sc.sScore !== null ? `${sc.sScore}/10` : '—'}</div>
            <div class="small muted">${sc.sScore !== null ? 'Tự đánh giá' : 'Chưa thi'}</div>
          </div>
        </div>
      </div>

      ${selectedSkills.includes('writing') ? `
        <div class="card" style="margin-bottom:18px;">
          <h2 style="font-size:17px;margin:0 0 12px;">Đối chiếu &amp; Chấm điểm Writing</h2>
          <div class="pill-group" style="margin-bottom:12px;">
            <label class="small">Tự chấm Task 1:
              <select id="mr-sw1" style="padding:4px 8px;border:1px solid var(--border-strong);border-radius:6px;">
                ${[0,2,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,10].map(v => `<option value="${v}" ${v == selfW1 ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </label>
            <label class="small">Tự chấm Task 2:
              <select id="mr-sw2" style="padding:4px 8px;border:1px solid var(--border-strong);border-radius:6px;">
                ${[0,2,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,10].map(v => `<option value="${v}" ${v == selfW2 ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="grid-2">
            <div>
              <strong class="small">Bài Task 1 của bạn (${countWords(wTexts.task1)} từ):</strong>
              <div class="model-box" style="margin:6px 0 12px;">${escapeHtml(wTexts.task1 || '(Chưa viết)')}</div>
              <strong class="small">Bài mẫu Task 1 (${test.writing.task1.modelWordCount} từ):</strong>
              <div class="model-box" style="margin-top:6px;">${escapeHtml(test.writing.task1.modelAnswer)}</div>
            </div>
            <div>
              <strong class="small">Bài Task 2 của bạn (${countWords(wTexts.task2)} từ):</strong>
              <div class="model-box" style="margin:6px 0 12px;">${escapeHtml(wTexts.task2 || '(Chưa viết)')}</div>
              <strong class="small">Bài mẫu Task 2 (${test.writing.task2.modelWordCount} từ):</strong>
              <div class="model-box" style="margin-top:6px;">${escapeHtml(test.writing.task2.modelAnswer)}</div>
            </div>
          </div>
        </div>
      ` : ''}

      ${selectedSkills.includes('speaking') ? `
        <div class="card" style="margin-bottom:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
            <h2 style="font-size:17px;margin:0;">Nghe lại bài Speaking &amp; Tự đánh giá</h2>
            <label class="small">Điểm Speaking:
              <select id="mr-ss" style="padding:4px 8px;border:1px solid var(--border-strong);border-radius:6px;">
                ${[0,2,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,10].map(v => `<option value="${v}" ${v == selfS ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="grid-3">
            ${[1, 2, 3].map(p => `
              <div class="card-subtle">
                <strong>Part ${p}</strong>
                ${sRecordings[p] ? `<audio controls src="${sRecordings[p]}" style="width:100%;height:36px;margin-top:8px;"></audio>` : '<p class="small muted">Không có bản ghi âm.</p>'}
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${selectedSkills.includes('listening') || selectedSkills.includes('reading') ? `
        <div class="card">
          <h2 style="font-size:17px;margin:0 0 12px;">Bảng đáp án chi tiết</h2>
          <div class="grid-2">
            ${selectedSkills.includes('listening') ? `
              <div>
                <strong>Listening (${sc.lOk}/35 đúng)</strong>
                <div class="q-palette" style="margin-top:8px;">
                  ${test.listening.questions.map(q => {
                    const ok = lAnswers[q.q] === q.answer;
                    return `<span class="q-dot ${ok ? 'correct' : 'wrong'}" title="Bạn: ${lAnswers[q.q] || '-'} | Đúng: ${q.answer}">${q.q}:${q.answer}</span>`;
                  }).join('')}
                </div>
              </div>
            ` : ''}
            ${selectedSkills.includes('reading') ? `
              <div>
                <strong>Reading (${sc.rOk}/40 đúng)</strong>
                <div class="q-palette" style="margin-top:8px;">
                  ${rAll.map(q => {
                    const ok = rAnswers[q.q] === q.answer;
                    return `<span class="q-dot ${ok ? 'correct' : 'wrong'}" title="Bạn: ${rAnswers[q.q] || '-'} | Đúng: ${q.answer}">${q.q}:${q.answer}</span>`;
                  }).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      ` : ''}
    `;

    root.querySelector('#mr-retake').onclick = () => { stage = 'lobby'; render(); };
    root.querySelector('#mr-home').onclick = () => navigate('home');

    const updateLatestMock = () => {
      const latest = computeScores();
      if (state.stats.mockExams[0]) {
        state.stats.mockExams[0].wScore = latest.wScore;
        state.stats.mockExams[0].sScore = latest.sScore;
        state.stats.mockExams[0].overall = latest.overall;
        saveState(state);
      }
      render();
    };
    const sw1 = root.querySelector('#mr-sw1');
    const sw2 = root.querySelector('#mr-sw2');
    const ss = root.querySelector('#mr-ss');
    if (sw1) sw1.onchange = () => { selfW1 = Number(sw1.value); updateLatestMock(); };
    if (sw2) sw2.onchange = () => { selfW2 = Number(sw2.value); updateLatestMock(); };
    if (ss) ss.onchange = () => { selfS = Number(ss.value); updateLatestMock(); };
  }

  render();
  return cleanup;
}
