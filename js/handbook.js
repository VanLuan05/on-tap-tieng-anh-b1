import { escapeHtml } from './state.js';

export function renderHandbookView(root, ctx) {
  const { handbookData } = ctx;
  let activeTab = ctx.params?.tab || 'overview'; // 'overview' | 'rules' | 'reading-listening' | 'writing-speaking'

  function render() {
    const { overview, examDayRules, listeningGuide, readingGuide, writingGuide, speakingGuide } = handbookData;

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Cẩm nang, Quy chế &amp; Chiến thuật VSTEP B1</h1>
          <p class="muted small" style="margin:4px 0 0;">Tổng hợp toàn bộ quy tắc, cấu trúc đề và mẹo làm bài từ bộ slide &amp; tài liệu hướng dẫn chính thức.</p>
        </div>
      </div>

      <div class="toolbar-card">
        <div class="pill-group">
          <button class="pill ${activeTab === 'overview' ? 'active' : ''}" data-htab="overview" type="button">1. Cấu trúc &amp; Tính điểm</button>
          <button class="pill ${activeTab === 'rules' ? 'active' : ''}" data-htab="rules" type="button">2. Quy chế ngày thi Online</button>
          <button class="pill ${activeTab === 'reading-listening' ? 'active' : ''}" data-htab="reading-listening" type="button">3. Chiến thuật Nghe &amp; Đọc</button>
          <button class="pill ${activeTab === 'writing-speaking' ? 'active' : ''}" data-htab="writing-speaking" type="button">4. Mẫu câu Viết &amp; Nói</button>
        </div>
      </div>

      ${activeTab === 'overview' ? `
        <div class="card" style="margin-bottom:18px;">
          <span class="badge badge-blue">${escapeHtml(overview.source)}</span>
          <h2 style="font-size:18px;margin:10px 0 8px;">${escapeHtml(overview.title)}</h2>
          <p style="margin:0 0 12px;">${escapeHtml(overview.definition)}</p>
          <div class="grid-2">
            <div class="card-subtle">
              <strong>Đối tượng dự thi:</strong>
              <ul class="small" style="margin:8px 0 0;padding-left:18px;">
                ${overview.whoShouldTake.map(x => `<li>${escapeHtml(x)}</li>`).join('')}
              </ul>
            </div>
            <div class="card-indigo">
              <strong style="color:var(--indigo-800);">Công thức &amp; Quy đổi bậc:</strong>
              <p class="small" style="margin:6px 0 10px;">${escapeHtml(overview.scoringRule)}</p>
              <div class="pill-group">
                ${overview.levels.map(lv => {
                  let cls = 'badge-muted';
                  if (lv.highlight) cls = '';
                  else if (lv.level.includes('B2')) cls = 'badge-indigo';
                  else if (lv.level.includes('C1')) cls = 'badge-amber';
                  return `<span class="badge ${cls}">${escapeHtml(lv.level)}: ${escapeHtml(lv.range)}</span>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <h2 style="font-size:17px;margin:0 0 12px;">Cấu trúc 4 kỹ năng bài thi VSTEP B1</h2>
          <div class="table-wrap">
          <table class="clean-table">
            <thead>
              <tr><th>Kỹ năng</th><th>Thời gian</th><th>Cấu trúc phần</th><th>Số lượng &amp; Yêu cầu</th><th>Cách tính điểm</th></tr>
            </thead>
            <tbody>
              ${overview.structureTable.map(row => `
                <tr>
                  <td><strong>${escapeHtml(row.skill)}</strong></td>
                  <td>${escapeHtml(row.time)}</td>
                  <td>${escapeHtml(row.parts)}</td>
                  <td>${escapeHtml(row.items)}</td>
                  <td>${escapeHtml(row.scoring)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          </div>
        </div>
      ` : ''}

      ${activeTab === 'rules' ? `
        <div class="card">
          <span class="badge badge-blue">${escapeHtml(examDayRules.source)}</span>
          <h2 style="font-size:18px;margin:10px 0 14px;">${escapeHtml(examDayRules.title)}</h2>
          <div class="grid-2">
            ${examDayRules.steps.map(st => `
              <div class="card-blue">
                <strong style="color:var(--blue-800);">${escapeHtml(st.step)}</strong>
                <ul class="small" style="margin:8px 0 0;padding-left:18px;">
                  ${st.details.map(d => `<li style="margin-bottom:4px;">${escapeHtml(d)}</li>`).join('')}
                </ul>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${activeTab === 'reading-listening' ? `
        <div class="card" style="margin-bottom:18px;">
          <h2 style="font-size:18px;margin:0 0 12px;color:var(--blue-800);">${escapeHtml(listeningGuide.title)}</h2>
          <div class="grid-3">
            ${listeningGuide.parts.map(pt => `
              <div class="card-blue">
                <strong style="color:var(--blue-800);">${escapeHtml(pt.part)}</strong>
                <p class="small muted" style="margin:4px 0 8px;">${escapeHtml(pt.desc)}</p>
                <ul class="small" style="margin:0;padding-left:18px;">
                  ${pt.tips.map(t => `<li style="margin-bottom:4px;">${escapeHtml(t)}</li>`).join('')}
                </ul>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <span class="badge">${escapeHtml(readingGuide.source)}</span>
          <h2 style="font-size:18px;margin:10px 0 10px;">${escapeHtml(readingGuide.title)}</h2>
          <div class="pill-group" style="margin-bottom:14px;">
            ${readingGuide.passageOrder.map(p => `<span class="badge badge-muted">${escapeHtml(p)}</span>`).join('')}
          </div>
          <div class="grid-2">
            ${readingGuide.types.map(tp => `
              <div class="card-subtle">
                <strong style="color:var(--green-800);">${escapeHtml(tp.name)}</strong>
                <div class="small muted" style="margin:6px 0;"><em>Dấu hiệu:</em> ${tp.forms.map(f => escapeHtml(f)).join(' • ')}</div>
                <ul class="small" style="margin:0;padding-left:18px;">
                  ${tp.strategy.map(s => `<li style="margin-bottom:3px;">${escapeHtml(s)}</li>`).join('')}
                </ul>
              </div>
            `).join('')}
          </div>
          <div class="card-indigo" style="margin-top:14px;">
            <strong style="color:var(--indigo-800);">6 Kỹ thuật Paraphrase cần nhớ khi đọc đáp án:</strong>
            <div class="pill-group" style="margin-top:8px;">
              ${readingGuide.paraphraseTips.map(t => `<span class="badge badge-indigo">${escapeHtml(t)}</span>`).join('')}
            </div>
          </div>
        </div>
      ` : ''}

      ${activeTab === 'writing-speaking' ? `
        <div class="grid-2">
          <div class="card">
            <span class="badge badge-indigo">${escapeHtml(writingGuide.source)}</span>
            <h2 style="font-size:18px;margin:10px 0 10px;color:var(--indigo-800);">${escapeHtml(writingGuide.title)}</h2>
            <p class="small" style="margin:0 0 10px;"><strong>Phân bổ thời gian:</strong> ${escapeHtml(writingGuide.timePlanTask1)}</p>
            <div class="card-indigo" style="margin-bottom:10px;">
              <strong style="color:var(--indigo-800);">Cấu trúc Thư thân mật (Task 1):</strong>
              <ul class="small" style="margin:6px 0 0;padding-left:18px;">
                ${writingGuide.letterStructure.map(x => `<li>${escapeHtml(x)}</li>`).join('')}
              </ul>
            </div>
            <div class="card-indigo" style="margin-bottom:10px;">
              <strong style="color:var(--indigo-800);">Cấu trúc Bài luận (Task 2):</strong>
              <ul class="small" style="margin:6px 0 0;padding-left:18px;">
                ${writingGuide.task2Structure.map(x => `<li>${escapeHtml(x)}</li>`).join('')}
              </ul>
            </div>
            <div class="card-subtle">
              <strong>4 Tiêu chí chấm điểm Writing:</strong>
              <ul class="small" style="margin:6px 0 0;padding-left:18px;">
                ${writingGuide.rubric.map(r => `<li><strong>${escapeHtml(r.criteria)}:</strong> ${escapeHtml(r.desc)}</li>`).join('')}
              </ul>
            </div>
          </div>

          <div class="card">
            <span class="badge badge-amber">${escapeHtml(speakingGuide.source)}</span>
            <h2 style="font-size:18px;margin:10px 0 10px;color:var(--amber-800);">${escapeHtml(speakingGuide.title)}</h2>
            ${speakingGuide.parts.map(pt => `
              <div class="card-amber" style="margin-bottom:10px;">
                <strong style="color:var(--amber-800);">${escapeHtml(pt.part)}</strong>
                <p class="small muted" style="margin:3px 0 6px;">${escapeHtml(pt.desc)}</p>
                <div class="small"><strong>Mẫu câu Useful Language:</strong></div>
                <ul class="small" style="margin:4px 0 0;padding-left:18px;">
                  ${pt.usefulPhrases.map(ph => `<li>${escapeHtml(ph)}</li>`).join('')}
                </ul>
              </div>
            `).join('')}
            <div class="card-subtle">
              <strong>5 Tiêu chí chấm Speaking B1:</strong>
              <ul class="small" style="margin:6px 0 0;padding-left:18px;">
                ${speakingGuide.criteria.map(c => `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.b1)}</li>`).join('')}
              </ul>
            </div>
          </div>
        </div>
      ` : ''}
    `;

    root.querySelectorAll('[data-htab]').forEach(btn => {
      btn.onclick = () => { activeTab = btn.dataset.htab; render(); };
    });
  }

  render();
}
