import { escapeHtml, formatTime, rawToVstepScore, saveState, showToast } from './state.js';

export function renderListeningView(root, ctx) {
  const { data, state } = ctx;
  let testId = ctx.params?.testId || 1;
  let partFilter = ctx.params?.part || 1; // 1 | 2 | 3 | 'all'
  let clipKey = 'main';
  let answers = {};
  let flags = new Set();
  let submitted = false;
  let showScript = false;
  let strictMode = false;
  let hasPlayedStrict = false;
  let playbackRate = 1.0;
  let timerSec = 40 * 60;
  let timerRunning = false;
  let timerHandle = null;

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
    timerRunning = false;
  }

  function getTest() {
    return data.collections.find(c => c.id === testId) || data.collections[0];
  }

  function getVisibleQuestions(test) {
    if (partFilter === 'all') return test.listening.questions;
    return test.listening.questions.filter(q => q.part === partFilter);
  }

  function getAudioOptions(test) {
    const a = test.listening.audio;
    if (partFilter === 'all') {
      return [
        { key: 'part1', label: 'Part 1 (Q1–8)', src: a.part1 },
        { key: 'part2', label: 'Part 2 (Q9–20)', src: a.part2 },
        { key: 'part3', label: 'Part 3 (Q21–35)', src: a.part3 }
      ];
    }
    if (partFilter === 1) {
      const list = [{ key: 'main', label: 'File chuẩn Part 1 (Q1–8)', src: a.part1 }];
      if (a.clips?.part1_fast) list.push({ key: 'part1_fast', label: 'Bản ngắn (không hướng dẫn)', src: a.clips.part1_fast });
      return list;
    }
    if (partFilter === 2) {
      const list = [{ key: 'main', label: 'File chuẩn Part 2 (Q9–20)', src: a.part2 }];
      if (a.clips?.p2_c1) {
        list.push(
          { key: 'p2_c1', label: 'Đoạn 1 (Q9–12)', src: a.clips.p2_c1 },
          { key: 'p2_c2', label: 'Đoạn 2 (Q13–16)', src: a.clips.p2_c2 },
          { key: 'p2_c3', label: 'Đoạn 3 (Q17–20)', src: a.clips.p2_c3 }
        );
      }
      return list;
    }
    const list = [{ key: 'main', label: 'File chuẩn Part 3 (Q21–35)', src: a.part3 }];
    if (a.clips?.p3_l1) {
      list.push(
        { key: 'p3_l1', label: 'Bài 1 (Q21–25)', src: a.clips.p3_l1 },
        { key: 'p3_l2', label: 'Bài 2 (Q26–30)', src: a.clips.p3_l2 },
        { key: 'p3_l3', label: 'Bài 3 (Q31–35)', src: a.clips.p3_l3 }
      );
    }
    return list;
  }

  function renderTopAndAudio() {
    const test = getTest();
    const audioOpts = getAudioOptions(test);
    if (!audioOpts.some(o => o.key === clipKey)) clipKey = audioOpts[0].key;
    const currentAudio = audioOpts.find(o => o.key === clipKey) || audioOpts[0];

    const partDesc = {
      1: 'Part 1 (Q1–8): 8 thông báo / hướng dẫn ngắn — mỗi đoạn 1 câu hỏi.',
      2: 'Part 2 (Q9–20): 3 đoạn hội thoại — mỗi đoạn 4 câu hỏi.',
      3: 'Part 3 (Q21–35): 3 bài nói / giảng — mỗi bài 5 câu hỏi.',
      all: 'Full Listening (35 câu • 40 phút): Làm trọn vẹn cả 3 phần.'
    }[partFilter];

    root.querySelector('#l-toolbar-slot').innerHTML = `
      <div class="toolbar-card">
        <div class="pill-group">
          <strong class="small muted">Chọn đề:</strong>
          ${data.collections.map(c => `<button class="pill ${c.id === testId ? 'active' : ''}" data-test="${c.id}" type="button">Đề ${c.id}</button>`).join('')}
        </div>
        <div class="pill-group">
          <strong class="small muted">Phần thi:</strong>
          <button class="pill ${partFilter === 1 ? 'active' : ''}" data-part="1" type="button">Part 1 (1–8)</button>
          <button class="pill ${partFilter === 2 ? 'active' : ''}" data-part="2" type="button">Part 2 (9–20)</button>
          <button class="pill ${partFilter === 3 ? 'active' : ''}" data-part="3" type="button">Part 3 (21–35)</button>
          <button class="pill ${partFilter === 'all' ? 'active' : ''}" data-part="all" type="button">Cả 3 Part (35 câu)</button>
        </div>
      </div>

      <div class="audio-bar">
        <div class="section-header" style="margin-bottom:10px;">
          <div>
            <strong>${escapeHtml(partDesc)}</strong>
            <div class="small muted" style="margin-top:2px;">File âm thanh: <code>${escapeHtml(currentAudio.src.split('/').pop())}</code></div>
          </div>
          <div class="pill-group">
            <label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="l-strict" type="checkbox" ${strictMode ? 'checked' : ''} style="accent-color:var(--green-700);" />
              Chế độ thi thật (chỉ nghe 1 lần)
            </label>
          </div>
        </div>

        ${audioOpts.length > 1 ? `
          <div class="pill-group" style="margin-bottom:10px;">
            <span class="small muted">Chọn đoạn nghe:</span>
            ${audioOpts.map(o => `<button class="pill ${o.key === clipKey ? 'active' : ''}" data-clip="${o.key}" type="button">${escapeHtml(o.label)}</button>`).join('')}
          </div>
        ` : ''}

        <div class="audio-controls-row">
          <audio id="l-audio" controls ${strictMode ? 'controlsList="nodownload noplaybackrate"' : ''} preload="metadata" style="flex:1;min-width:240px;height:40px;" src="./${encodeURI(currentAudio.src)}"></audio>
          ${!strictMode ? `
            <div class="pill-group">
              <span class="small muted">Tốc độ:</span>
              ${[0.85, 1.0, 1.15, 1.25].map(r => `<button class="pill ${playbackRate === r ? 'active' : ''}" data-rate="${r}" type="button">${r}x</button>`).join('')}
            </div>
          ` : '<span class="badge badge-warn">Đang khóa tua &amp; tốc độ (Nghe 1 lần)</span>'}
        </div>
      </div>
    `;

    const audioEl = root.querySelector('#l-audio');
    if (audioEl) {
      audioEl.playbackRate = strictMode ? 1.0 : playbackRate;
      if (strictMode) {
        let maxTime = 0;
        audioEl.addEventListener('play', () => {
          if (hasPlayedStrict && audioEl.currentTime < 1) {
            audioEl.pause();
            showToast('Chế độ thi thật chỉ cho phép nghe 1 lần.');
          }
        });
        audioEl.addEventListener('timeupdate', () => {
          if (!audioEl.seeking && audioEl.currentTime > maxTime) maxTime = audioEl.currentTime;
        });
        audioEl.addEventListener('seeking', () => {
          if (Math.abs(audioEl.currentTime - maxTime) > 1.5) {
            audioEl.currentTime = maxTime;
            showToast('Đang khóa tua trong chế độ nghe 1 lần.');
          }
        });
        audioEl.addEventListener('ended', () => { hasPlayedStrict = true; });
      }
    }

    root.querySelectorAll('[data-test]').forEach(btn => {
      btn.onclick = () => {
        testId = Number(btn.dataset.test);
        clipKey = 'main';
        answers = {};
        flags.clear();
        submitted = false;
        hasPlayedStrict = false;
        renderTopAndAudio();
        renderWorkArea();
      };
    });

    root.querySelectorAll('[data-part]').forEach(btn => {
      btn.onclick = () => {
        partFilter = btn.dataset.part === 'all' ? 'all' : Number(btn.dataset.part);
        clipKey = 'main';
        hasPlayedStrict = false;
        renderTopAndAudio();
        renderWorkArea();
      };
    });

    root.querySelectorAll('[data-clip]').forEach(btn => {
      btn.onclick = () => {
        clipKey = btn.dataset.clip;
        hasPlayedStrict = false;
        renderTopAndAudio();
      };
    });

    root.querySelectorAll('[data-rate]').forEach(btn => {
      btn.onclick = () => {
        playbackRate = Number(btn.dataset.rate);
        if (audioEl) audioEl.playbackRate = playbackRate;
        root.querySelectorAll('[data-rate]').forEach(x => x.classList.toggle('active', Number(x.dataset.rate) === playbackRate));
      };
    });

    const strictCb = root.querySelector('#l-strict');
    if (strictCb) {
      strictCb.onchange = () => {
        strictMode = strictCb.checked;
        hasPlayedStrict = false;
        renderTopAndAudio();
      };
    }
  }

  function renderWorkArea() {
    const test = getTest();
    const visibleQs = getVisibleQuestions(test);
    const correctCount = visibleQs.filter(q => answers[q.q] === q.answer).length;
    const fullCorrectCount = test.listening.questions.filter(q => answers[q.q] === q.answer).length;

    const visibleGroups = [];
    const seenG = new Set();
    visibleQs.forEach(q => {
      if (!seenG.has(q.group)) {
        seenG.add(q.group);
        visibleGroups.push({ group: q.group, part: q.part, qNums: visibleQs.filter(x => x.group === q.group).map(x => x.q) });
      }
    });

    const workSlot = root.querySelector('#l-work-slot');
    const prevLeftScroll = workSlot.querySelector('#l-left-pane')?.scrollTop || 0;
    const prevRightScroll = workSlot.querySelector('#l-questions-pane')?.scrollTop || 0;

    workSlot.innerHTML = `
      <div class="split-pane">
        <div class="pane-scroll" id="l-left-pane">
          <div class="section-header" style="margin-bottom:12px;">
            <h2 style="font-size:17px;">Bảng điều hướng &amp; Tapescript</h2>
            <button id="l-toggle-script" class="btn btn-sm ${showScript ? 'btn-soft' : ''}" type="button">
              ${showScript ? 'Ẩn Transcript' : 'Xem Transcript (Lời thoại)'}
            </button>
          </div>

          <div class="q-palette" style="margin-bottom:16px;">
            ${visibleQs.map(q => {
              let cls = '';
              if (submitted) cls = answers[q.q] === q.answer ? 'correct' : 'wrong';
              else if (answers[q.q]) cls = 'answered';
              if (flags.has(q.q)) cls += ' flagged';
              return `<button class="q-dot ${cls}" data-jump="${q.q}" type="button">${q.q}</button>`;
            }).join('')}
          </div>

          ${submitted ? `
            <div class="card-subtle" style="margin-bottom:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <div>
                  <strong>Kết quả phần này: ${correctCount} / ${visibleQs.length} câu đúng</strong>
                  ${partFilter === 'all' ? `<div class="small muted">Quy đổi VSTEP: <strong style="color:var(--green-700);font-size:16px;">${rawToVstepScore(fullCorrectCount, 35)} / 10</strong></div>` : ''}
                </div>
                <span class="badge badge-blue">${Math.round((correctCount / visibleQs.length) * 100)}%</span>
              </div>
            </div>
          ` : ''}

          ${showScript ? `
            <div>
              <h3 style="font-size:15px;margin:0 0 10px;color:var(--blue-800);">Lời thoại (Tapescript) — Đề ${testId}</h3>
              ${visibleGroups.map(g => {
                const label = g.qNums.length === 1 ? `Câu ${g.qNums[0]}` : `Câu ${g.qNums[0]}–${g.qNums[g.qNums.length - 1]}`;
                const scriptTxt = test.listening.scripts[g.group] || 'Chưa có lời thoại.';
                return `
                  <div style="margin-bottom:12px;">
                    <div class="badge badge-blue" style="margin-bottom:6px;">${label}</div>
                    <div class="transcript-box">${escapeHtml(scriptTxt)}</div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="card-blue">
              <strong style="color:var(--blue-800);">Mẹo làm bài VSTEP Listening:</strong>
              <ul class="small muted" style="margin:8px 0 0;padding-left:18px;">
                <li>Part 1: Đọc nhanh từ khóa ở 4 đáp án (Who, Why, Where, Con số) trước khi đoạn thông báo phát.</li>
                <li>Part 2: Các câu hỏi thường xuất hiện tuần tự theo diễn biến hội thoại giữa Man &amp; Woman.</li>
                <li>Part 3: Tập trung vào mục đích bài giảng, thái độ diễn giả và các ví dụ minh họa.</li>
                <li>Trong phòng thi thật, băng chỉ chạy 1 lần duy nhất và có 5 phút cuối chuyển/kiểm tra đáp án.</li>
              </ul>
            </div>
          `}
        </div>

        <div class="pane-scroll" id="l-questions-pane">
          ${visibleQs.map(q => {
            const picked = answers[q.q];
            const isCorrect = submitted && picked === q.answer;
            return `
              <div class="q-card ${flags.has(q.q) ? 'flagged' : ''}" id="lq-${q.q}">
                <div class="q-head">
                  <span class="badge badge-muted">Câu ${q.q} • Part ${q.part}</span>
                  <div class="pill-group">
                    ${submitted ? (isCorrect ? '<span class="badge">Đúng</span>' : `<span class="badge badge-danger">Đáp án: ${q.answer}</span>`) : ''}
                    <button class="btn btn-xs" data-flag="${q.q}" type="button">${flags.has(q.q) ? 'Bỏ cờ' : 'Đánh dấu'}</button>
                  </div>
                </div>
                <p class="q-stem">${escapeHtml(q.stem)}</p>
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
                    <strong>Giải thích:</strong> ${escapeHtml(q.explainVi)}
                    ${q.evidence ? `<div class="explain-quote">“${escapeHtml(q.evidence)}”</div>` : ''}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}

          <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:12px;">
            ${!submitted
              ? `<button id="l-submit-btn" class="btn btn-primary" type="button">Nộp bài &amp; Chấm điểm (${Object.keys(answers).filter(k => visibleQs.some(q => q.q === Number(k))).length}/${visibleQs.length})</button>`
              : `<button id="l-retry-btn" class="btn btn-soft" type="button">Làm lại phần này</button>`
            }
          </div>
        </div>
      </div>
    `;

    const leftP = workSlot.querySelector('#l-left-pane');
    const rightP = workSlot.querySelector('#l-questions-pane');
    if (leftP) leftP.scrollTop = prevLeftScroll;
    if (rightP) rightP.scrollTop = prevRightScroll;

    workSlot.querySelector('#l-toggle-script').onclick = () => { showScript = !showScript; renderWorkArea(); };
    workSlot.querySelectorAll('[data-jump]').forEach(btn => {
      btn.onclick = () => workSlot.querySelector(`#lq-${btn.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    workSlot.querySelectorAll('[data-flag]').forEach(btn => {
      btn.onclick = () => {
        const qn = Number(btn.dataset.flag);
        if (flags.has(qn)) flags.delete(qn); else flags.add(qn);
        renderWorkArea();
      };
    });
    workSlot.querySelectorAll('.opt-btn').forEach(btn => {
      btn.onclick = () => {
        if (submitted) return;
        answers[Number(btn.dataset.q)] = btn.dataset.opt;
        renderWorkArea();
      };
    });

    const submitBtn = workSlot.querySelector('#l-submit-btn');
    if (submitBtn) {
      submitBtn.onclick = () => {
        submitted = true;
        showScript = true;
        stopTimer();
        const tBtn = root.querySelector('#l-timer-toggle');
        if (tBtn) tBtn.textContent = 'Bấm giờ 40p';
        const vqs = getVisibleQuestions(getTest());
        const ok = vqs.filter(q => answers[q.q] === q.answer).length;
        state.stats.listeningAttempts.unshift({
          date: new Date().toISOString(),
          testId, part: partFilter, correct: ok, total: vqs.length,
          vstepScore: rawToVstepScore(ok, vqs.length)
        });
        state.stats.listeningAttempts = state.stats.listeningAttempts.slice(0, 30);

        vqs.forEach(q => {
          const u = answers[q.q] || null;
          const key = `L-${testId}-${q.q}`;
          state.stats.wrongQuestions = state.stats.wrongQuestions.filter(w => w.key !== key);
          if (u !== q.answer) {
            state.stats.wrongQuestions.unshift({
              key, skill: 'Listening', testId, q: q.q,
              stem: q.stem, userAns: u || 'Bỏ trống', correctAns: `${q.answer}. ${q.options[q.answer]}`
            });
          }
        });
        state.stats.wrongQuestions = state.stats.wrongQuestions.slice(0, 80);
        saveState(state);
        showToast(`Đã chấm Listening: ${ok}/${vqs.length} câu đúng!`);
        renderWorkArea();
      };
    }

    const retryBtn = workSlot.querySelector('#l-retry-btn');
    if (retryBtn) {
      retryBtn.onclick = () => {
        getVisibleQuestions(getTest()).forEach(q => delete answers[q.q]);
        submitted = false;
        showScript = false;
        hasPlayedStrict = false;
        renderWorkArea();
      };
    }
  }

  root.innerHTML = `
    <div class="section-header">
      <div>
        <h1>Luyện Nghe hiểu — VSTEP Listening</h1>
        <p class="muted small" style="margin:4px 0 0;">Đề thi chuẩn 35 câu kèm file nghe gốc, tốc độ tùy chỉnh và Transcript chi tiết.</p>
      </div>
      <div class="pill-group">
        <span id="l-timer-badge" class="badge">Đồng hồ: ${formatTime(timerSec)}</span>
        <button id="l-timer-toggle" class="btn btn-sm" type="button">Bấm giờ 40p</button>
        <button id="l-reset-btn" class="btn btn-sm" type="button">Làm lại</button>
      </div>
    </div>
    <div id="l-toolbar-slot"></div>
    <div id="l-work-slot"></div>
  `;

  root.querySelector('#l-timer-toggle').onclick = () => {
    const btn = root.querySelector('#l-timer-toggle');
    if (timerRunning) {
      stopTimer();
      btn.textContent = 'Bấm giờ 40p';
    } else {
      timerRunning = true;
      btn.textContent = 'Tạm dừng';
      timerHandle = setInterval(() => {
        timerSec--;
        if (timerSec <= 0) {
          stopTimer();
          timerSec = 0;
          btn.textContent = 'Bấm giờ 40p';
          showToast('Hết 40 phút phần Listening!');
        }
        const b = root.querySelector('#l-timer-badge');
        if (b) b.textContent = `Đồng hồ: ${formatTime(timerSec)}`;
      }, 1000);
    }
  };

  root.querySelector('#l-reset-btn').onclick = () => {
    stopTimer();
    timerSec = 40 * 60;
    root.querySelector('#l-timer-badge').textContent = `Đồng hồ: ${formatTime(timerSec)}`;
    root.querySelector('#l-timer-toggle').textContent = 'Bấm giờ 40p';
    answers = {};
    flags.clear();
    submitted = false;
    hasPlayedStrict = false;
    renderTopAndAudio();
    renderWorkArea();
  };

  renderTopAndAudio();
  renderWorkArea();
  return () => stopTimer();
}
