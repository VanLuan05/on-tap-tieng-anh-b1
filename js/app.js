import { stopSpeech } from './audio.js';
import { renderBoost6View } from './boost6plus.js';
import { renderHandbookView } from './handbook.js';
import { renderListeningView } from './listening.js';
import { renderMockExamView } from './mock_exam.js';
import { renderReadingView } from './reading.js';
import { renderSpeakingView } from './speaking.js';
import {
  calcOverallScore,
  calcWritingScore,
  escapeHtml,
  getCefrBand,
  loadState,
  rawToVstepScore,
  saveState,
  showToast
} from './state.js';
import { renderWritingView } from './writing.js';

const mainEl = document.getElementById('app-main');
const headerEl = document.getElementById('app-header');
const navEl = document.getElementById('main-nav');
const mobileBtn = document.getElementById('mobile-menu-btn');

let appData = null;
let extraData = null;
let handbookData = null;
let boostData = null;
let state = loadState();
let currentCleanup = null;
let currentRoute = 'home';

function setExamMode(enabled) {
  if (enabled) {
    headerEl.style.display = 'none';
    mainEl.classList.add('exam-fullscreen-mode');
  } else {
    headerEl.style.display = '';
    mainEl.classList.remove('exam-fullscreen-mode');
  }
}

function updateNavActive(route) {
  navEl.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === route);
  });
}

function navigate(route, params = {}) {
  if (currentCleanup) {
    try { currentCleanup(); } catch {}
    currentCleanup = null;
  }
  stopSpeech();
  setExamMode(false);
  currentRoute = route;
  updateNavActive(route);
  navEl.classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'instant' });

  const ctx = { data: appData, extraData, handbookData, boostData, state, params, navigate, setExamMode };

  if (route === 'home') currentCleanup = renderHomeView(mainEl, ctx);
  else if (route === 'listening') currentCleanup = renderListeningView(mainEl, ctx);
  else if (route === 'reading') currentCleanup = renderReadingView(mainEl, ctx);
  else if (route === 'writing') currentCleanup = renderWritingView(mainEl, ctx);
  else if (route === 'speaking') currentCleanup = renderSpeakingView(mainEl, ctx);
  else if (route === 'boost6') currentCleanup = renderBoost6View(mainEl, ctx);
  else if (route === 'mock') currentCleanup = renderMockExamView(mainEl, ctx);
  else if (route === 'handbook') currentCleanup = renderHandbookView(mainEl, ctx);
}

function renderHomeView(root, ctx) {
  const { data, state, boostData } = ctx;

  // Countdown calculation
  let daysLeftText = 'Chưa đặt ngày thi';
  if (state.profile.examDate) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(state.profile.examDate + 'T00:00:00');
    const diff = Math.ceil((target - today) / (1000 * 60 * 60 * 24));
    daysLeftText = diff > 0 ? `${diff} ngày nữa` : (diff === 0 ? 'Hôm nay là ngày thi!' : 'Đã qua ngày thi');
  }

  // Recent average scores for calculator initial values
  const lastL = state.stats.listeningAttempts[0]?.vstepScore ?? 5.0;
  const lastR = state.stats.readingAttempts[0]?.vstepScore ?? 5.5;
  const lastMock = state.stats.mockExams[0];
  let simL = state.stats.listeningAttempts[0]?.correct ?? 18;
  let simR = state.stats.readingAttempts[0]?.correct ?? 22;
  let simW1 = 5.0;
  let simW2 = 5.0;
  let simS = 5.0;

  const wrongCount = state.stats.wrongQuestions.length;
  const draftCount = Object.values(state.stats.writingDrafts).filter(d => (d?.text || '').trim().length > 0).length;
  const targetScore = state.profile.targetScore || 6.5;
  const masteredVocabCount = (state.stats.masteredVocab || []).length;
  const totalVocabCount = boostData?.vocabCards?.length || 76;
  const dictationDoneCount = Object.keys(state.stats.dictationScores || {}).length;
  const dictationTotalCount = boostData?.dictationClips?.length || 12;

  function calcSim() {
    const l = rawToVstepScore(simL, 35);
    const r = rawToVstepScore(simR, 40);
    const w = calcWritingScore(simW1, simW2);
    const s = Number(simS);
    const overall = calcOverallScore(l, r, w, s);
    return { l, r, w, s, overall, band: getCefrBand(overall) };
  }

  const sim = calcSim();

  root.innerHTML = `
    <section class="hero-card">
      <div>
        <span class="badge badge-blue">Chuẩn VSTEP 6 bậc • Ngưỡng đạt B1: 4.0 – 5.5</span>
        <h1>Hệ thống Ôn luyện &amp; Thi thử Tiếng Anh B1</h1>
        <p class="muted" style="margin:0;">
          Đầy đủ 5 bộ đề chuẩn 4 kỹ năng (175 câu Nghe kèm audio gốc &amp; transcript, 200 câu Đọc hiểu, 10 đề Viết kèm bài mẫu, 15 phần Nói có ghi âm &amp; sơ đồ tư duy) cùng phòng thi thử chuẩn quy chế.
        </p>
        <div class="hero-actions">
          <button id="h-start-mock" class="btn btn-primary" type="button">Vào Phòng thi thử ngay →</button>
          <button id="h-open-boost6" class="btn btn-soft-amber" type="button">Luyện mục tiêu 6+ (B2)</button>
          <button id="h-open-handbook" class="btn btn-soft-blue" type="button">Xem Quy chế &amp; Chiến thuật</button>
        </div>
      </div>

      <div class="countdown-panel">
        <div class="small muted"><strong>Đếm ngược ngày thi VSTEP</strong></div>
        <div id="h-days-left" class="countdown-days">${escapeHtml(daysLeftText)}</div>
        <label class="small muted" style="display:block;margin-top:8px;">
          Chọn ngày thi dự kiến:
          <input id="h-exam-date" type="date" value="${escapeHtml(state.profile.examDate)}" style="width:100%;margin-top:5px;padding:7px 10px;border:1px solid var(--border-strong);border-radius:8px;background:#fff;" />
        </label>
        <div class="small muted" style="margin-top:10px;">
          Đã làm: <strong>${state.stats.listeningAttempts.length}</strong> lượt Nghe •
          <strong>${state.stats.readingAttempts.length}</strong> lượt Đọc •
          <strong>${draftCount}</strong> bài Viết
        </div>
      </div>
    </section>

    <section class="grid-4" style="margin-bottom:22px;">
      <div class="card skill-card skill-card--blue">
        <div>
          <div class="skill-icon">L</div>
          <h3 style="margin:10px 0 4px;font-size:16px;color:var(--blue-800);">Nghe hiểu (Listening)</h3>
          <p class="small muted" style="margin:0;">5 đề × 35 câu • Audio MP3 gốc • Transcript • Khóa tua chế độ thi.</p>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="small muted">Gần nhất: <strong>${lastL}/10</strong></span>
          <button class="btn btn-sm btn-soft-blue" data-go="listening" type="button">Luyện Nghe</button>
        </div>
      </div>

      <div class="card skill-card skill-card--green">
        <div>
          <div class="skill-icon">R</div>
          <h3 style="margin:10px 0 4px;font-size:16px;color:var(--green-800);">Đọc hiểu (Reading)</h3>
          <p class="small muted" style="margin:0;">5 đề × 40 câu + 5 bài đọc thêm • Tô sáng câu hỏi • 6 dạng bài.</p>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="small muted">Gần nhất: <strong>${lastR}/10</strong></span>
          <button class="btn btn-sm btn-soft" data-go="reading" type="button">Luyện Đọc</button>
        </div>
      </div>

      <div class="card skill-card skill-card--indigo">
        <div>
          <div class="skill-icon">W</div>
          <h3 style="margin:10px 0 4px;font-size:16px;color:var(--indigo-800);">Viết (Writing)</h3>
          <p class="small muted" style="margin:0;">Task 1 &amp; Task 2 • Đếm từ &amp; phân tích từ nối • Bài mẫu Band 4–cao.</p>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="small muted">Đã lưu: <strong>${draftCount}</strong> bài</span>
          <button class="btn btn-sm btn-soft-indigo" data-go="writing" type="button">Luyện Viết</button>
        </div>
      </div>

      <div class="card skill-card skill-card--amber">
        <div>
          <div class="skill-icon">S</div>
          <h3 style="margin:10px 0 4px;font-size:16px;color:var(--amber-800);">Nói (Speaking)</h3>
          <p class="small muted" style="margin:0;">Part 1–2–3 • Sơ đồ tư duy • Ghi âm Micro &amp; nghe lại • Gợi ý ý tưởng.</p>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="small muted">14+ chủ đề</span>
          <button class="btn btn-sm btn-soft-amber" data-go="speaking" type="button">Luyện Nói</button>
        </div>
      </div>
    </section>

    <section class="card" style="margin-bottom:22px;background:linear-gradient(135deg, var(--amber-50) 0%, #ffffff 100%);border-color:var(--amber-border);">
      <div class="section-header" style="margin-bottom:8px;">
        <div>
          <span class="badge badge-amber" style="margin-bottom:6px;">Bứt phá điểm 6.0 – 7.0 (Chuẩn B2)</span>
          <h2 style="font-size:18px;color:var(--amber-800);">Trung tâm Ôn thi Bám sát Đề thật 6+</h2>
          <p class="small muted" style="margin:4px 0 0;">
            Mục tiêu hiện tại: <strong>${targetScore}/10</strong> •
            Từ vựng &amp; Paraphrase đã thuộc: <strong>${masteredVocabCount}/${totalVocabCount}</strong> •
            Chép chính tả Nghe: <strong>${dictationDoneCount}/${dictationTotalCount}</strong> •
            Câu sai cần làm lại: <strong>${wrongCount}</strong>
          </p>
        </div>
        <div class="pill-group">
          <button id="h-go-boost6" class="btn btn-sm btn-amber" type="button">Mở Luyện 6+ (B2)</button>
          <button id="h-go-boost6-reading" class="btn btn-sm btn-soft-blue" type="button">Luyện câu Reading khó</button>
          <button id="h-go-boost6-vocab" class="btn btn-sm btn-soft-indigo" type="button">Flashcard Paraphrase</button>
          <button id="h-go-boost6-mistakes" class="btn btn-sm" type="button">Ôn lại câu sai (${wrongCount})</button>
        </div>
      </div>
    </section>

    <section class="card" style="margin-bottom:22px;">
      <div class="section-header" style="margin-bottom:12px;">
        <div>
          <h2 style="font-size:18px;">5 Bộ đề Thi thử Tổng hợp (Collection 1–5)</h2>
          <p class="small muted" style="margin:2px 0 0;">Chọn nhanh bất kỳ bộ đề nào để luyện từng kỹ năng hoặc vào phòng thi thử chuẩn giờ.</p>
        </div>
      </div>

      <div class="grid-3">
        ${data.collections.map(c => {
          const rTitles = c.reading.passages.map(p => p.title).join(' • ');
          const wTopic = c.writing.task2.prompt.split('\n')[0];
          const sTopic = c.speaking.part3.topic;
          return `
            <div class="card-subtle" style="display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong style="color:var(--indigo-800);font-size:15.5px;">Bộ đề số ${c.id}</strong>
                  <span class="badge badge-indigo">Full 4 KN</span>
                </div>
                <div class="small muted" style="margin-top:6px;">
                  <strong>Đọc:</strong> ${escapeHtml(rTitles.slice(0, 75))}...<br/>
                  <strong>Viết T2:</strong> ${escapeHtml(wTopic.slice(0, 68))}...<br/>
                  <strong>Nói P3:</strong> ${escapeHtml(sTopic)}
                </div>
              </div>
              <div class="pill-group">
                <button class="btn btn-xs btn-primary" data-mock-id="${c.id}" type="button">Thi thử Đề ${c.id}</button>
                <button class="btn btn-xs" data-skill-go="listening" data-tid="${c.id}" type="button">Nghe</button>
                <button class="btn btn-xs" data-skill-go="reading" data-tid="${c.id}" type="button">Đọc</button>
                <button class="btn btn-xs" data-skill-go="writing" data-tid="${c.id}" type="button">Viết</button>
                <button class="btn btn-xs" data-skill-go="speaking" data-tid="${c.id}" type="button">Nói</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <section class="grid-2">
      <div class="card">
        <h2 style="font-size:17px;margin:0 0 10px;">Công cụ Quy đổi &amp; Tính điểm VSTEP B1</h2>
        <p class="small muted" style="margin:0 0 12px;">Thử nhập số câu đúng để ước lượng điểm tổng kết (làm tròn 0.5 theo quy định).</p>
        <div class="grid-2" style="gap:10px;margin-bottom:12px;">
          <label class="small">Listening đúng (0–35):
            <input id="sim-l" type="number" min="0" max="35" value="${simL}" style="width:100%;padding:6px 8px;border:1px solid var(--border-strong);border-radius:6px;" />
          </label>
          <label class="small">Reading đúng (0–40):
            <input id="sim-r" type="number" min="0" max="40" value="${simR}" style="width:100%;padding:6px 8px;border:1px solid var(--border-strong);border-radius:6px;" />
          </label>
          <label class="small">Writing Task 1 (0–10):
            <input id="sim-w1" type="number" min="0" max="10" step="0.5" value="${simW1}" style="width:100%;padding:6px 8px;border:1px solid var(--border-strong);border-radius:6px;" />
          </label>
          <label class="small">Writing Task 2 (0–10):
            <input id="sim-w2" type="number" min="0" max="10" step="0.5" value="${simW2}" style="width:100%;padding:6px 8px;border:1px solid var(--border-strong);border-radius:6px;" />
          </label>
          <label class="small">Speaking (0–10):
            <input id="sim-s" type="number" min="0" max="10" step="0.5" value="${simS}" style="width:100%;padding:6px 8px;border:1px solid var(--border-strong);border-radius:6px;" />
          </label>
          <div class="card-blue" style="padding:10px;display:flex;flex-direction:column;justify-content:center;">
            <span class="small muted">Điểm tổng kết:</span>
            <strong id="sim-result" style="font-size:20px;color:${sim.overall >= 6 ? 'var(--indigo-800)' : (sim.overall >= 4 ? 'var(--green-800)' : 'var(--amber-800)')};">${sim.overall} / 10 — ${escapeHtml(sim.band.label)}</strong>
          </div>
        </div>
        <div id="sim-breakdown" class="small muted">
          L: ${sim.l} • R: ${sim.r} • W: ${sim.w} • S: ${sim.s}
        </div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h2 style="font-size:17px;margin:0;">Câu hay làm sai (${wrongCount}) &amp; Lịch sử thi thử</h2>
          ${wrongCount ? '<button id="h-clear-wrong" class="btn btn-xs" type="button">Xóa danh sách lỗi</button>' : ''}
        </div>
        ${lastMock ? `
          <div class="card-subtle small" style="margin-bottom:10px;">
            <strong>Lần thi thử gần nhất (Đề ${lastMock.testId}):</strong> Tổng ${lastMock.overall}/10
            ${lastMock.lScore !== null ? `• Nghe ${lastMock.lScore}` : ''}
            ${lastMock.rScore !== null ? `• Đọc ${lastMock.rScore}` : ''}
            ${lastMock.wScore !== null ? `• Viết ${lastMock.wScore}` : ''}
            ${lastMock.sScore !== null ? `• Nói ${lastMock.sScore}` : ''}
          </div>
        ` : ''}
        ${wrongCount === 0
          ? '<p class="small muted">Chưa có câu làm sai nào được lưu. Khi bạn làm bài Nghe hoặc Đọc, các câu làm sai sẽ tự động lưu tại đây để ôn lại.</p>'
          : `<div style="max-height:220px;overflow-y:auto;display:grid;gap:8px;">
              ${state.stats.wrongQuestions.slice(0, 12).map(w => `
                <div class="card-subtle" style="padding:10px;">
                  <div style="display:flex;justify-content:space-between;gap:8px;">
                    <span class="badge badge-amber">${escapeHtml(w.skill)} • Đề ${w.testId} • Câu ${w.q}</span>
                    <span class="small" style="color:var(--danger);">Chọn: ${escapeHtml(w.userAns)}</span>
                  </div>
                  <div class="small" style="margin-top:4px;">${escapeHtml(w.stem)}</div>
                  <div class="small" style="color:var(--green-800);margin-top:2px;"><strong>Đáp án đúng:</strong> ${escapeHtml(w.correctAns)}</div>
                </div>
              `).join('')}
            </div>`
        }
      </div>
    </section>
  `;

  root.querySelector('#h-start-mock').onclick = () => navigate('mock');
  root.querySelector('#h-open-boost6').onclick = () => navigate('boost6');
  root.querySelector('#h-open-handbook').onclick = () => navigate('handbook');
  root.querySelector('#h-go-boost6').onclick = () => navigate('boost6');
  root.querySelector('#h-go-boost6-reading').onclick = () => navigate('boost6', { tab: 'hard-reading' });
  root.querySelector('#h-go-boost6-vocab').onclick = () => navigate('boost6', { tab: 'vocab' });
  root.querySelector('#h-go-boost6-mistakes').onclick = () => navigate('boost6', { tab: 'planner' });
  root.querySelector('#h-exam-date').onchange = (e) => {
    state.profile.examDate = e.target.value;
    saveState(state);
    let txt = 'Chưa đặt ngày thi';
    if (e.target.value) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const target = new Date(e.target.value + 'T00:00:00');
      const diff = Math.ceil((target - today) / (1000 * 60 * 60 * 24));
      txt = diff > 0 ? `${diff} ngày nữa` : (diff === 0 ? 'Hôm nay là ngày thi!' : 'Đã qua ngày thi');
    }
    const dl = root.querySelector('#h-days-left');
    if (dl) dl.textContent = txt;
    showToast('Đã cập nhật ngày thi mục tiêu!');
  };

  root.querySelectorAll('[data-go]').forEach(b => {
    b.onclick = () => navigate(b.dataset.go);
  });
  root.querySelectorAll('[data-mock-id]').forEach(b => {
    b.onclick = () => navigate('mock', { testId: Number(b.dataset.mockId) });
  });
  root.querySelectorAll('[data-skill-go]').forEach(b => {
    b.onclick = () => navigate(b.dataset.skillGo, { testId: Number(b.dataset.tid) });
  });

  const clrWrong = root.querySelector('#h-clear-wrong');
  if (clrWrong) {
    clrWrong.onclick = () => {
      state.stats.wrongQuestions = [];
      saveState(state);
      renderHomeView(root, ctx);
    };
  }

  ['#sim-l', '#sim-r', '#sim-w1', '#sim-w2', '#sim-s'].forEach(sel => {
    const inp = root.querySelector(sel);
    if (inp) {
      inp.oninput = () => {
        simL = Math.min(35, Math.max(0, Number(root.querySelector('#sim-l').value) || 0));
        simR = Math.min(40, Math.max(0, Number(root.querySelector('#sim-r').value) || 0));
        simW1 = Math.min(10, Math.max(0, Number(root.querySelector('#sim-w1').value) || 0));
        simW2 = Math.min(10, Math.max(0, Number(root.querySelector('#sim-w2').value) || 0));
        simS = Math.min(10, Math.max(0, Number(root.querySelector('#sim-s').value) || 0));
        const res = calcSim();
        const resEl = root.querySelector('#sim-result');
        resEl.textContent = `${res.overall} / 10 — ${res.band.label}`;
        resEl.style.color = res.overall >= 6 ? 'var(--indigo-800)' : (res.overall >= 4 ? 'var(--green-800)' : 'var(--amber-800)');
        root.querySelector('#sim-breakdown').textContent = `L: ${res.l} • R: ${res.r} • W: ${res.w} • S: ${res.s}`;
      };
    }
  });
}

async function boot() {
  try {
    const [vRes, eRes, hRes, bRes] = await Promise.all([
      fetch('./data/vstep_data.json'),
      fetch('./data/extra_data.json'),
      fetch('./data/handbook_data.json'),
      fetch('./data/boost6_data.json')
    ]);
    if (!vRes.ok || !eRes.ok || !hRes.ok || !bRes.ok) throw new Error('Không tải được dữ liệu đề thi.');
    [appData, extraData, handbookData, boostData] = await Promise.all([vRes.json(), eRes.json(), hRes.json(), bRes.json()]);

    document.querySelectorAll('[data-nav]').forEach(btn => {
      btn.onclick = () => navigate(btn.dataset.nav);
    });
    if (mobileBtn) {
      mobileBtn.onclick = () => navEl.classList.toggle('open');
    }

    navigate('home');
  } catch (err) {
    mainEl.innerHTML = `
      <div class="card" style="max-width:600px;margin:40px auto;text-align:center;">
        <h2 style="color:var(--danger);margin-top:0;">Lỗi tải dữ liệu</h2>
        <p class="muted">${escapeHtml(err.message)}</p>
      </div>
    `;
  }
}

boot();
