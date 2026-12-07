/* =========================================================
   制片舱 · 学习站应用逻辑
   仅保留：课程 / 流程 / 复习 / 工具 / 术语
   ========================================================= */
(function () {
  'use strict';

  var DATA = window.PS_DATA;
  var PUBLIC = !!window.PS_PUBLIC;
  var STORE = 'producer-station-learning-v1';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var nf = new Intl.NumberFormat('zh-CN');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function money(n) { return '¥' + nf.format(Math.round(n || 0)); }
  function wan(n) {
    var v = Number(n) || 0;
    if (Math.abs(v) >= 10000) return (v / 10000).toFixed(2).replace(/\.00$/, '') + ' 亿';
    return nf.format(Math.round(v)) + ' 万';
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toFileURL(p) {
    var parts = String(p).replace(/\\/g, '/').split('/');
    var drive = parts.shift();
    return 'file:///' + drive + '/' + parts.map(encodeURIComponent).join('/');
  }
  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }
  function download(filename, text, type) {
    var blob = new Blob(['\ufeff' + text], { type: type || 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
  }
  function csv(rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? '' : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  }

  /* ---------- 状态 ---------- */
  function defaultState() {
    return {
      version: 2,
      theme: 'light',
      progress: { days: {} },
      tools: {
        budget: clone(DATA.defaults.budget),
        schedule: clone(DATA.defaults.schedule),
        recoup: clone(DATA.defaults.recoup)
      },
      ui: { glossaryCat: '全部' }
    };
  }
  function loadState() {
    var base = defaultState();
    try {
      var raw = localStorage.getItem(STORE);
      if (!raw) return base;
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return base;
      if (s.theme === 'dark') base.theme = 'dark';
      if (s.progress && s.progress.days) base.progress = s.progress;
      if (s.tools) {
        ['budget', 'schedule', 'recoup'].forEach(function (k) {
          if (s.tools[k] && typeof s.tools[k] === 'object') base.tools[k] = Object.assign(base.tools[k], s.tools[k]);
        });
      }
      if (s.ui && s.ui.glossaryCat) base.ui.glossaryCat = s.ui.glossaryCat;
      return base;
    } catch (e) { return base; }
  }
  var state = loadState();
  var openUnits = {};
  var currentRoute = 'home';

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* ignore */ }
    updateRail();
  }
  function dayData(id) {
    var key = String(id);
    if (!state.progress.days[key]) state.progress.days[key] = { learned: [], quiz: { answers: {}, best: 0 }, task: false };
    var d = state.progress.days[key];
    if (!Array.isArray(d.learned)) d.learned = [];
    if (!d.quiz) d.quiz = { answers: {}, best: 0 };
    if (!d.quiz.answers) d.quiz.answers = {};
    return d;
  }
  function quizStats(dayId) {
    var d = dayData(dayId);
    var c = DATA.course.find(function (x) { return x.id === +dayId; });
    var correct = 0, answered = 0;
    c.quiz.forEach(function (q, i) {
      if (d.quiz.answers[i] != null) {
        answered++;
        if (d.quiz.answers[i] === q.answer) correct++;
      }
    });
    return { correct: correct, answered: answered, total: c.quiz.length, best: d.quiz.best || 0 };
  }
  function dayPercent(id) {
    var c = DATA.course.find(function (x) { return x.id === +id; });
    var d = dayData(id), q = quizStats(id);
    var learned = c.units.filter(function (u) { return d.learned.indexOf(u.id) > -1; }).length;
    return Math.round((learned / c.units.length) * 65 + (q.best / q.total) * 25 + (d.task ? 10 : 0));
  }
  function dayComplete(id) {
    var c = DATA.course.find(function (x) { return x.id === +id; });
    var d = dayData(id), q = quizStats(id);
    return c.units.every(function (u) { return d.learned.indexOf(u.id) > -1; }) && q.best >= Math.ceil(q.total * 0.75) && !!d.task;
  }
  function overallPercent() {
    var sum = 0;
    DATA.course.forEach(function (c) { sum += dayPercent(c.id); });
    return Math.round(sum / DATA.course.length);
  }
  function learnedCount() {
    var n = 0;
    DATA.course.forEach(function (c) { n += dayData(c.id).learned.length; });
    return n;
  }
  function bestTotal() {
    var n = 0;
    DATA.course.forEach(function (c) { n += quizStats(c.id).best; });
    return n;
  }
  function reviewTotals() {
    var answered = 0, correct = 0, total = 0;
    DATA.course.forEach(function (c) {
      var q = quizStats(c.id);
      answered += q.answered; correct += q.correct; total += q.total;
    });
    return { answered: answered, correct: correct, total: total };
  }
  function nextDay() {
    for (var i = 0; i < DATA.course.length; i++) {
      if (!dayComplete(DATA.course[i].id)) return DATA.course[i];
    }
    return DATA.course[DATA.course.length - 1];
  }
  function nextUnit(day) {
    var d = dayData(day.id);
    return day.units.find(function (u) { return d.learned.indexOf(u.id) === -1; }) || day.units[0];
  }

  /* ---------- 通用 ---------- */
  function ringSVG(value, size, stroke) {
    size = size || 104; stroke = stroke || 8;
    var r = (size - stroke) / 2, c = 2 * Math.PI * r;
    var off = c * (1 - clamp(value, 0, 100) / 100);
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--red)" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + off + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '</svg>';
  }
  function pageHead(eyebrow, title, lead, side) {
    return '<div class="page-head"><div><span class="eyebrow">' + esc(eyebrow) + '</span><h2>' + title + '</h2>' +
      (lead ? '<p class="lead">' + lead + '</p>' : '') + '</div>' +
      (side ? '<div class="page-head-side">' + side + '</div>' : '') + '</div>';
  }
  function field(id, label, unit, value, step) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + (unit ? ' <span class="unit">(' + esc(unit) + ')</span>' : '') + '</label>' +
      '<input class="input" type="number" id="' + id + '" value="' + value + '" step="' + (step || '1') + '" min="0" inputmode="decimal"></div>';
  }

  /* ---------- 路由 ---------- */
  var TITLES = {
    home: '总览', course: '学习路径', flow: '流程地图', review: '复习自测',
    tools: '制片工具箱', glossary: '术语词典'
  };
  var VIEWS = {};
  function parseHash() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    return { name: parts[0] || 'home', param: parts[1] || '' };
  }
  function render(opts) {
    opts = opts || {};
    var r = parseHash();
    currentRoute = r.name;
    var view = VIEWS[r.name] || VIEWS.home;
    var out;
    try { out = view(r.param); } catch (e) {
      out = { html: '<div class="card"><h2>页面加载出错</h2><p class="small">' + esc(e.message) + '</p></div>' };
    }
    $('#view').innerHTML = out.html;
    if (out.mount) out.mount();
    var title = TITLES[r.name] || '总览';
    if (r.name === 'day') {
      var c = DATA.course.find(function (x) { return x.id === +r.param; });
      if (c) title = 'Day ' + c.id + ' · ' + c.title;
    }
    $('#page-eyebrow').textContent = r.name === 'day' ? 'COURSE' : 'PRODUCER STATION';
    $('#page-title').textContent = title;
    document.title = title + ' · 制片舱';
    $$('.nav-item').forEach(function (a) {
      var route = a.getAttribute('data-route');
      a.classList.toggle('active', route === r.name || (r.name === 'day' && route === 'course'));
    });
    if (!opts.keepScroll) window.scrollTo(0, 0);
    updateRail();
  }
  function rerender() {
    var y = window.scrollY;
    render({ keepScroll: true });
    window.scrollTo(0, y);
  }
  function updateRail() {
    var p = overallPercent();
    var rp = $('#rail-percent'), rb = $('#rail-bar');
    if (rp) rp.textContent = p + '%';
    if (rb) rb.style.width = p + '%';
  }

  /* ---------- 总览 ---------- */
  VIEWS.home = function () {
    var nd = nextDay(), nu = nextUnit(nd), op = overallPercent();
    var done = DATA.course.filter(function (c) { return dayComplete(c.id); }).length;
    var daysHTML = DATA.course.map(function (d) {
      var p = dayPercent(d.id);
      return '<a class="day-tile' + (dayComplete(d.id) ? ' done' : '') + '" href="#/day/' + d.id + '">' +
        '<span class="n">' + d.day + '</span><h4>' + esc(d.title) + '</h4><p>' + esc(d.subtitle) + '</p>' +
        '<div class="progress"><i style="width:' + p + '%"></i></div><div class="pct">' + p + '% · ' + d.units.length + ' 单元</div></a>';
    }).join('');
    var pipeline = DATA.flow.map(function (f) { return '<a href="#/day/' + f.day + '">' + esc(f.name) + '</a>'; }).join('<span>→</span>');

    return {
      html:
        '<section class="hero"><div class="hero-copy">' +
        '<span class="eyebrow">5-DAY PRODUCER LAB</span>' +
        '<h2>把制片，<br>从一句话学到<em>上映</em>。</h2>' +
        '<p class="hero-sub">5 天、40 个知识单元：从项目策划、融资、制作、宣发到电影节与回收，搭起制片人的完整知识框架。不是“看完就算”，每天都留下一个可执行的交付物。</p>' +
        '<div class="hero-actions"><a class="btn" href="#/day/' + nd.id + '">开始 Day ' + nd.id + ' · ' + esc(nd.title) + '</a>' +
        '<a class="btn ghost" href="#/course">看学习路径</a><a class="btn ghost" href="#/review">复习自测</a></div>' +
        '<div class="hero-meta"><div><b>5</b><span>天课程</span></div><div><b>40</b><span>个知识单元</span></div><div><b>20</b><span>道自测</span></div><div><b>4</b><span>个配套工具</span></div></div>' +
        '</div><div class="hero-visual"><div class="callsheet">' +
        '<div class="callsheet-top"><span>PRODUCER STATION</span><b>NO. 001</b></div>' +
        '<div class="callsheet-title">今日学习<small>STUDY CALL SHEET</small></div>' +
        '<dl class="cs-rows">' +
        '<div class="cs-row"><dt>课程</dt><dd>5 天制片基础</dd></div>' +
        '<div class="cs-row"><dt>单元</dt><dd>' + esc(nd.day) + ' · ' + esc(nd.title) + '</dd></div>' +
        '<div class="cs-row"><dt>目标</dt><dd>完成「' + esc(nu.title.split('：')[0]) + '」</dd></div>' +
        '<div class="cs-row"><dt>方法</dt><dd>看 → 记 → 练 → 测</dd></div>' +
        '<div class="cs-row"><dt>备注</dt><dd>先完成，再完美。</dd></div>' +
        '</dl><div class="cs-stamp">IN PROGRESS</div><div class="cs-bars"><i></i><i></i><i></i><i></i></div>' +
        '</div></div></section>' +

        '<div class="stat-strip">' +
        '<div class="stat"><b>' + op + '<small>%</small></b><span>课程总进度</span></div>' +
        '<div class="stat"><b>' + learnedCount() + '<small>/40</small></b><span>已掌握知识单元</span></div>' +
        '<div class="stat"><b>' + bestTotal() + '<small>/20</small></b><span>自测最佳题数</span></div>' +
        '<div class="stat"><b>' + done + '<small>/5</small></b><span>已完成天数</span></div></div>' +

        '<div class="home-grid">' +
        '<article class="card focus-card"><div class="focus-head"><div><span class="eyebrow">NEXT LESSON</span>' +
        '<h3>Day ' + nd.id + ' · ' + esc(nd.title) + '</h3></div><span class="tag red">下一课</span></div>' +
        '<p class="focus-desc">' + esc(nd.desc) + '</p>' +
        '<div class="progress"><i style="width:' + dayPercent(nd.id) + '%"></i></div>' +
        '<div class="small muted">下一单元：' + esc(nu.no) + ' ' + esc(nu.title) + ' · ' + nu.min + ' 分钟</div>' +
        '<div class="focus-actions"><a class="btn sm" href="#/day/' + nd.id + '">进入课程</a>' +
        '<a class="btn ghost sm" href="#/flow">看流程地图</a></div></article>' +
        '<article class="card"><div class="focus-head"><div><span class="eyebrow">PRODUCTION FLOW</span><h3>七个阶段</h3></div>' +
        '<a class="small muted" href="#/flow">全部 →</a></div>' +
        '<p class="small" style="color:var(--ink-2);line-height:1.8">制片不是一条直线：开发、融资、筹备、拍摄、后期、宣发、回收互相牵制。先知道每一段要交什么，再学怎么交。</p>' +
        '<div class="pipeline" style="margin-top:16px">' + pipeline + '</div></article></div>' +

        '<section class="sec"><div class="sec-head"><h3>5 天，搭起制片人的骨架</h3><span class="sec-no">ROADMAP / 01—05</span></div>' +
        '<div class="day-strip">' + daysHTML + '</div></section>' +

        '<div class="home-grid">' +
        '<article class="card"><div class="sec-head" style="margin-bottom:12px"><h3 style="font-size:20px">怎么学</h3><span class="sec-no">METHOD</span></div>' +
        '<div class="gap-mini">' +
        '<div class="gap-mini-row"><div class="t">看 · 建立体感<small>先看视频，不必逐字记笔记。</small></div><div class="v">1</div></div>' +
        '<div class="gap-mini-row"><div class="t">记 · 抓住重点<small>每单元勾出 3 个能立刻用上的点。</small></div><div class="v">2</div></div>' +
        '<div class="gap-mini-row"><div class="t">练 · 留下交付物<small>完成实战任务，形成作品或模板。</small></div><div class="v">3</div></div>' +
        '<div class="gap-mini-row"><div class="t">测 · 验证理解<small>4 道自测 ≥ 75% 再进入下一天。</small></div><div class="v">4</div></div>' +
        '</div></article>' +
        '<article class="card"><div class="sec-head" style="margin-bottom:6px"><h3 style="font-size:20px">把账算明白</h3><span class="sec-no">TOOLKIT</span></div>' +
        '<a class="tool-mini" href="#/tools"><span class="glyph">01</span><span><b>短视频预算</b><small>单条成本 · 报价 · 毛利</small></span><span class="go">→</span></a>' +
        '<a class="tool-mini" href="#/tools"><span class="glyph">02</span><span><b>批量视频排期</b><small>产能 · WIP · 瓶颈</small></span><span class="go">→</span></a>' +
        '<a class="tool-mini" href="#/tools"><span class="glyph">03</span><span><b>票房分账</b><small>回本票房 · 回收瀑布</small></span><span class="go">→</span></a>' +
        '</article></div>' +

        '<div class="quote-card"><span class="qmark">“</span><div><p>制片人的专业性，一半在片场，一半在表格里。懂创作的人很多，能把创作装进预算、排期和交付里的人很少。</p><cite>—— 制片舱 · 学习手记</cite></div></div>'
    };
  };

  /* ---------- 学习路径 ---------- */
  VIEWS.course = function () {
    var nd = nextDay();
    var list = DATA.course.map(function (d) {
      var p = dayPercent(d.id);
      return '<a class="course-card" href="#/day/' + d.id + '">' +
        '<div class="course-index"><b>' + ('0' + d.id) + '</b><span>DAY</span></div>' +
        '<div class="course-body"><h3>' + esc(d.title) + ' <span class="tag">' + esc(d.en) + '</span></h3>' +
        '<div class="sub">' + esc(d.subtitle) + '</div><p class="desc">' + esc(d.desc) + '</p>' +
        '<div class="units-preview">' + d.units.slice(0, 3).map(function (u) { return '<span>' + esc(u.title) + '</span>'; }).join('') +
        '<span>+ ' + (d.units.length - 3) + ' 个单元</span></div></div>' +
        '<div class="course-side"><div><div class="pct">' + p + '<small>%</small></div><div class="meta">' + d.units.length + ' 单元 · ' + d.quiz.length + ' 自测</div></div>' +
        '<div class="meta">' + esc(d.duration) + '<br>' + (dayComplete(d.id) ? '已完成 ✓' : '进行中') + '</div></div></a>';
    }).join('');
    return {
      html: pageHead('5-DAY ROADMAP', '学习路径', '25 小时课程不是“看完就算”。每一天按「看 → 记 → 练 → 测」走一遍，最后留下一个可展示的交付物。',
        '<a class="btn" href="#/day/' + nd.id + '">继续 Day ' + nd.id + ' →</a>') +
        '<div class="card" style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">' +
        '<div style="flex:1;min-width:220px"><div style="display:flex;justify-content:space-between;margin-bottom:8px"><span class="small muted">总进度</span><b class="mono" style="font-size:12px">' + overallPercent() + '%</b></div>' +
        '<div class="progress"><i style="width:' + overallPercent() + '%"></i></div></div>' +
        '<div class="small muted">视频在本机 E 盘 · 每节约 5 小时 · 可 1.25–1.5 倍速观看</div></div>' +
        '<div class="learn-steps">' +
        '<div class="learn-step"><span class="k">STEP 01</span><b>看</b><p>先看视频建立体感，不必逐字记笔记。</p></div>' +
        '<div class="learn-step"><span class="k">STEP 02</span><b>记</b><p>每单元勾出 3 个能立刻用上的点。</p></div>' +
        '<div class="learn-step"><span class="k">STEP 03</span><b>练</b><p>完成实战任务，留下可展示的交付物。</p></div>' +
        '<div class="learn-step"><span class="k">STEP 04</span><b>测</b><p>4 道自测 ≥ 75%，再进入下一天。</p></div>' +
        '</div>' +
        '<section class="sec"><div class="sec-head"><h3>课程清单</h3><span class="sec-no">05 DAYS / 40 UNITS</span></div><div class="course-list">' + list + '</div></section>' +
        '<div class="insight-box" style="margin-top:28px"><b>怎么用这套课：</b>先按顺序看 Day 1–2，建立“项目 + 钱”的框架；Day 3 重点看筹备、通告、成本与后期；Day 4–5 放在项目接近完成时看。每学完一天，用当天任务产出一个文件。</div>'
    };
  };

  /* ---------- 单日课程 ---------- */
  VIEWS.day = function (param) {
    var day = DATA.course.find(function (x) { return x.id === +param; }) || DATA.course[0];
    var d = dayData(day.id), p = dayPercent(day.id), q = quizStats(day.id);
    var hasOpen = day.units.some(function (u) { return openUnits[u.id] !== undefined; });
    if (!hasOpen) openUnits[day.units[0].id] = true;

    var unitsHTML = day.units.map(function (u) {
      var learned = d.learned.indexOf(u.id) > -1;
      var open = openUnits[u.id] === true;
      return '<article class="unit' + (open ? ' open' : '') + (learned ? ' is-learned' : '') + '" data-unit="' + u.id + '">' +
        '<div class="unit-head"><button class="unit-toggle" data-action="toggle-unit" data-day="' + day.id + '" data-unit="' + u.id + '" aria-expanded="' + open + '">' +
        '<span class="unit-no">' + u.no + '</span><span class="unit-title">' + esc(u.title) + '</span></button>' +
        '<span class="unit-min">' + u.min + ' min</span>' +
        '<button class="unit-check" data-action="toggle-learn" data-day="' + day.id + '" data-unit="' + u.id + '" aria-label="标记掌握" title="标记已掌握">✓</button>' +
        '<span class="unit-chevron">›</span></div>' +
        '<div class="unit-body"><ul>' + u.points.map(function (pt) { return '<li>' + esc(pt) + '</li>'; }).join('') + '</ul>' +
        '<div class="unit-note"><b>制片人提示</b>' + esc(u.note) + '</div>' +
        '<div class="unit-action"><b>落地动作</b><span>' + esc(u.action) + '</span></div></div></article>';
    }).join('');

    var quizHTML = day.quiz.map(function (qq, qi) {
      var answered = d.quiz.answers[qi] != null, chosen = d.quiz.answers[qi];
      var opts = qq.options.map(function (o, oi) {
        var cls = '';
        if (answered && oi === qq.answer) cls = ' correct';
        if (answered && chosen === oi && chosen !== qq.answer) cls = ' wrong';
        return '<button class="option' + cls + '" data-action="answer" data-day="' + day.id + '" data-q="' + qi + '" data-i="' + oi + '"' +
          (answered ? ' disabled' : '') + '><span class="ol">' + String.fromCharCode(65 + oi) + '</span><span>' + esc(o) + '</span></button>';
      }).join('');
      return '<div class="q" data-q="' + qi + '"><div class="q-title"><span class="qn">Q' + (qi + 1) + '</span><span>' + esc(qq.q) + '</span></div>' +
        '<div class="options">' + opts + '</div>' +
        '<div class="explain' + (answered ? ' show' : '') + '">正确答案：' + String.fromCharCode(65 + qq.answer) + ' · ' + esc(qq.explain) + '</div></div>';
    }).join('');

    var prev = DATA.course.find(function (x) { return x.id === day.id - 1; });
    var next = DATA.course.find(function (x) { return x.id === day.id + 1; });
    var video = PUBLIC
      ? '<div class="video-banner"><span class="tag amber">VIDEO</span><div class="vi"><b>课程视频仅本地学习使用</b><small>公开版不包含 5 节课程视频文件（版权与体积原因）。</small></div></div>'
      : '<div class="video-banner"><button class="play" data-action="play-video" data-day="' + day.id + '" aria-label="播放课程">▶</button>' +
        '<div class="vi"><b>' + esc(day.file) + '</b><small>' + esc(day.video) + '</small></div>' +
        '<div class="vb-actions"><button class="btn sm" data-action="play-video" data-day="' + day.id + '">浏览器播放</button>' +
        '<button class="btn ghost sm" data-action="copy-path" data-path="' + esc(day.video) + '">复制路径</button></div></div>';

    return {
      html:
        '<div style="margin-bottom:14px"><a class="small muted" href="#/course">← 返回学习路径</a></div>' +
        '<section class="day-hero" data-day="0' + day.id + '">' +
        '<div class="day-hero-top"><span class="day-badge">' + day.day + '</span><span class="tag">' + esc(day.en) + '</span><span class="tag">' + esc(day.duration) + '</span>' +
        (dayComplete(day.id) ? '<span class="tag green">已完成</span>' : '') + '</div>' +
        '<h2>' + esc(day.title) + '</h2><p class="sub">' + esc(day.desc) + '</p>' +
        '<div class="day-meta"><span><b>' + day.units.length + '</b> 个知识单元</span><span><b>' + day.quiz.length + '</b> 道自测</span><span><b>' + day.task.criteria.length + '</b> 条验收标准</span><span><b>约 ' + Math.round(day.minutes / 60) + '</b> 小时视频</span></div>' +
        '<div class="day-hero-actions">' + (PUBLIC ? '<span class="tag amber">课程视频仅本地</span>' : '<button class="btn" data-action="play-video" data-day="' + day.id + '">▶ 播放课程</button>') +
        '<a class="btn ghost" href="#/review">去复习自测</a></div>' +
        '<div class="day-progress-line"><div class="progress"><i id="day-progress-bar" style="width:' + p + '%"></i></div><span id="day-progress-text">' + p + '%</span></div></section>' +

        '<section class="sec"><div class="sec-head"><h3>学完这一天，你应该能</h3><span class="sec-no">OBJECTIVES</span></div>' +
        '<div class="goal-grid">' + day.goals.map(function (g, i) {
          return '<div class="goal-item"><span class="gn">0' + (i + 1) + '</span><p>' + esc(g) + '</p></div>';
        }).join('') + '</div></section>' +

        video +

        '<section class="sec"><div class="sec-head"><h3>知识地图</h3><span class="sec-no">' + day.units.length + ' UNITS · 点击展开</span></div>' +
        '<div class="unit-list">' + unitsHTML + '</div></section>' +

        '<section class="sec"><div class="task-card"><div class="task-head"><div><div class="task-kicker">FIELD ASSIGNMENT</div><h3>' + esc(day.task.title) + '</h3>' +
        '<p class="task-desc">' + esc(day.task.desc) + '</p></div><span class="tag ink">动手</span></div>' +
        '<div class="task-cols"><div class="task-col"><h4>交付物</h4><p class="small">' + esc(day.task.deliverable) + '</p></div>' +
        '<div class="task-col"><h4>验收标准</h4><ul>' + day.task.criteria.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div></div>' +
        '<div class="task-check"><input type="checkbox" id="task-' + day.id + '" data-action="toggle-task" data-day="' + day.id + '"' + (d.task ? ' checked' : '') + '>' +
        '<label for="task-' + day.id + '">我已完成这项实战任务，并保存了交付物</label></div></div></section>' +

        '<section class="sec"><div class="quiz"><div class="quiz-top"><h3>自测 · ' + day.quiz.length + ' 题</h3>' +
        '<div class="quiz-score" id="quiz-score">已答 <b>' + q.answered + '</b>/' + q.total + ' · 最佳 <b>' + q.best + '</b></div></div>' +
        quizHTML +
        '<div class="quiz-foot"><span class="result">答对 ' + Math.ceil(q.total * 0.75) + ' 题即可通过这一天。</span>' +
        '<button class="btn ghost sm" data-action="quiz-reset" data-day="' + day.id + '">重做自测</button></div></div></section>' +

        '<div class="insight-box" style="margin-top:24px"><b>学完这一天的建议：</b>把任务交付物存进一个固定文件夹，命名「Day0X-项目名-日期」。下一次做项目时，直接把它改成模板，而不是从零开始。</div>' +

        '<div class="day-nav">' + (prev ? '<a href="#/day/' + prev.id + '"><small>← PREVIOUS</small><b>Day ' + prev.id + ' · ' + esc(prev.title) + '</b></a>' : '<span></span>') +
        (next ? '<a class="next" href="#/day/' + next.id + '"><small>NEXT →</small><b>Day ' + next.id + ' · ' + esc(next.title) + '</b></a>' : '<a class="next" href="#/course"><small>NEXT →</small><b>回到学习路径</b></a>') +
        '</div>'
    };
  };

  /* ---------- 流程地图 ---------- */
  VIEWS.flow = function () {
    var cards = DATA.flow.map(function (f) {
      return '<a class="flow-step" href="#/day/' + f.day + '">' +
        '<div class="flow-top"><span class="flow-no">' + f.no + '</span><span class="flow-en">' + esc(f.en) + '</span></div>' +
        '<h3>' + esc(f.name) + '</h3><p class="flow-q">' + esc(f.question) + '</p>' +
        '<div class="flow-deliver"><b>交付物</b>' + f.deliver.map(function (d) { return '<span>' + esc(d) + '</span>'; }).join('') + '</div>' +
        '<div class="tags">' + f.keys.map(function (k) { return '<span class="tag">' + esc(k) + '</span>'; }).join('') + '</div>' +
        '<span class="flow-link">去 Day ' + f.day + ' →</span></a>';
    }).join('');
    return {
      html: pageHead('PRODUCTION FLOW', '流程地图', '一个项目从开发到回收，要经过七个阶段。每个阶段都有明确的交付物；先知道“交什么”，再学“怎么做”。',
        '<a class="btn ghost" href="#/course">回到课程</a>') +
        '<div class="insight-box"><b>不要把它当成一条直线：</b>开发期要预判融资，拍摄期要预判后期，宣发期要回看定位。制片人的工作，是在每个阶段为下一阶段留余地。</div>' +
        '<div class="flow-grid" style="margin-top:18px">' + cards + '</div>' +
        '<div class="quote-card" style="margin-top:28px"><span class="qmark">“</span><div><p>项目不是“拍完就结束”，而是“交到观众手里、钱回到投资人手里”才算闭环。流程地图的价值，是让你在任何一个节点都知道下一步是什么。</p><cite>—— 流程地图笔记</cite></div></div>'
    };
  };

  /* ---------- 复习自测 ---------- */
  function reviewQuestion(day, qq, qi) {
    var d = dayData(day.id);
    var answered = d.quiz.answers[qi] != null, chosen = d.quiz.answers[qi];
    var opts = qq.options.map(function (o, oi) {
      var cls = '';
      if (answered && oi === qq.answer) cls = ' correct';
      if (answered && chosen === oi && chosen !== qq.answer) cls = ' wrong';
      return '<button class="option' + cls + '" data-action="answer" data-day="' + day.id + '" data-q="' + qi + '" data-i="' + oi + '"' +
        (answered ? ' disabled' : '') + '><span class="ol">' + String.fromCharCode(65 + oi) + '</span><span>' + esc(o) + '</span></button>';
    }).join('');
    return '<div class="q" data-q="' + qi + '"><div class="q-title"><span class="qn">Q' + (qi + 1) + '</span><span>' + esc(qq.q) + '</span></div>' +
      '<div class="options">' + opts + '</div>' +
      '<div class="explain' + (answered ? ' show' : '') + '">正确答案：' + String.fromCharCode(65 + qq.answer) + ' · ' + esc(qq.explain) + '</div></div>';
  }
  VIEWS.review = function () {
    var t = reviewTotals();
    var days = DATA.course.map(function (day) {
      var q = quizStats(day.id);
      return '<section class="review-day"><div class="review-head"><div><span class="eyebrow">DAY 0' + day.id + '</span><h3>' + esc(day.title) + '</h3></div>' +
        '<div class="review-score" id="review-score-' + day.id + '">已答 ' + q.answered + '/' + q.total + ' · 答对 ' + q.correct + '</div></div>' +
        '<div class="quiz" style="border-top:1px solid var(--line)">' + day.quiz.map(function (qq, qi) { return reviewQuestion(day, qq, qi); }).join('') + '</div></section>';
    }).join('');
    return {
      html: pageHead('REVIEW', '复习自测', '把 5 天的 20 道题放在一起，随时回来测。答错会显示解析；答对不代表记住，隔几天再测一次。',
        '<button class="btn ghost" data-action="review-reset">重做全部</button>') +
        '<div class="card" style="display:flex;gap:28px;align-items:center;flex-wrap:wrap">' +
        '<div class="ring-wrap">' + ringSVG(t.total ? Math.round(t.correct / t.total * 100) : 0, 104, 8) +
        '<div class="ring-val">' + (t.total ? Math.round(t.correct / t.total * 100) : 0) + '<small>% 正确</small></div></div>' +
        '<div><div class="eyebrow">TOTAL</div><h3 id="review-total" style="font:600 24px var(--serif);margin:7px 0 4px">已答 ' + t.answered + ' / ' + t.total + ' 题 · 答对 ' + t.correct + '</h3>' +
        '<p class="small muted">答对 ' + t.correct + ' 题。全部答完后，最佳成绩会记入学习进度。</p></div>' +
        '<div style="margin-left:auto"><a class="btn sm" href="#/course">回到学习路径</a></div></div>' +
        '<div class="review-list" style="margin-top:18px">' + days + '</div>'
    };
  };

  /* ---------- 工具箱 ---------- */
  function budgetValues() {
    var b = state.tools.budget;
    return {
      count: num(b.count), shootDays: num(b.shootDays),
      staff: (b.staff || []).map(function (s) { return { role: s.role, n: num(s.n), pay: num(s.pay) }; }),
      venue: num(b.venue), gear: num(b.gear), meal: num(b.meal),
      props: num(b.props), actor: num(b.actor),
      edit: num(b.edit), pack: num(b.pack), voice: num(b.voice),
      mgmt: num(b.mgmt), tax: num(b.tax), margin: num(b.margin)
    };
  }
  function computeBudget(v) {
    v = v || budgetValues();
    var labor = v.staff.reduce(function (a, s) { return a + s.n * s.pay; }, 0);
    var shoot = v.shootDays * (v.venue + v.gear + v.meal) + v.count * (v.props + v.actor);
    var post = v.count * (v.edit + v.pack + v.voice);
    var subtotal = labor + shoot + post;
    var mgmt = subtotal * v.mgmt / 100;
    var tax = (subtotal + mgmt) * v.tax / 100;
    var total = subtotal + mgmt + tax;
    var per = v.count > 0 ? total / v.count : 0;
    var quote = v.margin < 100 ? per / (1 - v.margin / 100) : per;
    return { v: v, labor: labor, shoot: shoot, post: post, subtotal: subtotal, mgmt: mgmt, tax: tax, total: total, per: per, quote: quote, profit: (quote - per) * v.count, unitProfit: quote - per };
  }
  function budgetResultHTML(r) {
    var total = r.total || 1;
    var rows = [['人力', r.labor, 'c1'], ['拍摄', r.shoot, 'c2'], ['后期', r.post, 'c3'], ['管理税费', r.mgmt + r.tax, 'c4']];
    return '<div class="result-card"><div class="rc-kicker">MONTHLY BUDGET</div>' +
      '<div class="rc-main">' + money(r.total) + '<small>/ 月</small></div>' +
      '<div class="rc-sub">单条成本 ' + money(r.per) + ' · 建议报价 ' + money(r.quote) + '</div>' +
      '<div class="result-grid"><div><span>单条毛利</span><b class="green">' + money(r.unitProfit) + '</b></div>' +
      '<div><span>月度毛利</span><b class="green">' + money(r.profit) + '</b></div>' +
      '<div><span>目标毛利率</span><b>' + r.v.margin + '%</b></div>' +
      '<div><span>月产量</span><b>' + r.v.count + ' 条</b></div></div>' +
      '<div class="breakdown">' + rows.map(function (x) {
        var p = Math.round(x[1] / total * 100);
        return '<div class="bar-row"><span class="bl">' + x[0] + '</span><div class="track"><i class="' + x[2] + '" style="width:' + p + '%"></i></div><span class="bv">' + p + '% · ' + money(x[1]) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="rc-note">简化模型：人力按整月计，拍摄按天 / 条拆分，管理费与税费按比例计提。报价 = 单条成本 ÷ (1 − 毛利率)。</div>' +
      '<div class="rc-actions"><button class="btn" data-action="export" data-kind="budget">导出预算 CSV</button>' +
      '<button class="btn" data-action="tool-reset" data-tool="budget">恢复默认</button></div></div>';
  }
  function budgetFormHTML() {
    var b = state.tools.budget;
    var staffRows = (b.staff || []).map(function (s) {
      return '<tr class="staff-row" data-role="' + esc(s.role) + '"><td>' + esc(s.role) + '</td>' +
        '<td><input class="input s-n" type="number" min="0" step="1" value="' + s.n + '"></td>' +
        '<td><input class="input s-pay" type="number" min="0" step="500" value="' + s.pay + '"></td></tr>';
    }).join('');
    return '<form class="tool-form" id="budget-form" autocomplete="off"><h3>短视频月度预算</h3>' +
      '<p class="tf-desc">把“感觉贵”拆成可解释的科目。先填产量与拍摄天数，再调人力与单条成本。</p>' +
      '<div class="field-row-3">' + field('b-count', '月产量', '条', b.count) + field('b-shootDays', '拍摄天数', '天 / 月', b.shootDays) + field('b-margin', '目标毛利率', '%', b.margin) + '</div>' +
      '<div class="mini-table"><table><colgroup><col style="width:46%"><col style="width:16%"><col style="width:38%"></colgroup><thead><tr><th>人力</th><th>人数</th><th>月薪（元）</th></tr></thead><tbody>' + staffRows + '</tbody></table></div>' +
      '<div class="field-row-3">' + field('b-venue', '场地', '元 / 天', b.venue) + field('b-gear', '器材', '元 / 天', b.gear) + field('b-meal', '餐旅杂费', '元 / 天', b.meal) + '</div>' +
      '<div class="field-row-3">' + field('b-props', '道具', '元 / 条', b.props) + field('b-actor', '演员', '元 / 条', b.actor) + field('b-edit', '剪辑', '元 / 条', b.edit) + '</div>' +
      '<div class="field-row-3">' + field('b-pack', '包装', '元 / 条', b.pack) + field('b-voice', '配音', '元 / 条', b.voice) + field('b-mgmt', '管理费', '%', b.mgmt) + '</div>' +
      '<div class="field-row-3">' + field('b-tax', '税费及杂费', '%', b.tax) + '</div>' +
      '<p class="hint">提示：管理费按直接成本计提；税费为简化口径，实际按开票与纳税方式计算。</p></form>';
  }

  function scheduleValues() {
    var s = state.tools.schedule;
    return { target: num(s.target), workdays: num(s.workdays), cycle: num(s.cycle), buffer: num(s.buffer), caps: { script: num(s.caps.script), shoot: num(s.caps.shoot), edit: num(s.caps.edit), review: num(s.caps.review) } };
  }
  function computeSchedule(v) {
    v = v || scheduleValues();
    var demand = v.workdays > 0 ? v.target / v.workdays : 0;
    var names = { script: '脚本', shoot: '拍摄', edit: '剪辑', review: '审核' };
    var caps = Object.keys(v.caps).map(function (k) { return { key: k, name: names[k], cap: v.caps[k], effective: v.caps[k] * (1 - v.buffer / 100) }; });
    var bottleneck = caps.reduce(function (a, b) { return b.cap < a.cap ? b : a; }, caps[0]);
    var effective = bottleneck.effective;
    var gap = demand - effective;
    var wip = demand * v.cycle;
    var weeks = Math.max(1, Math.ceil(v.workdays / 5));
    var perWeek = v.target / weeks;
    var weekRows = [], cum = 0;
    for (var i = 1; i <= weeks; i++) {
      cum += perWeek;
      weekRows.push({ week: i, target: perWeek, shootDays: Math.min(5, v.workdays - (i - 1) * 5), daily: demand, cum: cum });
    }
    return { v: v, demand: demand, caps: caps, bottleneck: bottleneck, effective: effective, gap: gap, wip: wip, weeks: weeks, weekRows: weekRows, feasible: gap <= 0 };
  }
  function scheduleResultHTML(r) {
    var maxCap = Math.max.apply(null, r.caps.map(function (c) { return c.cap; }).concat([r.demand, 1]));
    return '<div class="result-card"><div class="rc-kicker">CAPACITY MODEL</div>' +
      '<div class="rc-main">' + r.effective.toFixed(1) + '<small>条 / 天 有效产能</small></div>' +
      '<div class="rc-sub">' + (r.feasible ? '目标可行 · 余量 ' + Math.abs(r.gap).toFixed(1) + ' 条 / 天' : '目标有缺口 · 差 ' + r.gap.toFixed(1) + ' 条 / 天') + '</div>' +
      '<div class="result-grid"><div><span>需求日产能</span><b>' + r.demand.toFixed(1) + ' 条</b></div>' +
      '<div><span>瓶颈环节</span><b class="red">' + r.bottleneck.name + '</b></div>' +
      '<div><span>在制 WIP</span><b>' + Math.round(r.wip) + ' 条</b></div>' +
      '<div><span>所需周期</span><b>' + r.v.cycle + ' 天 / 条</b></div></div>' +
      '<div class="breakdown">' + r.caps.map(function (c) {
        var p = Math.round(c.cap / maxCap * 100);
        return '<div class="bar-row"><span class="bl">' + c.name + '</span><div class="track"><i class="' + (c.key === r.bottleneck.key ? 'c2' : 'c1') + '" style="width:' + p + '%"></i></div><span class="bv">' + c.cap + ' 条 / 天</span></div>';
      }).join('') + '</div>' +
      '<div class="rc-note">' + (r.feasible ? '当前产能可覆盖目标。把缓冲留出来，用来应对临时改稿与补拍。' : '建议：提升「' + r.bottleneck.name + '」产能、增加工作日、改批量节拍或外包部分环节；不要用加班硬顶。') + '</div>' +
      '<div class="sens-table"><table><thead><tr><th>周次</th><th>目标</th><th>拍摄日</th><th>累计</th></tr></thead><tbody>' +
      r.weekRows.map(function (w) { return '<tr><td>W' + w.week + '</td><td>' + Math.round(w.target) + '</td><td>' + w.shootDays + '</td><td>' + Math.round(w.cum) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<div class="rc-actions"><button class="btn" data-action="export" data-kind="schedule">导出排期 CSV</button>' +
      '<button class="btn" data-action="tool-reset" data-tool="schedule">恢复默认</button></div></div>';
  }
  function scheduleFormHTML() {
    var s = state.tools.schedule;
    return '<form class="tool-form" id="schedule-form" autocomplete="off"><h3>批量视频排期</h3>' +
      '<p class="tf-desc">不要先排日期，先算产能。输入月目标与各环节日产能，系统会找出瓶颈。</p>' +
      '<div class="field-row-3">' + field('s-target', '月目标', '条', s.target) + field('s-workdays', '工作日', '天', s.workdays) + field('s-cycle', '单条周期', '天', s.cycle) + '</div>' +
      '<div class="field-row-3">' + field('s-buffer', '缓冲', '%', s.buffer) + field('s-script', '脚本产能', '条 / 天', s.caps.script) + field('s-shoot', '拍摄产能', '条 / 天', s.caps.shoot) + '</div>' +
      '<div class="field-row-3">' + field('s-edit', '剪辑产能', '条 / 天', s.caps.edit) + field('s-review', '审核产能', '条 / 天', s.caps.review) + '</div>' +
      '<p class="hint">单条周期 = 从脚本到交付的平均天数；缓冲用于吸收改稿、补拍、审核退回。</p></form>';
  }

  function recoupValues() {
    var r = state.tools.recoup;
    return { prod: num(r.prod), mkt: num(r.mkt), box: num(r.box), share: num(r.share), fee: num(r.fee), taxRate: num(r.taxRate) };
  }
  function computeRecoup(v) {
    v = v || recoupValues();
    var netBox = v.box * (1 - v.taxRate / 100);
    var producer = netBox * v.share / 100;
    var fee = producer * v.fee / 100;
    var net = producer - fee;
    var totalCost = v.prod + v.mkt;
    var profit = net - v.mkt - v.prod;
    var denom = (1 - v.taxRate / 100) * (v.share / 100) * (1 - v.fee / 100);
    var breakeven = denom > 0 ? totalCost / denom : 0;
    var roi = totalCost > 0 ? (profit / totalCost) * 100 : 0;
    var mktRecoup = Math.min(Math.max(net, 0), v.mkt);
    var afterMkt = net - mktRecoup;
    var prodRecoup = Math.min(Math.max(afterMkt, 0), v.prod);
    return { v: v, netBox: netBox, producer: producer, fee: fee, net: net, totalCost: totalCost, profit: profit, breakeven: breakeven, roi: roi, mktRecoup: mktRecoup, prodRecoup: prodRecoup, investorProfit: profit };
  }
  function recoupResultHTML(r) {
    var max = Math.max(r.v.box, 1);
    var rows = [['总票房', r.v.box, 'c1'], ['可分账', r.netBox, 'c1'], ['制片方', r.producer, 'c3'], ['发行代理费', r.fee, 'c2'], ['净分账', r.net, 'c3'], ['宣发回收', r.mktRecoup, 'c4'], ['制作回收', r.prodRecoup, 'c4'], ['利润', r.investorProfit, 'c4']];
    var sens = [0.5, 0.75, 1, 1.25, 1.5].map(function (m) {
      var box = r.v.box * m;
      var net = box * (1 - r.v.taxRate / 100) * (r.v.share / 100) * (1 - r.v.fee / 100);
      var profit = net - r.totalCost;
      return { m: m, box: box, profit: profit, roi: r.totalCost ? profit / r.totalCost * 100 : 0 };
    });
    return '<div class="result-card"><div class="rc-kicker">RECOUPMENT MODEL</div>' +
      '<div class="rc-main">' + wan(r.breakeven) + '<small>回本票房</small></div>' +
      '<div class="rc-sub">总投入 ' + wan(r.totalCost) + ' · 当前票房 ' + wan(r.v.box) + ' · ' + (r.profit >= 0 ? '盈利 ' : '亏损 ') + wan(Math.abs(r.profit)) + '</div>' +
      '<div class="result-grid"><div><span>制片方净分账</span><b>' + wan(r.net) + '</b></div>' +
      '<div><span>投资回报率</span><b class="' + (r.roi >= 0 ? 'green' : 'red') + '">' + r.roi.toFixed(1) + '%</b></div>' +
      '<div><span>宣发回收</span><b>' + wan(r.mktRecoup) + '</b></div>' +
      '<div><span>利润分成</span><b class="' + (r.investorProfit >= 0 ? 'green' : 'red') + '">' + wan(r.investorProfit) + '</b></div></div>' +
      '<div class="breakdown">' + rows.map(function (x) {
        var p = Math.round(Math.max(0, x[1]) / max * 100);
        return '<div class="bar-row"><span class="bl">' + x[0] + '</span><div class="track"><i class="' + x[2] + '" style="width:' + p + '%"></i></div><span class="bv">' + wan(x[1]) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="sens-table"><table><thead><tr><th>票房情景</th><th>总票房</th><th>利润</th><th>ROI</th></tr></thead><tbody>' +
      sens.map(function (s) {
        return '<tr><td>' + (s.m === 1 ? '基准' : (s.m < 1 ? '-' : '+') + Math.round(Math.abs(1 - s.m) * 100) + '%') + '</td><td>' + wan(s.box) + '</td>' +
          '<td class="' + (s.profit >= 0 ? 'pos' : 'neg') + '">' + wan(s.profit) + '</td><td class="' + (s.roi >= 0 ? 'pos' : 'neg') + '">' + s.roi.toFixed(0) + '%</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="rc-note">教学简化模型：总票房先扣 ' + r.v.taxRate + '% 税费，再按 ' + r.v.share + '% 制片方分账、' + r.v.fee + '% 发行代理费计算；宣发与制作按顺序回收。实际以合同为准。</div>' +
      '<div class="rc-actions"><button class="btn" data-action="export" data-kind="recoup">导出测算 CSV</button>' +
      '<button class="btn" data-action="tool-reset" data-tool="recoup">恢复默认</button></div></div>';
  }
  function recoupFormHTML() {
    var r = state.tools.recoup;
    return '<form class="tool-form" id="recoup-form" autocomplete="off"><h3>票房分账与回本</h3>' +
      '<p class="tf-desc">用“回本票房”代替“投资额”跟资方沟通。先填制作与宣发成本，再看不同票房下的回收。</p>' +
      '<div class="field-row-3">' + field('r-prod', '制作成本', '万元', r.prod) + field('r-mkt', '宣发成本', '万元', r.mkt) + field('r-box', '总票房', '万元', r.box) + '</div>' +
      '<div class="field-row-3">' + field('r-share', '制片方分账', '%', r.share) + field('r-fee', '发行代理费', '%', r.fee) + field('r-taxRate', '税费合计', '%', r.taxRate) + '</div>' +
      '<p class="hint">默认税费 8.3% = 3.3% 特别营业税 + 5% 电影专项资金；分账比例与代理费按合同调整。</p></form>';
  }

  VIEWS.tools = function () {
    var b = computeBudget(), s = computeSchedule(), r = computeRecoup();
    return {
      html: pageHead('TOOLKIT', '制片工具箱', '三个最常用的算账模型：单条成本、批量产能、票房回本。所有计算在浏览器本地完成，不上传数据。',
        '<a class="btn ghost" href="#/glossary">看不懂术语？查词典</a>') +
        '<div class="tool-nav"><a href="#tool-budget" data-action="jump" data-target="tool-budget">01 短视频预算</a>' +
        '<a href="#tool-schedule" data-action="jump" data-target="tool-schedule">02 批量排期</a>' +
        '<a href="#tool-recoup" data-action="jump" data-target="tool-recoup">03 票房分账</a>' +
        '<a href="#tool-templates" data-action="jump" data-target="tool-templates">04 Excel 模板</a></div>' +
        '<section class="tool-panel" id="tool-budget">' + budgetFormHTML() + '<div id="budget-result">' + budgetResultHTML(b) + '</div></section>' +
        '<section class="tool-panel" id="tool-schedule">' + scheduleFormHTML() + '<div id="schedule-result">' + scheduleResultHTML(s) + '</div></section>' +
        '<section class="tool-panel" id="tool-recoup">' + recoupFormHTML() + '<div id="recoup-result">' + recoupResultHTML(r) + '</div></section>' +

        '<section class="sec" id="tool-tables"><div class="sec-head"><h3>制片工作六件套</h3><span class="sec-no">6 TABLES</span></div>' +
        '<p class="small muted" style="margin-bottom:14px">排期、台账、资源库、风险、验收、复盘——每一张都可以先用 Excel 跑起来，再换成飞书 / Notion。</p>' +
        '<div class="grid grid-3">' + DATA.toolTables.map(function (t) {
          return '<div class="card pad-sm"><div class="eyebrow">TOOL ' + esc(t.icon) + ' · ' + esc(t.format) + '</div>' +
            '<h4 style="font:600 18px var(--serif);margin:8px 0 5px">' + esc(t.name) + '</h4>' +
            '<p class="small muted" style="line-height:1.75;min-height:44px">' + esc(t.use) + '</p>' +
            '<div class="tags" style="margin-top:8px">' + t.fields.slice(0, 6).map(function (f) { return '<span class="tag">' + esc(f) + '</span>'; }).join('') + '</div></div>';
        }).join('') + '</div></section>' +

        '<section class="sec" id="tool-templates"><div class="sec-head"><h3>配套 Excel 模板</h3><span class="sec-no">DOWNLOAD / XLSX</span></div>' +
        '<div class="template-grid">' + DATA.templates.map(function (t) {
          return '<a class="template-card" href="' + encodeURI(t.file) + '" download><span class="tfile">' + esc(t.tag) + '</span><h4>' + esc(t.name) + '</h4>' +
            '<p>' + esc(t.desc) + '</p><span class="dl"><span>下载 .xlsx</span><span>↓</span></span></a>';
        }).join('') + '</div>' +
        '<p class="small muted" style="margin-top:12px">模板内的黄色单元格是输入项，其余带公式；下载后用 Excel / WPS 打开即可。</p></section>' +
        '<div class="quote-card" style="margin-top:28px"><span class="qmark">“</span><div><p>不要用“我很细心”证明你能做制片，用一张排期表、一张成本表和一张验收单证明。</p><cite>—— 工具箱使用说明</cite></div></div>',
      mount: function () {
        var bf = $('#budget-form');
        if (bf) bf.addEventListener('input', function () {
          state.tools.budget = readBudgetForm(); save();
          $('#budget-result').innerHTML = budgetResultHTML(computeBudget());
        });
        var sf = $('#schedule-form');
        if (sf) sf.addEventListener('input', function () {
          state.tools.schedule = readScheduleForm(); save();
          $('#schedule-result').innerHTML = scheduleResultHTML(computeSchedule());
        });
        var rf = $('#recoup-form');
        if (rf) rf.addEventListener('input', function () {
          state.tools.recoup = readRecoupForm(); save();
          $('#recoup-result').innerHTML = recoupResultHTML(computeRecoup());
        });
      }
    };
  };
  function readBudgetForm() {
    return {
      count: num($('#b-count').value), shootDays: num($('#b-shootDays').value),
      staff: $$('.staff-row').map(function (row) { return { role: row.getAttribute('data-role'), n: num($('.s-n', row).value), pay: num($('.s-pay', row).value) }; }),
      venue: num($('#b-venue').value), gear: num($('#b-gear').value), meal: num($('#b-meal').value),
      props: num($('#b-props').value), actor: num($('#b-actor').value),
      edit: num($('#b-edit').value), pack: num($('#b-pack').value), voice: num($('#b-voice').value),
      mgmt: num($('#b-mgmt').value), tax: num($('#b-tax').value), margin: num($('#b-margin').value)
    };
  }
  function readScheduleForm() {
    return {
      target: num($('#s-target').value), workdays: num($('#s-workdays').value), cycle: num($('#s-cycle').value), buffer: num($('#s-buffer').value),
      caps: { script: num($('#s-script').value), shoot: num($('#s-shoot').value), edit: num($('#s-edit').value), review: num($('#s-review').value) }
    };
  }
  function readRecoupForm() {
    return {
      prod: num($('#r-prod').value), mkt: num($('#r-mkt').value), box: num($('#r-box').value),
      share: num($('#r-share').value), fee: num($('#r-fee').value), taxRate: num($('#r-taxRate').value)
    };
  }

  /* ---------- 术语词典 ---------- */
  function glossaryCategories() {
    var cats = ['全部'];
    DATA.glossary.forEach(function (g) { if (cats.indexOf(g.cat) === -1) cats.push(g.cat); });
    return cats;
  }
  function glossaryFiltered() {
    var q = ($('#glossary-search') && $('#glossary-search').value || '').trim().toLowerCase();
    var cat = state.ui.glossaryCat || '全部';
    return DATA.glossary.filter(function (g) {
      return (cat === '全部' || g.cat === cat) && (!q || (g.t + g.en + g.d + g.cat).toLowerCase().indexOf(q) > -1);
    });
  }
  function glossaryGridHTML() {
    var list = glossaryFiltered();
    if (!list.length) return '<div class="empty-state">没有找到匹配的术语。换个关键词，或点“全部”。</div>';
    return list.map(function (g) {
      return '<article class="term-card"><div class="thead"><h4>' + esc(g.t) + '</h4><span class="en">' + esc(g.en) + '</span></div>' +
        '<p>' + esc(g.d) + '</p><span class="cat">' + esc(g.cat) + '</span></article>';
    }).join('');
  }
  VIEWS.glossary = function () {
    var cats = glossaryCategories();
    return {
      html: pageHead('GLOSSARY', '术语词典', '制片人的黑话与硬概念。看不懂预算表、合同或发行方案时，先来这里查。',
        '<span class="tag">' + DATA.glossary.length + ' 个词条</span>') +
        '<div class="glossary-toolbar"><div class="search-box"><span class="sicon" aria-hidden="true"></span><input id="glossary-search" type="search" placeholder="搜索术语 / 英文 / 解释" autocomplete="off"></div>' +
        '<div class="cat-chips" id="cat-chips">' + cats.map(function (c) {
          return '<button class="cat-chip' + (state.ui.glossaryCat === c ? ' active' : '') + '" data-action="cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
        }).join('') + '</div><span class="glossary-count" id="glossary-count">' + DATA.glossary.length + ' 条</span></div>' +
        '<div class="glossary-grid" id="glossary-grid">' + glossaryGridHTML() + '</div>',
      mount: function () {
        var s = $('#glossary-search');
        if (s) s.addEventListener('input', function () {
          $('#glossary-grid').innerHTML = glossaryGridHTML();
          $('#glossary-count').textContent = glossaryFiltered().length + ' 条';
        });
      }
    };
  };

  /* ---------- 交互 ---------- */
  function toggleUnit(dayId, unitId) {
    openUnits[unitId] = !openUnits[unitId];
    var el = $('.unit[data-unit="' + unitId + '"]');
    if (el) {
      el.classList.toggle('open', !!openUnits[unitId]);
      var btn = $('.unit-toggle', el);
      if (btn) btn.setAttribute('aria-expanded', openUnits[unitId] ? 'true' : 'false');
    }
  }
  function toggleLearn(dayId, unitId) {
    var d = dayData(dayId), i = d.learned.indexOf(unitId);
    if (i > -1) d.learned.splice(i, 1); else d.learned.push(unitId);
    save();
    var el = $('.unit[data-unit="' + unitId + '"]');
    if (el) el.classList.toggle('is-learned', d.learned.indexOf(unitId) > -1);
    updateDayProgress(dayId);
  }
  function updateDayProgress(dayId) {
    var p = dayPercent(dayId);
    var bar = $('#day-progress-bar'), txt = $('#day-progress-text');
    if (bar) bar.style.width = p + '%';
    if (txt) txt.textContent = p + '%';
    updateRail();
  }
  function updateReviewScores() {
    if (currentRoute !== 'review') return;
    DATA.course.forEach(function (day) {
      var q = quizStats(day.id), el = $('#review-score-' + day.id);
      if (el) el.textContent = '已答 ' + q.answered + '/' + q.total + ' · 答对 ' + q.correct;
    });
    var t = reviewTotals();
    var total = $('#review-total');
    if (total) total.textContent = '已答 ' + t.answered + ' / ' + t.total + ' 题 · 答对 ' + t.correct;
  }
  function answerQuiz(dayId, qi, oi, btn) {
    var d = dayData(dayId);
    if (d.quiz.answers[qi] != null) return;
    d.quiz.answers[qi] = oi;
    var q = DATA.course.find(function (x) { return x.id === +dayId; }).quiz[qi];
    var qEl = btn.closest('.q');
    $$('.option', qEl).forEach(function (o, i) {
      o.disabled = true;
      if (i === q.answer) o.classList.add('correct');
      if (i === oi && oi !== q.answer) o.classList.add('wrong');
    });
    var ex = $('.explain', qEl);
    if (ex) ex.classList.add('show');
    var st = quizStats(dayId);
    if (st.answered === st.total) {
      d.quiz.best = Math.max(d.quiz.best || 0, st.correct);
      toast(st.correct >= Math.ceil(st.total * 0.75) ? '自测通过：' + st.correct + ' / ' + st.total : '再复习一下，正确 ' + st.correct + ' / ' + st.total);
    }
    save();
    var score = $('#quiz-score');
    if (score) score.innerHTML = '已答 <b>' + st.answered + '</b>/' + st.total + ' · 最佳 <b>' + (d.quiz.best || 0) + '</b>';
    updateDayProgress(dayId);
    updateReviewScores();
  }
  function resetQuiz(dayId) {
    var d = dayData(dayId);
    d.quiz.answers = {};
    save(); rerender();
  }
  function resetReview() {
    DATA.course.forEach(function (c) { var d = dayData(c.id); d.quiz.answers = {}; d.quiz.best = 0; });
    save(); rerender(); toast('已清空全部自测');
  }
  function openVideo(dayId) {
    if (PUBLIC) { toast('课程视频仅本地学习使用，公开版不包含视频文件'); return; }
    var d = DATA.course.find(function (x) { return x.id === +dayId; });
    if (!d) return;
    var src = toFileURL(d.video);
    $('#modal-root').innerHTML = '<div class="modal" id="video-modal"><div class="modal-panel">' +
      '<div class="modal-head"><b>' + esc(d.day) + ' · ' + esc(d.title) + '</b><button class="close" data-action="close-modal" aria-label="关闭">✕</button></div>' +
      '<div class="video-wrap"><video id="course-video" controls preload="metadata" playsinline src="' + esc(src) + '">你的浏览器无法播放该视频，请用系统播放器打开。</video></div>' +
      '<div class="modal-foot"><span>' + esc(d.video) + '</span><button class="btn sm" data-action="copy-path" data-path="' + esc(d.video) + '">复制路径</button>' +
      '<a class="btn sm" href="' + esc(src) + '" target="_blank" rel="noopener">用系统播放器打开</a></div></div></div>';
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    $('#modal-root').innerHTML = '';
    document.body.style.overflow = '';
  }
  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('已复制路径'); } catch (e) { toast('复制失败，请手动选择'); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制路径'); }, fallback);
    } else fallback();
  }
  function exportCSV(kind) {
    var rows = [];
    if (kind === 'budget') {
      var r = computeBudget();
      rows = [['项目', '金额（元）'], ['人力成本', Math.round(r.labor)], ['拍摄成本', Math.round(r.shoot)], ['后期成本', Math.round(r.post)],
        ['管理费', Math.round(r.mgmt)], ['税费及杂费', Math.round(r.tax)], ['月度总预算', Math.round(r.total)],
        ['单条成本', Math.round(r.per)], ['建议单条报价', Math.round(r.quote)], ['目标毛利率(%)', r.v.margin], ['月产量(条)', r.v.count]];
      download('短视频月度预算-' + new Date().toISOString().slice(0, 10) + '.csv', csv(rows));
    } else if (kind === 'schedule') {
      var s = computeSchedule();
      rows = [['周次', '目标条数', '拍摄日', '日交付', '累计']];
      s.weekRows.forEach(function (w) { rows.push(['W' + w.week, Math.round(w.target), w.shootDays, Math.round(w.daily), Math.round(w.cum)]); });
      rows.push([], ['需求日产能', s.demand.toFixed(1)], ['有效日产能', s.effective.toFixed(1)], ['瓶颈', s.bottleneck.name], ['WIP', Math.round(s.wip)]);
      download('批量视频排期-' + new Date().toISOString().slice(0, 10) + '.csv', csv(rows));
    } else if (kind === 'recoup') {
      var rr = computeRecoup();
      rows = [['指标', '数值（万元）'], ['制作成本', rr.v.prod], ['宣发成本', rr.v.mkt], ['总投入', rr.totalCost],
        ['总票房', rr.v.box], ['可分账票房', Math.round(rr.netBox)], ['制片方分账', Math.round(rr.producer)],
        ['发行代理费', Math.round(rr.fee)], ['制片方净分账', Math.round(rr.net)], ['宣发回收', Math.round(rr.mktRecoup)],
        ['制作回收', Math.round(rr.prodRecoup)], ['利润', Math.round(rr.profit)], ['回本票房', Math.round(rr.breakeven)], ['ROI(%)', rr.roi.toFixed(1)]];
      download('电影票房分账-' + new Date().toISOString().slice(0, 10) + '.csv', csv(rows));
    }
  }
  function handleAction(e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    switch (action) {
      case 'toggle-unit': e.preventDefault(); toggleUnit(el.getAttribute('data-day'), el.getAttribute('data-unit')); break;
      case 'toggle-learn': e.preventDefault(); e.stopPropagation(); toggleLearn(el.getAttribute('data-day'), el.getAttribute('data-unit')); break;
      case 'answer': e.preventDefault(); answerQuiz(el.getAttribute('data-day'), +el.getAttribute('data-q'), +el.getAttribute('data-i'), el); break;
      case 'quiz-reset': e.preventDefault(); resetQuiz(el.getAttribute('data-day')); break;
      case 'review-reset': e.preventDefault(); resetReview(); break;
      case 'play-video': e.preventDefault(); openVideo(el.getAttribute('data-day')); break;
      case 'close-modal': e.preventDefault(); closeModal(); break;
      case 'copy-path': e.preventDefault(); copyText(el.getAttribute('data-path')); break;
      case 'tool-reset': e.preventDefault(); state.tools[el.getAttribute('data-tool')] = clone(DATA.defaults[el.getAttribute('data-tool')]); save(); rerender(); toast('已恢复默认参数'); break;
      case 'export': e.preventDefault(); exportCSV(el.getAttribute('data-kind')); break;
      case 'jump': e.preventDefault(); var t = document.getElementById(el.getAttribute('data-target')); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); break;
      case 'cat': e.preventDefault(); state.ui.glossaryCat = el.getAttribute('data-cat'); save(); rerender(); break;
      default: break;
    }
  }
  function handleChange(e) {
    var el = e.target;
    if (el.getAttribute && el.getAttribute('data-action') === 'toggle-task') {
      var dayId = el.getAttribute('data-day');
      dayData(dayId).task = el.checked;
      save(); updateDayProgress(dayId);
    }
  }
  function openNav() { document.body.classList.add('nav-open'); var b = $('#menu-btn'); if (b) b.setAttribute('aria-expanded', 'true'); }
  function closeNav() { document.body.classList.remove('nav-open'); var b = $('#menu-btn'); if (b) b.setAttribute('aria-expanded', 'false'); }
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var l = $('#theme-label');
    if (l) l.textContent = state.theme === 'dark' ? '纸张模式' : '放映厅模式';
  }
  function toggleTheme() { state.theme = state.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); }

  function init() {
    applyTheme(); updateRail();
    var mb = $('#menu-btn');
    if (mb) mb.addEventListener('click', function () { document.body.classList.contains('nav-open') ? closeNav() : openNav(); });
    var scrim = $('#scrim'); if (scrim) scrim.addEventListener('click', closeNav);
    ['#theme-toggle', '#theme-toggle-top'].forEach(function (s) { var b = $(s); if (b) b.addEventListener('click', toggleTheme); });
    $$('.nav-item').forEach(function (a) { a.addEventListener('click', closeNav); });
    document.addEventListener('click', handleAction);
    document.addEventListener('change', handleChange);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeModal(); closeNav(); } });
    window.addEventListener('hashchange', function () { closeNav(); render(); });
    if (!location.hash) history.replaceState(null, '', '#/home');
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
