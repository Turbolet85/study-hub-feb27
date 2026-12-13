(() => {
  'use strict';

  const DATA = window.STUDY_DATA;
  const STORAGE_KEY = 'mci_study_hub_state_v1';

  const defaultState = () => ({
    planDone: {},       // dayId -> true
    mcCorrect: {},      // qId -> true
    mcWrong: {},        // qId -> true
    oralStatus: {},     // oralId -> 'again' | 'unsure' | 'solid'
    pin: '',
    lastTab: 'plan',
  });

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return Object.assign(defaultState(), JSON.parse(raw));
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  // UI transient state
  const ui = {
    tab: state.lastTab || 'plan',
    notesSubject: DATA.subjects[0].id,
    notesDocId: DATA.subjects[0].docs[0].id,
    notesSearch: '',
    quizSubject: DATA.subjects[0].id,
    quizTopic: 'ALL',
    quizMode: 'practice', // practice | exam | wrong
    quizSession: null,    // { list, idx, selected: Set, checked, score, maxScore, results: [], startTs, timeLimitSec }
    oralSubject: DATA.subjects[0].id,
    oralExaminer: 'ALL',
    oralFilter: 'ALL',    // ALL | need | solid
    oralIdx: 0,
    oralRevealed: false,
    oralTimerSec: 90,
    oralTimerHandle: null,
  };

  const app = document.getElementById('app');

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function inlineMd(text) {
    let s = esc(text);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return s;
  }

  function renderMarkdown(md, searchQuery = '') {
    const lines = md.split('\n');
    const out = [];
    const toc = [];
    let i = 0;
    let inCode = false;
    let codeBuf = [];

    const highlight = (html) => {
      if (!searchQuery || searchQuery.trim().length < 2) return html;
      const q = searchQuery.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(${q})`, 'gi');
      return html.replace(/(<[^>]+>)|([^<]+)/g, (m, tag, txt) => (tag ? tag : txt.replace(re, '<mark>$1</mark>')));
    };

    while (i < lines.length) {
      const line = lines[i];

      if (line.startsWith('```')) {
        if (!inCode) {
          inCode = true;
          codeBuf = [];
        } else {
          inCode = false;
          out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
        }
        i++;
        continue;
      }
      if (inCode) {
        codeBuf.push(line);
        i++;
        continue;
      }

      // Headings
      const hm = line.match(/^(#{1,3})\s+(.+)$/);
      if (hm) {
        const lvl = hm[1].length;
        const txt = hm[2].trim();
        const hid = 'sec_' + toc.length;
        if (lvl <= 2) toc.push({ id: hid, text: txt.replace(/\*\*/g, ''), lvl });
        out.push(`<h${lvl} id="${hid}">${highlight(inlineMd(txt))}</h${lvl}>`);
        i++;
        continue;
      }

      if (/^---+$/.test(line.trim())) {
        out.push('<hr/>');
        i++;
        continue;
      }

      // Tables
      if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
        const parseRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const headers = parseRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        const th = headers.map((h) => `<th>${highlight(inlineMd(h))}</th>`).join('');
        const trs = rows.map((r) => `<tr>${r.map((c) => `<td>${highlight(inlineMd(c))}</td>`).join('')}</tr>`).join('');
        out.push(`<div class="md-table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`);
        continue;
      }

      // Blockquote
      if (line.startsWith('>')) {
        const bq = [];
        while (i < lines.length && lines[i].startsWith('>')) {
          bq.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        out.push(`<blockquote>${highlight(inlineMd(bq.join('<br/>')))}</blockquote>`);
        continue;
      }

      // Lists
      if (/^\s*[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(`<li>${highlight(inlineMd(lines[i].replace(/^\s*[-*]\s+/, '')))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${highlight(inlineMd(lines[i].replace(/^\s*\d+\.\s+/, '')))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      if (line.trim() === '') {
        i++;
        continue;
      }

      out.push(`<p>${highlight(inlineMd(line))}</p>`);
      i++;
    }
    return { html: out.join('\n'), toc };
  }

  function getSubject(id) {
    return DATA.subjects.find((s) => s.id === id) || DATA.subjects[0];
  }

  function daysUntil(isoDate) {
    const now = new Date();
    const target = new Date(isoDate);
    const diffMs = target - now;
    const days = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    return days;
  }

  function subjectStats(s) {
    const mcTotal = s.mc.length;
    const mcOk = s.mc.filter((q) => state.mcCorrect[q.id]).length;
    const mcErr = s.mc.filter((q) => state.mcWrong[q.id]).length;
    const oralTotal = s.oral.length;
    const oralSolid = s.oral.filter((o) => state.oralStatus[o.id] === 'solid').length;
    const pct = Math.round(((mcOk + oralSolid) / Math.max(1, mcTotal + oralTotal)) * 100);
    return { mcTotal, mcOk, mcErr, oralTotal, oralSolid, pct };
  }

  // ==================== TAB 1: PLAN ====================
  function renderPlan() {
    const todayIso = new Date().toISOString().slice(0, 10);
    const doneDays = DATA.planDays.filter((d) => state.planDone[d.id]).length;
    const totalDays = DATA.planDays.length;

    const todayEntry =
      DATA.planDays.find((d) => d.iso === todayIso) ||
      DATA.planDays.find((d) => !state.planDone[d.id]) ||
      DATA.planDays[0];

    const examCards = DATA.subjects.map((s) => {
      const st = subjectStats(s);
      const dLeft = daysUntil(s.examDate);
      const pillCls = s.id === 'accounting2' ? 'red' : s.id === 'decision_theory' ? 'orange' : s.id === 'investment_finance' ? 'yellow' : 'green';
      return `
        <div class="exam-card" style="border-left-color:${s.color}">
          <div class="exam-top">
            <div>
              <div class="exam-title">${esc(s.title)}</div>
              <div class="muted">${esc(s.examLabel)}</div>
            </div>
            <span class="pill ${pillCls}">${esc(s.badge)}</span>
          </div>
          <div class="row between">
            <div class="countdown">${dLeft} дн.</div>
            <div class="muted">Квиз: <b>${st.mcOk}/${st.mcTotal}</b> · Устные: <b>${st.oralSolid}/${st.oralTotal}</b></div>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${st.pct}%;background:${s.color}"></div></div>
          <div class="row" style="margin-top:4px">
            <button class="btn sm" onclick="window.__go('notes','${s.id}')">📚 Конспект</button>
            <button class="btn sm" onclick="window.__go('quiz','${s.id}')">🎯 Квиз (${st.mcTotal})</button>
            <button class="btn sm" onclick="window.__go('oral','${s.id}')">🎙️ Комиссия (${st.oralTotal})</button>
          </div>
        </div>
      `;
    }).join('');

    // Group plan days by block
    const blocks = [];
    const seen = new Map();
    for (const d of DATA.planDays) {
      if (!seen.has(d.block)) {
        const arr = [];
        seen.set(d.block, arr);
        blocks.push({ title: d.block, days: arr });
      }
      seen.get(d.block).push(d);
    }

    const planHtml = blocks.map((b) => {
      const bDone = b.days.filter((d) => state.planDone[d.id]).length;
      const items = b.days.map((d) => {
        const checked = !!state.planDone[d.id];
        const isToday = d.iso === todayIso;
        return `
          <label class="day-item ${checked ? 'done' : ''} ${isToday ? 'today' : ''}">
            <input type="checkbox" class="day-check" data-day="${d.id}" ${checked ? 'checked' : ''} />
            <div style="flex:1">
              <div class="day-meta">
                <span class="pill ${isToday ? 'blue' : ''}">${esc(d.date)} (${esc(d.dow)})</span>
                <span class="pill">${esc(d.effort)}</span>
                <span class="pill">${esc(d.subjects)}</span>
                ${d.mobile ? '<span class="pill blue">📱 Норвегия</span>' : ''}
              </div>
              <div class="day-text">${inlineMd(d.tasks)}</div>
            </div>
          </label>
        `;
      }).join('');
      return `
        <div class="block-header">
          <span>${esc(b.title)}</span>
          <span class="pill">${bDone}/${b.days.length}</span>
        </div>
        ${items}
      `;
    }).join('');

    app.innerHTML = `
      <div class="card today-card">
        <div class="row between" style="margin-bottom:6px">
          <span class="pill blue">🔥 ТЕКУЩАЯ ЗАДАЧА (${esc(todayEntry.date)} · ${esc(todayEntry.dow)})</span>
          <span class="pill">${doneDays}/${totalDays} дней выполнено</span>
        </div>
        <div class="row" style="margin-bottom:6px">
          <span class="pill">${esc(todayEntry.effort)}</span>
          <span class="pill">${esc(todayEntry.subjects)}</span>
        </div>
        <div style="font-size:14.5px">${inlineMd(todayEntry.tasks)}</div>
      </div>

      <div class="grid-2" style="margin-bottom:16px">${examCards}</div>

      <div class="card">
        <div class="row between">
          <h2 style="margin:0;font-size:17px">📅 Полный трекер на 53 дня</h2>
          <span class="muted">Жми на день, чтобы отметить</span>
        </div>
        ${planHtml}
      </div>
    `;

    app.querySelectorAll('.day-check').forEach((el) => {
      el.addEventListener('change', (e) => {
        const id = e.target.dataset.day;
        if (e.target.checked) state.planDone[id] = true;
        else delete state.planDone[id];
        saveState();
        renderPlan();
      });
    });
  }

  // ==================== TAB 2: NOTES ====================
  function renderNotes() {
    const subj = getSubject(ui.notesSubject);
    if (!subj.docs.some((d) => d.id === ui.notesDocId)) {
      ui.notesDocId = subj.docs[0].id;
    }
    const doc = subj.docs.find((d) => d.id === ui.notesDocId) || subj.docs[0];
    const { html, toc } = renderMarkdown(doc.md, ui.notesSearch);

    const subjChips = DATA.subjects.map((s) =>
      `<button class="chip ${s.id === subj.id ? 'active' : ''}" data-ns="${s.id}">${esc(s.title)}</button>`
    ).join('');

    const docChips = subj.docs.length > 1
      ? `<div class="chip-bar">${subj.docs.map((d) =>
          `<button class="chip ${d.id === doc.id ? 'active' : ''}" data-nd="${d.id}">${esc(d.title)}</button>`
        ).join('')}</div>`
      : '';

    const tocHtml = toc.slice(0, 24).map((t) =>
      `<button class="toc-btn" onclick="document.getElementById('${t.id}')?.scrollIntoView({behavior:'smooth',block:'start'})">${esc(t.text.slice(0, 42))}</button>`
    ).join('');

    app.innerHTML = `
      <div class="chip-bar">${subjChips}</div>
      ${docChips}
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <input id="notes-search" type="text" placeholder="🔍 Поиск по конспекту (напр. Hurwicz, Golden Rule, NPV, IHIP)..." value="${esc(ui.notesSearch)}" style="flex:1;min-width:200px" />
          ${ui.notesSearch ? '<button id="notes-clear" class="btn sm">Сброс</button>' : ''}
        </div>
        <details style="margin-bottom:10px">
          <summary class="muted" style="cursor:pointer;font-weight:600">📑 Быстрый переход по разделам (${toc.length})</summary>
          <div class="toc-list" style="margin-top:8px">${tocHtml}</div>
        </details>
        <div class="md-body">${html}</div>
      </div>
    `;

    app.querySelectorAll('[data-ns]').forEach((b) =>
      b.addEventListener('click', () => {
        ui.notesSubject = b.dataset.ns;
        ui.notesDocId = getSubject(ui.notesSubject).docs[0].id;
        ui.notesSearch = '';
        renderNotes();
      })
    );
    app.querySelectorAll('[data-nd]').forEach((b) =>
      b.addEventListener('click', () => {
        ui.notesDocId = b.dataset.nd;
        renderNotes();
      })
    );

    const sInput = document.getElementById('notes-search');
    let tmr;
    sInput.addEventListener('input', (e) => {
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        ui.notesSearch = e.target.value;
        renderNotes();
        const again = document.getElementById('notes-search');
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
      }, 220);
    });
    const clr = document.getElementById('notes-clear');
    if (clr) clr.addEventListener('click', () => { ui.notesSearch = ''; renderNotes(); });
  }

  // ==================== TAB 3: QUIZ ARENA ====================
  function scoreMcQuestion(q, selArr, penaltyRule) {
    const corr = new Set(q.correct);
    let hits = 0;
    let bad = 0;
    for (const idx of selArr) {
      if (corr.has(idx)) hits++;
      else bad++;
    }
    const exact = hits === corr.size && bad === 0;
    if (!q.multi) {
      if (exact) return { pts: 1, exact: true };
      if (selArr.length === 0) return { pts: 0, exact: false };
      return { pts: penaltyRule === 'negative' ? -0.5 : 0, exact: false };
    }
    const raw = (hits - bad) / Math.max(1, corr.size);
    const pts = penaltyRule === 'negative' ? raw : Math.max(0, raw);
    return { pts, exact };
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function startQuiz(mode) {
    const subj = getSubject(ui.quizSubject);
    let pool = subj.mc.slice();
    if (ui.quizTopic !== 'ALL' && mode === 'practice') {
      pool = pool.filter((q) => q.topic === ui.quizTopic);
    }
    if (mode === 'wrong') {
      pool = pool.filter((q) => state.mcWrong[q.id]);
    }
    pool = shuffle(pool);
    if (mode === 'exam') {
      const count = subj.id === 'marketing_sales' ? 40 : 25;
      pool = pool.slice(0, Math.min(count, pool.length));
    }
    if (pool.length === 0) {
      alert('В этом фильтре пока 0 вопросов! Выбери другую тему или режим.');
      return;
    }
    ui.quizMode = mode;
    ui.quizSession = {
      subject: subj,
      mode,
      list: pool,
      idx: 0,
      selected: new Set(),
      checked: false,
      results: [],
      startTs: Date.now(),
    };
    renderQuiz();
  }

  function renderQuiz() {
    if (ui.quizSession) {
      renderActiveQuiz();
      return;
    }

    const subj = getSubject(ui.quizSubject);
    const topics = ['ALL', ...Array.from(new Set(subj.mc.map((q) => q.topic)))];
    if (!topics.includes(ui.quizTopic)) ui.quizTopic = 'ALL';
    const st = subjectStats(subj);

    const penaltyDesc =
      subj.penaltyRule === 'negative'
        ? '⚠️ Режим экзамена со ШТРАФАМИ (negative points: не уверен — лучше пропустить!)'
        : subj.penaltyRule === 'floor0'
          ? '⚠️ Мультивыбор со штрафом внутри вопроса (пол 0 баллов)'
          : 'ℹ️ Без отрицательных баллов (как в Sakai Decision Theory)';

    const subjChips = DATA.subjects.map((s) =>
      `<button class="chip ${s.id === subj.id ? 'active' : ''}" data-qs="${s.id}">${esc(s.title)} (${s.mc.length})</button>`
    ).join('');

    app.innerHTML = `
      <div class="chip-bar">${subjChips}</div>
      <div class="card">
        <div class="row between" style="margin-bottom:8px">
          <h2 style="margin:0;font-size:18px">🎯 ${esc(subj.title)}</h2>
          <span class="pill blue">${st.mcOk}/${st.mcTotal} верно · ${st.mcErr} ошибок</span>
        </div>
        <p class="muted" style="margin-top:0">${esc(subj.examFormat)}<br/>${penaltyDesc}</p>

        <div style="margin:14px 0">
          <label class="muted" style="display:block;margin-bottom:6px">Тема (для режима Тренировка):</label>
          <select id="q-topic" style="width:100%">
            ${topics.map((t) => `<option value="${esc(t)}" ${t === ui.quizTopic ? 'selected' : ''}>${t === 'ALL' ? `Все темы (${subj.mc.length} вопр.)` : `${esc(t)} (${subj.mc.filter((x) => x.topic === t).length})`}</option>`).join('')}
          </select>
        </div>

        <div class="grid-2">
          <button id="btn-practice" class="btn primary full">▶ Тренировка (объяснение сразу)</button>
          <button id="btn-exam" class="btn warn full">⏱️ Симуляция экзамена (${subj.id === 'marketing_sales' ? 40 : 25} вопр.)</button>
        </div>
        <div class="row" style="margin-top:10px">
          <button id="btn-wrong" class="btn bad full">🔁 Работа над ошибками (${st.mcErr})</button>
        </div>
      </div>
    `;

    app.querySelectorAll('[data-qs]').forEach((b) =>
      b.addEventListener('click', () => {
        ui.quizSubject = b.dataset.qs;
        ui.quizTopic = 'ALL';
        renderQuiz();
      })
    );
    document.getElementById('q-topic').addEventListener('change', (e) => { ui.quizTopic = e.target.value; });
    document.getElementById('btn-practice').addEventListener('click', () => startQuiz('practice'));
    document.getElementById('btn-exam').addEventListener('click', () => startQuiz('exam'));
    document.getElementById('btn-wrong').addEventListener('click', () => startQuiz('wrong'));
  }

  function renderActiveQuiz() {
    const ses = ui.quizSession;
    if (ses.idx >= ses.list.length) {
      const totalPts = ses.results.reduce((a, r) => a + r.pts, 0);
      const maxPts = ses.list.length;
      const pct = Math.max(0, Math.round((totalPts / maxPts) * 100));
      const passed = pct >= 60;
      const mins = Math.max(1, Math.round((Date.now() - ses.startTs) / 60000));
      const wrongs = ses.results.filter((r) => !r.exact);
      app.innerHTML = `
        <div class="card" style="text-align:center">
          <div class="pill ${passed ? 'green' : 'red'}" style="font-size:13px;padding:6px 14px">
            ${passed ? '✅ ПРОЙДЕНО (≥ 60%)' : '❌ НИЖЕ ПОРОГА 60% — РАЗБЕРЁМ ОШИБКИ'}
          </div>
          <h1 style="font-size:34px;margin:12px 0 4px">${pct}%</h1>
          <div class="muted">${totalPts.toFixed(2)} / ${maxPts} баллов · ${mins} мин · Ошибок: ${wrongs.length}</div>
          <div class="row" style="justify-content:center;margin-top:16px">
            <button class="btn primary" id="q-back">К выбору квиза</button>
            ${wrongs.length ? '<button class="btn bad" id="q-retry-err">🔁 Прогнать ошибки</button>' : ''}
          </div>
        </div>
        ${wrongs.map((w) => `
          <div class="card">
            <div class="pill red">${esc(w.q.topic)}</div>
            <div class="q-box" style="font-size:14.5px">${esc(w.q.q)}</div>
            <div class="explain-box bad">
              <b>Верно:</b> ${w.q.correct.map((ci) => esc(w.q.options[ci])).join(' · ')}<br/><br/>
              ${inlineMd(w.q.explain)}
            </div>
          </div>
        `).join('')}
      `;
      document.getElementById('q-back').addEventListener('click', () => { ui.quizSession = null; renderQuiz(); });
      const re = document.getElementById('q-retry-err');
      if (re) re.addEventListener('click', () => { ui.quizSession = null; startQuiz('wrong'); });
      return;
    }

    const q = ses.list[ses.idx];
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const corrSet = new Set(q.correct);

    const optsHtml = q.options.map((opt, idx) => {
      let cls = '';
      if (!ses.checked) {
        if (ses.selected.has(idx)) cls = 'selected';
      } else {
        const picked = ses.selected.has(idx);
        const isCorr = corrSet.has(idx);
        if (picked && isCorr) cls = 'correct';
        else if (picked && !isCorr) cls = 'wrong';
        else if (!picked && isCorr) cls = 'missed';
      }
      return `
        <button class="opt-btn ${cls}" data-opt="${idx}" ${ses.checked ? 'disabled' : ''}>
          <span class="opt-tag">${letters[idx] || idx + 1}</span>
          <span>${esc(opt)}</span>
        </button>
      `;
    }).join('');

    let explainHtml = '';
    if (ses.checked) {
      const last = ses.results[ses.results.length - 1];
      explainHtml = `
        <div class="explain-box ${last.exact ? 'ok' : 'bad'}">
          <div style="font-weight:800;margin-bottom:6px">
            ${last.exact ? '✅ Точно в цель!' : `❌ Ошибка (начислено: ${last.pts.toFixed(2)} б.)`}
          </div>
          ${inlineMd(q.explain)}
        </div>
      `;
    }

    app.innerHTML = `
      <div class="card">
        <div class="row between" style="margin-bottom:8px">
          <span class="pill blue">${esc(ses.subject.title)} · ${ses.idx + 1}/${ses.list.length}</span>
          <button id="q-quit" class="btn sm">✕ Выйти</button>
        </div>
        <div class="row" style="margin-bottom:8px">
          <span class="pill">${esc(q.topic)}</span>
          <span class="pill ${q.multi ? 'orange' : ''}">${q.multi ? '☑ Мультивыбор (1–4 верных)' : '◉ Один верный ответ'}</span>
        </div>
        <div class="progress-bar" style="margin-bottom:12px"><div class="progress-fill" style="width:${((ses.idx + 1) / ses.list.length) * 100}%;background:var(--accent)"></div></div>
        <div class="q-box">${esc(q.q)}</div>
        <div class="opt-list">${optsHtml}</div>
        ${explainHtml}
        <div class="row" style="margin-top:16px">
          ${!ses.checked
            ? `<button id="q-check" class="btn primary full">${ses.selected.size === 0 && ses.subject.penaltyRule === 'negative' ? 'Пропустить (0 б., без штрафа)' : 'Проверить ответ'}</button>`
            : `<button id="q-next" class="btn primary full">${ses.idx + 1 < ses.list.length ? 'Следующий вопрос →' : 'Показать результат 🏁'}</button>`
          }
        </div>
      </div>
    `;

    document.getElementById('q-quit').addEventListener('click', () => { ui.quizSession = null; renderQuiz(); });

    if (!ses.checked) {
      app.querySelectorAll('[data-opt]').forEach((b) =>
        b.addEventListener('click', () => {
          const idx = Number(b.dataset.opt);
          if (q.multi) {
            if (ses.selected.has(idx)) ses.selected.delete(idx);
            else ses.selected.add(idx);
          } else {
            if (ses.selected.has(idx)) ses.selected.clear();
            else { ses.selected.clear(); ses.selected.add(idx); }
          }
          renderActiveQuiz();
        })
      );
      document.getElementById('q-check').addEventListener('click', () => {
        const selArr = Array.from(ses.selected);
        if (selArr.length === 0 && ses.subject.penaltyRule !== 'negative') return;
        const res = scoreMcQuestion(q, selArr, ses.subject.penaltyRule);
        ses.results.push({ q, ...res });
        if (res.exact) {
          state.mcCorrect[q.id] = true;
          delete state.mcWrong[q.id];
        } else {
          state.mcWrong[q.id] = true;
        }
        saveState();
        ses.checked = true;
        renderActiveQuiz();
      });
    } else {
      document.getElementById('q-next').addEventListener('click', () => {
        ses.idx++;
        ses.selected = new Set();
        ses.checked = false;
        renderActiveQuiz();
      });
    }
  }

  // ==================== TAB 4: ORAL BOARD MODE ====================
  function stopOralTimer() {
    if (ui.oralTimerHandle) {
      clearInterval(ui.oralTimerHandle);
      ui.oralTimerHandle = null;
    }
  }

  function startOralTimer() {
    stopOralTimer();
    ui.oralTimerSec = 90;
    const tick = () => {
      const el = document.getElementById('oral-timer');
      if (!el) { stopOralTimer(); return; }
      const m = Math.floor(ui.oralTimerSec / 60);
      const s = String(ui.oralTimerSec % 60).padStart(2, '0');
      el.textContent = `${m}:${s}`;
      el.classList.toggle('urgent', ui.oralTimerSec <= 15);
      if (ui.oralTimerSec <= 0) { stopOralTimer(); return; }
      ui.oralTimerSec--;
    };
    tick();
    ui.oralTimerHandle = setInterval(tick, 1000);
  }

  function renderOral() {
    stopOralTimer();
    const subj = getSubject(ui.oralSubject);
    const examiners = ['ALL', ...Array.from(new Set(subj.oral.map((o) => o.examiner)))];
    if (!examiners.includes(ui.oralExaminer)) ui.oralExaminer = 'ALL';

    let cards = subj.oral.slice();
    if (ui.oralExaminer !== 'ALL') cards = cards.filter((c) => c.examiner === ui.oralExaminer);
    if (ui.oralFilter === 'need') cards = cards.filter((c) => state.oralStatus[c.id] !== 'solid');
    if (ui.oralFilter === 'solid') cards = cards.filter((c) => state.oralStatus[c.id] === 'solid');

    if (ui.oralIdx >= cards.length) ui.oralIdx = 0;

    const subjChips = DATA.subjects.map((s) =>
      `<button class="chip ${s.id === subj.id ? 'active' : ''}" data-os="${s.id}">${esc(s.title)} (${s.oral.length})</button>`
    ).join('');

    const solidCount = subj.oral.filter((o) => state.oralStatus[o.id] === 'solid').length;

    let cardHtml = `<div class="card"><p class="muted">В этом фильтре нет карточек! Переключи фильтр на «Все».</p></div>`;
    if (cards.length > 0) {
      const c = cards[ui.oralIdx];
      const curSt = state.oralStatus[c.id] || '';
      const stPill = curSt === 'solid' ? '<span class="pill green">🟢 Уверенно</span>'
        : curSt === 'unsure' ? '<span class="pill yellow">🟡 Неуверенно</span>'
        : curSt === 'again' ? '<span class="pill red">🔴 Повторить</span>'
        : '<span class="pill">Новая карточка</span>';

      cardHtml = `
        <div class="card">
          <div class="row between" style="margin-bottom:8px">
            <span class="pill blue">${ui.oralIdx + 1} / ${cards.length} · ${esc(c.examiner)}</span>
            <div class="row">
              <span id="oral-timer" class="timer-box">1:30</span>
              <button id="btn-timer" class="btn sm">▶ 90с</button>
            </div>
          </div>
          <div class="row" style="margin-bottom:8px">
            <span class="pill">${esc(c.topic)}</span>
            ${stPill}
          </div>
          <div class="q-box" style="font-size:16.5px">${esc(c.q)}</div>
          <p class="muted" style="margin:0 0 12px">💡 Ответь вслух на английском за 60–90 сек (объясняя <b>почему</b>, а не просто формулу!), затем открой эталон и доп. вопрос комиссии.</p>

          ${!ui.oralRevealed
            ? `<button id="oral-reveal" class="btn primary full">👁 Показать эталонный ответ + Follow-up комиссии</button>`
            : `
              <div class="oral-answer">${inlineMd(c.modelAnswer)}</div>
              ${c.keywords && c.keywords.length ? `<div class="kw-wrap">${c.keywords.map((k) => `<span class="kw">🔑 ${esc(k)}</span>`).join('')}</div>` : ''}
              ${c.trap ? `<div class="trap-box"><b>⚠️ Ловушка экзамена:</b> ${esc(c.trap)}</div>` : ''}
              <div class="row" style="margin-top:14px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
                <button class="btn bad" data-rate="again">🔴 Повторить</button>
                <button class="btn warn" data-rate="unsure">🟡 Неуверенно</button>
                <button class="btn good" data-rate="solid">🟢 Уверенно</button>
              </div>
            `
          }

          <div class="row between" style="margin-top:14px">
            <button id="oral-prev" class="btn sm">← Назад</button>
            <button id="oral-rand" class="btn sm">🎲 Случайная</button>
            <button id="oral-next" class="btn sm">Вперёд →</button>
          </div>
        </div>
      `;
    }

    app.innerHTML = `
      <div class="chip-bar">${subjChips}</div>
      <div class="card">
        <div class="row between" style="margin-bottom:10px">
          <span style="font-weight:800">🎙️ Устная комиссия и открытые вопросы</span>
          <span class="pill green">${solidCount}/${subj.oral.length} уверенно</span>
        </div>
        <div class="grid-2">
          <select id="o-exam">
            ${examiners.map((ex) => `<option value="${esc(ex)}" ${ex === ui.oralExaminer ? 'selected' : ''}>${ex === 'ALL' ? 'Все экзаменаторы' : esc(ex)}</option>`).join('')}
          </select>
          <select id="o-filt">
            <option value="ALL" ${ui.oralFilter === 'ALL' ? 'selected' : ''}>Все карточки</option>
            <option value="need" ${ui.oralFilter === 'need' ? 'selected' : ''}>Только на повтор</option>
            <option value="solid" ${ui.oralFilter === 'solid' ? 'selected' : ''}>Уже уверенные</option>
          </select>
        </div>
      </div>
      ${cardHtml}
    `;

    app.querySelectorAll('[data-os]').forEach((b) =>
      b.addEventListener('click', () => {
        ui.oralSubject = b.dataset.os;
        ui.oralExaminer = 'ALL';
        ui.oralIdx = 0;
        ui.oralRevealed = false;
        renderOral();
      })
    );
    document.getElementById('o-exam').addEventListener('change', (e) => { ui.oralExaminer = e.target.value; ui.oralIdx = 0; ui.oralRevealed = false; renderOral(); });
    document.getElementById('o-filt').addEventListener('change', (e) => { ui.oralFilter = e.target.value; ui.oralIdx = 0; ui.oralRevealed = false; renderOral(); });

    if (cards.length > 0) {
      const c = cards[ui.oralIdx];
      document.getElementById('btn-timer').addEventListener('click', startOralTimer);
      const rev = document.getElementById('oral-reveal');
      if (rev) rev.addEventListener('click', () => { ui.oralRevealed = true; renderOral(); });
      app.querySelectorAll('[data-rate]').forEach((b) =>
        b.addEventListener('click', () => {
          state.oralStatus[c.id] = b.dataset.rate;
          saveState();
          ui.oralRevealed = false;
          ui.oralIdx = (ui.oralIdx + 1) % cards.length;
          renderOral();
        })
      );
      document.getElementById('oral-prev').addEventListener('click', () => { ui.oralIdx = (ui.oralIdx - 1 + cards.length) % cards.length; ui.oralRevealed = false; renderOral(); });
      document.getElementById('oral-next').addEventListener('click', () => { ui.oralIdx = (ui.oralIdx + 1) % cards.length; ui.oralRevealed = false; renderOral(); });
      document.getElementById('oral-rand').addEventListener('click', () => { ui.oralIdx = Math.floor(Math.random() * cards.length); ui.oralRevealed = false; renderOral(); });
    }
  }

  // ==================== TAB 5: SYNC & SETTINGS ====================
  function encodeSync() {
    const json = JSON.stringify(state);
    return btoa(unescape(encodeURIComponent(json)));
  }

  function decodeSync(code) {
    const json = decodeURIComponent(escape(atob(code.trim())));
    return Object.assign(defaultState(), JSON.parse(json));
  }

  function renderSync() {
    const code = encodeSync();
    const totalMc = DATA.subjects.reduce((a, s) => a + s.mc.length, 0);
    const totalOral = DATA.subjects.reduce((a, s) => a + s.oral.length, 0);
    app.innerHTML = `
      <div class="card">
        <h2 style="margin-top:0">📲 Установка на телефон (Оффлайн для Норвегии!)</h2>
        <p class="muted">
          • <b>iPhone (Safari):</b> кнопка «Поделиться» → <b>«На экран Домой»</b><br/>
          • <b>Android (Chrome):</b> меню ⋮ → <b>«Установить приложение»</b><br/>
          После одного открытия все <b>${totalMc} вопросов</b>, <b>${totalOral} карточек комиссии</b>, конспекты и 53-дневный план кэшируются в телефон и работают <b>100% без интернета</b> (в самолёте и горах!).
        </p>
      </div>

      <div class="card">
        <h2 style="margin-top:0">🔄 Синхронизация Телефон ↔ Ноутбук</h2>
        <p class="muted">Скопируй код на одном устройстве (через Telegram Избранное) и вставь на другом — перенесутся все галочки плана, ошибки квизов и рейтинги устных карточек.</p>
        <textarea id="sync-out" rows="3" readonly style="width:100%;font-family:monospace;font-size:12px">${esc(code)}</textarea>
        <div class="row" style="margin:8px 0 16px">
          <button id="btn-copy-sync" class="btn primary">📋 Скопировать мой код</button>
          <span id="copy-msg" class="muted"></span>
        </div>
        <textarea id="sync-in" rows="3" placeholder="Вставь сюда код с другого устройства..." style="width:100%;font-family:monospace;font-size:12px"></textarea>
        <div class="row" style="margin-top:8px">
          <button id="btn-import-sync" class="btn good">📥 Загрузить прогресс</button>
          <span id="imp-msg" class="muted"></span>
        </div>
      </div>

      <div class="card">
        <h2 style="margin-top:0">🔒 Локальный PIN-код (по желанию)</h2>
        <p class="muted">Текущий статус: <b>${state.pin ? 'Включён' : 'Отключён'}</b></p>
        <div class="row">
          <input id="pin-set-inp" type="password" inputmode="numeric" maxlength="8" placeholder="Новый PIN (пусто = выкл)" />
          <button id="btn-save-pin" class="btn">Сохранить PIN</button>
        </div>
      </div>

      <div class="card">
        <h2 style="margin-top:0">🧹 Сброс</h2>
        <button id="btn-reset-all" class="btn bad">Сбросить весь прогресс на этом устройстве</button>
      </div>
    `;

    document.getElementById('btn-copy-sync').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code);
        document.getElementById('copy-msg').textContent = '✅ Скопировано!';
      } catch {
        document.getElementById('sync-out').select();
        document.execCommand('copy');
        document.getElementById('copy-msg').textContent = '✅ Скопировано!';
      }
    });

    document.getElementById('btn-import-sync').addEventListener('click', () => {
      try {
        const v = document.getElementById('sync-in').value;
        state = decodeSync(v);
        saveState();
        document.getElementById('imp-msg').textContent = '✅ Прогресс загружен!';
        setTimeout(() => renderSync(), 500);
      } catch {
        document.getElementById('imp-msg').textContent = '❌ Неверный код синхронизации.';
      }
    });

    document.getElementById('btn-save-pin').addEventListener('click', () => {
      state.pin = document.getElementById('pin-set-inp').value.trim();
      saveState();
      renderSync();
    });

    document.getElementById('btn-reset-all').addEventListener('click', () => {
      if (confirm('Точно сбросить все галочки, квизы и карточки на этом устройстве?')) {
        state = defaultState();
        saveState();
        renderSync();
      }
    });
  }

  // ==================== NAVIGATION & BOOT ====================
  function setTab(tab) {
    stopOralTimer();
    ui.tab = tab;
    state.lastTab = tab;
    saveState();
    document.querySelectorAll('[data-tab]').forEach((b) =>
      b.classList.toggle('active', b.dataset.tab === tab)
    );
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (tab === 'plan') renderPlan();
    else if (tab === 'notes') renderNotes();
    else if (tab === 'quiz') renderQuiz();
    else if (tab === 'oral') renderOral();
    else if (tab === 'sync') renderSync();
  }

  window.__go = (tab, subjId) => {
    if (tab === 'notes') {
      ui.notesSubject = subjId;
      ui.notesDocId = getSubject(subjId).docs[0].id;
    } else if (tab === 'quiz') {
      ui.quizSubject = subjId;
      ui.quizTopic = 'ALL';
      ui.quizSession = null;
    } else if (tab === 'oral') {
      ui.oralSubject = subjId;
      ui.oralExaminer = 'ALL';
      ui.oralIdx = 0;
      ui.oralRevealed = false;
    }
    setTab(tab);
  };

  document.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => setTab(b.dataset.tab))
  );

  // PIN lock check
  if (state.pin) {
    const ov = document.getElementById('pin-overlay');
    const inp = document.getElementById('pin-input');
    const err = document.getElementById('pin-err');
    ov.classList.remove('hidden');
    const unlock = () => {
      if (inp.value === state.pin) ov.classList.add('hidden');
      else err.textContent = 'Неверный PIN';
    };
    document.getElementById('pin-unlock').addEventListener('click', unlock);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
  }

  // Register Service Worker for 100% offline Norway support
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then(() => {
      const p = document.getElementById('offline-pill');
      if (p) p.textContent = '✅ Оффлайн-кэш активен';
    }).catch(() => {});
  }

  setTab(ui.tab);
})();
