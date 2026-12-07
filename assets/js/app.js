/* =========================================================
   制片舱 · 应用逻辑
   无依赖、离线可用、localStorage 保存
   ========================================================= */
(function () {
  'use strict';

  var DATA = window.PS_DATA;
  var PUBLIC = !!window.PS_PUBLIC;
  var STORE = 'producer-station-v1';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var nf = new Intl.NumberFormat('zh-CN');

  /* ---------- 基础工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function round(n) { return Math.round(n); }
  function pct(n) { return Math.round(n); }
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
  function defaultSkills() {
    var out = {};
    DATA.skills.domains.forEach(function (d) {
      d.skills.forEach(function (s) { out[s.id] = s.value; });
    });
    return out;
  }
  function defaultState() {
    var r = DATA.resume;
    return {
      version: 1,
      theme: 'light',
      profile: {
        name: r.name, city: r.city, target: r.target, current: r.current,
        salary: r.salary, phone: r.phone, email: r.email,
        availability: r.availability, summary: r.summary
      },
      progress: { days: {} },
      skills: defaultSkills(),
      tools: {
        budget: clone(DATA.defaults.budget),
        schedule: clone(DATA.defaults.schedule),
        recoup: clone(DATA.defaults.recoup)
      },
      ui: { glossaryCat: '全部' },
      resumeText: r.resumeText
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
      if (s.profile && typeof s.profile === 'object') Object.assign(base.profile, s.profile);
      if (s.progress && s.progress.days) base.progress = s.progress;
      if (s.skills && typeof s.skills === 'object') {
        Object.keys(base.skills).forEach(function (k) {
          if (typeof s.skills[k] === 'number') base.skills[k] = clamp(s.skills[k], 0, 4);
        });
      }
      if (s.tools) {
        ['budget', 'schedule', 'recoup'].forEach(function (k) {
          if (s.tools[k] && typeof s.tools[k] === 'object') {
            base.tools[k] = Object.assign(base.tools[k], s.tools[k]);
          }
        });
        if (base.tools.budget.staff && !Array.isArray(base.tools.budget.staff)) {
          base.tools.budget.staff = clone(DATA.defaults.budget.staff);
        }
      }
      if (s.ui && s.ui.glossaryCat) base.ui.glossaryCat = s.ui.glossaryCat;
      if (typeof s.resumeText === 'string') base.resumeText = s.resumeText;
      base.progress.days = base.progress.days || {};
      return base;
    } catch (e) {
      return base;
    }
  }
  var state = loadState();
  var openUnits = {};
  var currentRoute = 'home';

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* 本地存储不可用时静默 */ }
    updateRail();
  }
  function dayData(id) {
    var key = String(id);
    if (!state.progress.days[key]) {
      state.progress.days[key] = { learned: [], quiz: { answers: {}, best: 0 }, task: false };
    }
    var d = state.progress.days[key];
    if (!Array.isArray(d.learned)) d.learned = [];
    if (!d.quiz) d.quiz = { answers: {}, best: 0 };
    if (!d.quiz.answers) d.quiz.answers = {};
    return d;
  }
  function isLearned(dayId, unitId) { return dayData(dayId).learned.indexOf(unitId) > -1; }
  function quizStats(dayId) {
    var d = dayData(dayId);
    var qs = DATA.course.find(function (x) { return x.id === +dayId; }).quiz;
    var correct = 0, answered = 0;
    qs.forEach(function (q, i) {
      if (d.quiz.answers[i] != null) {
        answered++;
        if (d.quiz.answers[i] === q.answer) correct++;
      }
    });
    return { correct: correct, answered: answered, total: qs.length, best: d.quiz.best || 0 };
  }
  function dayPercent(id) {
    var c = DATA.course.find(function (x) { return x.id === +id; });
    var d = dayData(id);
    var learned = c.units.filter(function (u) { return d.learned.indexOf(u.id) > -1; }).length;
    var q = quizStats(id);
    return Math.round((learned / c.units.length) * 65 + (q.best / q.total) * 25 + (d.task ? 10 : 0));
  }
  function dayComplete(id) {
    var c = DATA.course.find(function (x) { return x.id === +id; });
    var d = dayData(id);
    var q = quizStats(id);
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
  function domainAvg(domain) {
    var vals = domain.skills.map(function (s) { return state.skills[s.id] || 0; });
    return vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
  }
  function matchScore() {
    var w = DATA.jd.weights, s = 0, t = 0;
    DATA.skills.domains.forEach(function (d) {
      var weight = w[d.id] || 0;
      s += (domainAvg(d) / 4) * weight;
      t += weight;
    });
    return Math.round((s / t) * 100);
  }
  function domainGaps() {
    return DATA.skills.domains.map(function (d) {
      return { domain: d, avg: domainAvg(d), target: d.target, gap: d.target - domainAvg(d) };
    }).sort(function (a, b) { return b.gap - a.gap; });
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

  /* ---------- 图表 ---------- */
  function ringSVG(value, size, stroke, cls) {
    size = size || 104; stroke = stroke || 8;
    var r = (size - stroke) / 2;
    var c = 2 * Math.PI * r;
    var off = c * (1 - clamp(value, 0, 100) / 100);
    return '<svg class="' + (cls || '') + '" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--red)" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + off + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '</svg>';
  }
  function radarSVG() {
    var domains = DATA.skills.domains;
    var n = domains.length, cx = 170, cy = 162, R = 108;
    function angle(i) { return -Math.PI / 2 + (i * 2 * Math.PI) / n; }
    function pt(v, i) {
      var r = R * (v / 4);
      return [cx + Math.cos(angle(i)) * r, cy + Math.sin(angle(i)) * r];
    }
    function poly(vals) {
      return vals.map(function (v, i) { return pt(v, i).join(','); }).join(' ');
    }
    var grids = [1, 2, 3, 4].map(function (lv) {
      return '<polygon points="' + poly(domains.map(function () { return lv; })) + '" fill="none" stroke="var(--line)" stroke-width="0.7"/>';
    }).join('');
    var axes = domains.map(function (d, i) {
      var p = pt(4, i);
      return '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="var(--line)" stroke-width="0.7"/>';
    }).join('');
    var values = domains.map(function (d) { return domainAvg(d); });
    var targets = domains.map(function (d) { return d.target; });
    var vpoly = '<polygon points="' + poly(values) + '" fill="var(--red)" fill-opacity="0.15" stroke="var(--red)" stroke-width="1.8"/>';
    var tpoly = '<polygon points="' + poly(targets) + '" fill="none" stroke="var(--ink)" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="4 4"/>';
    var dots = values.map(function (v, i) {
      var p = pt(v, i);
      return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.8" fill="var(--red)"/>';
    }).join('');
    var labels = domains.map(function (d, i) {
      var p = pt(4.62, i);
      var anchor = 'middle';
      if (Math.cos(angle(i)) > 0.35) anchor = 'start';
      if (Math.cos(angle(i)) < -0.35) anchor = 'end';
      return '<text x="' + p[0] + '" y="' + p[1] + '" text-anchor="' + anchor + '" font-size="10" fill="var(--muted)" font-family="var(--sans)">' + esc(d.name) + '</text>' +
        '<text x="' + p[0] + '" y="' + (p[1] + 12) + '" text-anchor="' + anchor + '" font-size="9" fill="var(--ink)" font-family="var(--mono)">' + domainAvg(d).toFixed(1) + ' / ' + d.target + '</text>';
    }).join('');
    return '<svg class="radar-svg" viewBox="0 0 340 324" role="img" aria-label="能力雷达图">' +
      grids + axes + tpoly + vpoly + dots + labels + '</svg>';
  }

  /* ---------- 共享组件 ---------- */
  function pageHead(eyebrow, title, lead, side) {
    return '<div class="page-head"><div><span class="eyebrow">' + esc(eyebrow) + '</span><h2>' + title + '</h2>' +
      (lead ? '<p class="lead">' + lead + '</p>' : '') + '</div>' +
      (side ? '<div class="page-head-side">' + side + '</div>' : '') + '</div>';
  }
  function field(id, label, unit, value, step) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + (unit ? ' <span class="unit">(' + esc(unit) + ')</span>' : '') + '</label>' +
      '<input class="input" type="number" id="' + id + '" value="' + value + '" step="' + (step || '1') + '" min="0" inputmode="decimal"></div>';
  }
  function dayLabel(id) {
    var d = DATA.course.find(function (x) { return x.id === +id; });
    return d ? d.day + ' · ' + d.title : '';
  }

  /* ---------- 路由 ---------- */
  function parseHash() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    return { name: parts[0] || 'home', param: parts[1] || '' };
  }
  var TITLES = {
    home: ['PRODUCER STATION', '总览'],
    course: ['5-DAY ROADMAP', '学习路径'],
    job: ['TARGET ROLE', '岗位解码'],
    tracks: ['TRACK MAP', '赛道地图'],
    skills: ['CAPABILITY', '能力诊断'],
    tools: ['TOOLKIT', '制片工具箱'],
    glossary: ['GLOSSARY', '术语词典'],
    profile: ['PROFILE', '我的档案']
  };
  function render(opts) {
    opts = opts || {};
    var r = parseHash();
    currentRoute = r.name;
    var view = VIEWS[r.name] || VIEWS.home;
    var out;
    try {
      out = view(r.param);
    } catch (e) {
      out = { html: '<div class="card"><h2>页面加载出错</h2><p class="small">' + esc(e.message) + '</p><p class="small">请刷新页面，或在“我的档案”中重置数据。</p></div>' };
    }
    $('#view').innerHTML = out.html;
    if (out.mount) out.mount();

    var t = TITLES[r.name] || TITLES.home;
    var title = t[1];
    if (r.name === 'day') {
      var c = DATA.course.find(function (x) { return x.id === +r.param; });
      if (c) { title = 'Day ' + c.id + ' · ' + c.title; t = ['COURSE', title]; }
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
    var rp = $('#rail-percent'), rb = $('#rail-bar'), av = $('#avatar');
    if (rp) rp.textContent = p + '%';
    if (rb) rb.style.width = p + '%';
    if (av) av.textContent = (state.profile.name || '我').trim().slice(0, 1) || '我';
  }

  /* ---------- 视图：总览 ---------- */
  var VIEWS = {};

  VIEWS.home = function () {
    var nd = nextDay(), nu = nextUnit(nd), op = overallPercent(), ms = matchScore();
    var gaps = domainGaps().filter(function (g) { return g.gap > 0.2; }).slice(0, 3);
    var daysHTML = DATA.course.map(function (d) {
      var p = dayPercent(d.id);
      return '<a class="day-tile' + (dayComplete(d.id) ? ' done' : '') + '" href="#/day/' + d.id + '">' +
        '<span class="n">' + d.day + '</span><h4>' + esc(d.title) + '</h4><p>' + esc(d.subtitle) + '</p>' +
        '<div class="progress"><i style="width:' + p + '%"></i></div><div class="pct">' + p + '% · ' + d.units.length + ' 单元</div></a>';
    }).join('');
    var gapsHTML = gaps.map(function (g) {
      return '<a class="gap-mini-row" href="#/skills"><div class="t">' + esc(g.domain.name) +
        '<small>' + esc(g.domain.desc) + '</small></div><div class="v">差 ' + g.gap.toFixed(1) + ' 档</div></a>';
    }).join('') || '<div class="gap-mini-row"><div class="t">所有能力已达标<small>继续保持并做作品。</small></div><div class="v ok">达标</div></div>';

    return {
      html:
        '<section class="hero">' +
        '<div class="hero-copy">' +
        '<span class="eyebrow">PERSONAL PRODUCER LAB · 2026</span>' +
        '<h2>从视效统筹，<br>到能扛<em>全链路</em>的<span class="keep">制片人。</span></h2>' +
        '<p class="hero-sub">' + (PUBLIC
          ? '从视效统筹出发，把后期统筹的能力，接到前期开发、融资分账、宣发，以及短剧 / 信息流的批量生产上。'
          : '你已经在 多部剧集里管过预算、外包、排期与交付。接下来要补的不是“从零学制片”，而是把后期统筹的能力，接到前期开发、融资分账、宣发，以及短剧 / 信息流的批量生产上。') + '</p>' +
        '<div class="hero-actions"><a class="btn" href="#/day/' + nd.id + '">继续 Day ' + nd.id + ' · ' + esc(nd.title) + '</a>' +
        '<a class="btn ghost" href="#/skills">做能力诊断 <span class="icon-arrow">↗</span></a>' +
        '<a class="btn ghost" href="#/tracks">看四条赛道</a></div>' +
        '<div class="hero-meta">' + (PUBLIC
          ? '<div><b>4</b><span>条制片赛道</span></div><div><b>40</b><span>个知识单元</span></div><div><b>25h</b><span>课程总量</span></div><div><b>90</b><span>天行动计划</span></div>'
          : '<div><b>5</b><span>部上线项目</span></div><div><b>2.5</b><span>年统筹经验</span></div><div><b>40</b><span>个知识单元</span></div><div><b>25h</b><span>课程总量</span></div>') + '</div>' +
        '</div>' +
        '<div class="hero-visual"><div class="callsheet">' +
        '<div class="callsheet-top"><span>PRODUCER STATION</span><b>NO. 001</b></div>' +
        '<div class="callsheet-title">今日通告<small>CALL SHEET / PERSONAL PROJECT</small></div>' +
        '<dl class="cs-rows">' +
        '<div class="cs-row"><dt>项目</dt><dd>个人制片转型计划</dd></div>' +
        '<div class="cs-row"><dt>单元</dt><dd>' + esc(nd.day) + ' · ' + esc(nd.title) + '</dd></div>' +
        '<div class="cs-row"><dt>到场</dt><dd>' + (PUBLIC ? '匿名制片人 · 本地' : esc(state.profile.name) + ' · ' + esc(state.profile.city)) + '</dd></div>' +
        '<div class="cs-row"><dt>目标</dt><dd>完成「' + esc(nu.title.split('：')[0]) + '」</dd></div>' +
        '<div class="cs-row"><dt>备注</dt><dd>先完成，再完美。</dd></div>' +
        '</dl><div class="cs-stamp">IN PROGRESS</div><div class="cs-bars"><i></i><i></i><i></i><i></i></div>' +
        '</div></div></section>' +

        '<div class="stat-strip">' +
        '<div class="stat"><b>' + op + '<small>%</small></b><span>课程总进度</span></div>' +
        '<div class="stat"><b>' + ms + '<small>%</small></b><span>目标岗位匹配</span></div>' +
        '<div class="stat"><b>' + learnedCount() + '<small>/40</small></b><span>已掌握知识单元</span></div>' +
        '<div class="stat"><b>90<small>天</small></b><span>转型行动计划</span></div>' +
        '</div>' +

        '<div class="home-grid">' +
        '<article class="card focus-card"><div class="focus-head"><div><span class="eyebrow">NEXT SCENE</span>' +
        '<h3>Day ' + nd.id + ' · ' + esc(nd.title) + '</h3></div><span class="tag red">下一场</span></div>' +
        '<p class="focus-desc">' + esc(nd.desc) + '</p>' +
        '<div class="progress"><i style="width:' + dayPercent(nd.id) + '%"></i></div>' +
        '<div class="small muted">下一单元：' + esc(nu.no) + ' ' + esc(nu.title) + ' · ' + nu.min + ' 分钟</div>' +
        '<div class="focus-actions"><a class="btn sm" href="#/day/' + nd.id + '">进入课程</a>' +
        '<a class="btn ghost sm" href="#/job">看岗位要求</a></div></article>' +
        '<article class="card"><div class="focus-head"><div><span class="eyebrow">GAP ANALYSIS</span><h3>还差的三块</h3></div>' +
        '<a class="small muted" href="#/skills">全部 →</a></div><div class="gap-mini">' + gapsHTML + '</div>' +
        '<p class="small muted" style="margin-top:14px">' + (PUBLIC ? '基于初始能力自评，可在能力诊断里改。' : '基于你的简历初评，可在能力诊断里改。') + '</p></article>' +
        '</div>' +

        '<section class="sec"><div class="sec-head"><h3>5 天，搭起制片人的骨架</h3><span class="sec-no">ROADMAP / 01—05</span></div>' +
        '<div class="day-strip">' + daysHTML + '</div></section>' +

        '<div class="home-grid">' +
        '<article class="card"><div class="sec-head" style="margin-bottom:12px"><h3 style="font-size:20px">你的底牌</h3><span class="sec-no">TRANSFERABLE</span></div>' +
        '<div class="gap-mini">' +
        DATA.transferable.slice(0, 3).map(function (t) {
          return '<div class="gap-mini-row"><div class="t">' + esc(t.name) + '<small>' + esc(t.from) + '</small></div><div class="v" style="color:var(--green)">可迁移</div></div>';
        }).join('') +
        '</div><p class="small muted" style="margin-top:14px"><a href="#/job" style="color:var(--red)">在岗位解码里看完整映射 →</a></p></article>' +
        '<article class="card"><div class="sec-head" style="margin-bottom:6px"><h3 style="font-size:20px">把账算明白</h3><span class="sec-no">TOOLKIT</span></div>' +
        '<a class="tool-mini" href="#/tools"><span class="glyph">01</span><span><b>短视频预算</b><small>单条成本 · 报价 · 毛利</small></span><span class="go">→</span></a>' +
        '<a class="tool-mini" href="#/tools"><span class="glyph">02</span><span><b>千条级排期</b><small>产能 · WIP · 瓶颈</small></span><span class="go">→</span></a>' +
        '<a class="tool-mini" href="#/tools"><span class="glyph">03</span><span><b>票房分账</b><small>回本票房 · 回收瀑布</small></span><span class="go">→</span></a>' +
        '</article></div>' +

        '<div class="quote-card"><span class="qmark">“</span><div><p>制片人的专业性，一半在片场，一半在表格里。你已经能把镜头管到交付，现在要学的，是把钱、人和时间也放进同一张表。</p>' +
        '<cite>—— 你的转型手记 · 2026</cite></div></div>'
    };
  };

  /* ---------- 视图：学习路径 ---------- */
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
        '<div class="small muted">视频文件在本机 E 盘 · 每节约 5 小时 · 可 1.25–1.5 倍速观看</div></div>' +
        '<div class="learn-steps">' +
        '<div class="learn-step"><span class="k">STEP 01</span><b>看</b><p>先看视频建立体感，不必逐字记笔记。</p></div>' +
        '<div class="learn-step"><span class="k">STEP 02</span><b>记</b><p>每单元勾出 3 个能立刻用上的点。</p></div>' +
        '<div class="learn-step"><span class="k">STEP 03</span><b>练</b><p>完成实战任务，留下可展示的交付物。</p></div>' +
        '<div class="learn-step"><span class="k">STEP 04</span><b>测</b><p>4 道自测 ≥ 75%，再进入下一天。</p></div>' +
        '</div>' +
        '<section class="sec"><div class="sec-head"><h3>课程清单</h3><span class="sec-no">05 DAYS / 40 UNITS</span></div>' +
        '<div class="course-list">' + list + '</div></section>' +
        '<div class="insight-box" style="margin-top:28px"><b>怎么用这套课：</b>你不需要按顺序看完 25 小时。优先看 Day 1–2 补“算账与项目语言”，Day 3 只看与你后期经验不同的部分，Day 4–5 在求职前集中看。每学完一天，用当天的任务产出一个文件，90 天后就是作品集。</div>'
    };
  };

  /* ---------- 视图：单日课程 ---------- */
  VIEWS.day = function (param) {
    var day = DATA.course.find(function (x) { return x.id === +param; }) || DATA.course[0];
    var d = dayData(day.id);
    var p = dayPercent(day.id);
    var q = quizStats(day.id);
    var hasOpenUnit = day.units.some(function (u) { return openUnits[u.id] !== undefined; });
    if (!hasOpenUnit) openUnits[day.units[0].id] = true;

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
      var answered = d.quiz.answers[qi] != null;
      var chosen = d.quiz.answers[qi];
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

    return {
      html:
        '<div style="margin-bottom:14px"><a class="small muted" href="#/course">← 返回学习路径</a></div>' +
        '<section class="day-hero" data-day="0' + day.id + '">' +
        '<div class="day-hero-top"><span class="day-badge">' + day.day + '</span><span class="tag">' + esc(day.en) + '</span><span class="tag">' + esc(day.duration) + '</span>' +
        (dayComplete(day.id) ? '<span class="tag green">已完成</span>' : '') + '</div>' +
        '<h2>' + esc(day.title) + '</h2><p class="sub">' + esc(day.desc) + '</p>' +
        '<div class="day-meta"><span><b>' + day.units.length + '</b> 个知识单元</span><span><b>' + day.quiz.length + '</b> 道自测</span><span><b>' + day.task.criteria.length + '</b> 条验收标准</span><span><b>约 ' + Math.round(day.minutes / 60) + '</b> 小时视频</span></div>' +
        '<div class="day-hero-actions">' + (PUBLIC ? '<span class="tag amber">课程视频仅本地</span>' : '<button class="btn" data-action="play-video" data-day="' + day.id + '">▶ 播放课程</button>') +
        '<a class="btn ghost" href="#/job">这天对应岗位的哪条要求？</a></div>' +
        '<div class="day-progress-line"><div class="progress"><i id="day-progress-bar" style="width:' + p + '%"></i></div><span id="day-progress-text">' + p + '%</span></div>' +
        '</section>' +

        '<section class="sec"><div class="sec-head"><h3>学完这一天，你应该能</h3><span class="sec-no">OBJECTIVES</span></div>' +
        '<div class="goal-grid">' + day.goals.map(function (g, i) {
          return '<div class="goal-item"><span class="gn">0' + (i + 1) + '</span><p>' + esc(g) + '</p></div>';
        }).join('') + '</div></section>' +

        (PUBLIC
          ? '<div class="video-banner"><span class="tag amber">VIDEO</span><div class="vi"><b>课程视频仅本地学习使用</b><small>公开版不包含 5 节课程视频文件（版权与体积原因）。</small></div></div>'
          : '<div class="video-banner"><button class="play" data-action="play-video" data-day="' + day.id + '" aria-label="播放课程">▶</button>' +
            '<div class="vi"><b>' + esc(day.file) + '</b><small>' + esc(day.video) + '</small></div>' +
            '<div class="vb-actions"><button class="btn sm" data-action="play-video" data-day="' + day.id + '">浏览器播放</button>' +
            '<button class="btn ghost sm" data-action="copy-path" data-path="' + esc(day.video) + '">复制路径</button></div></div>') +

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

        '<div class="insight-box" style="margin-top:24px"><b>与目标岗位的连接：</b>' + esc(day.jobLink) + '</div>' +

        '<div class="day-nav">' + (prev ? '<a href="#/day/' + prev.id + '"><small>← PREVIOUS</small><b>Day ' + prev.id + ' · ' + esc(prev.title) + '</b></a>' : '<span></span>') +
        (next ? '<a class="next" href="#/day/' + next.id + '"><small>NEXT →</small><b>Day ' + next.id + ' · ' + esc(next.title) + '</b></a>' : '<a class="next" href="#/course"><small>NEXT →</small><b>回到学习路径</b></a>') +
        '</div>'
    };
  };

  /* ---------- 视图：岗位解码 ---------- */
  VIEWS.job = function () {
    var ms = matchScore();
    var jd = DATA.jd;
    var respHTML = jd.responsibilities.map(function (r, i) {
      return '<div class="resp"><p><span class="mono red" style="font-size:10px;margin-right:6px">0' + (i + 1) + '</span>' + esc(r.text) + '</p>' +
        '<div class="map"><b>' + esc(r.map) + '</b><br>' + esc(r.note) + '</div></div>';
    }).join('');
    var reqHTML = jd.requirements.map(function (r, i) {
      return '<tr><td>0' + (i + 1) + '</td><td>' + esc(r.text) + '<div class="small muted" style="margin-top:5px">' + esc(r.note) + '</div></td>' +
        '<td><span class="fit ' + r.fit + '">' + esc(r.label) + '</span></td></tr>';
    }).join('');
    var projectsHTML = DATA.resume.projects.map(function (p) {
      return '<div class="proj-item"><div class="proj-date">' + esc(p.period) + '</div>' +
        '<div class="proj-main"><b>' + esc(p.name) + '</b><span>' + esc(p.role) + ' · ' + esc(p.type) + '</span></div>' +
        '<div class="proj-result">' + esc(p.result) + '</div></div>';
    }).join('');
    var transHTML = DATA.transferable.map(function (t) {
      return '<div class="card pad-sm"><div class="eyebrow">TRANSFERABLE</div><h4 style="font:600 16px var(--serif);margin:7px 0 6px">' + esc(t.name) + '</h4>' +
        '<p class="small muted">' + esc(t.from) + '</p><p class="small" style="margin-top:6px">→ ' + esc(t.to) + '</p>' +
        '<p class="small green" style="margin-top:8px;border-top:1px solid var(--line);padding-top:7px">' + esc(t.proof) + '</p></div>';
    }).join('');
    var rewriteHTML = DATA.rewrites.map(function (r, i) {
      return '<div style="margin-top:' + (i ? '20px' : '0') + '"><div class="before-after">' +
        '<div class="ba-box"><div class="ba-label">BEFORE · 简历原文</div><p>' + esc(r.before) + '</p></div>' +
        '<div class="ba-box after"><div class="ba-label">AFTER · 制片语言</div><p>' + esc(r.after) + '</p></div></div>' +
        '<p class="small muted" style="margin-top:8px">' + esc(r.why) + '</p></div>';
    }).join('');
    var interviewHTML = DATA.interview.map(function (q, i) {
      return '<details class="interview"><summary><span class="qn">Q' + (i + 1) + '</span><span>' + esc(q.q) + '</span><span class="plus">+</span></summary>' +
        '<div class="ans">' + esc(q.answer) + '<div class="frame">' + q.frame.map(function (f) { return '<span class="tag">' + esc(f) + '</span>'; }).join('') + '</div></div></details>';
    }).join('');

    return {
      html: pageHead('TARGET ROLE', '岗位解码', '把招聘 JD 翻译成“能力—证据—差距”。你要证明的不是“我做过后期”，而是“我能对交付结果负责”。',
        '<a class="btn ghost" href="#/tracks">四条赛道对照</a><a class="btn ghost" href="#/skills">调整能力自评</a>') +
        '<section class="job-hero"><div class="job-main"><span class="eyebrow">JOB DESCRIPTION</span><h2>' + esc(jd.title) + '</h2>' +
        '<p class="company">' + esc(jd.company) + ' · ' + esc(jd.salary) + ' · ' + esc(jd.location) + '</p>' +
        '<div class="tags">' + jd.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<p class="small muted" style="margin-top:16px;max-width:640px">' + esc(jd.intro) + '</p>' +
        '<p class="small muted" style="margin-top:8px;max-width:640px">这份 JD 是信息流岗，但它要求的排期、台账、交付风险与供应商管理，在短剧与剧集岗位同样通用。</p></div>' +
        '<div class="job-side"><div class="match-ring"><div class="ring-wrap">' + ringSVG(ms, 104, 8) +
        '<div class="ring-val">' + ms + '<small>% MATCH</small></div></div>' +
        '<div class="rmeta"><b>简历初评匹配度</b><span>制作统筹与通用管理是强项；缺口在短剧 / 信息流、宣发与融资。</span></div></div>' +
        '<a class="btn ghost sm" href="#/profile">更新我的简历</a></div></section>' +

        '<div class="insight-box green" style="margin-top:18px"><b>你不是从零开始：</b>简历里的 6 条工作内容——客户管理、资源维护、预算管理、外包管理、流程优化、风险控制——有 5 条就是制片人的核心职责。你缺的不是“能力”，是“短剧 / 信息流场景的证据”和“前期—融资—宣发的完整闭环”。<a href="#/tracks" style="color:var(--green);text-decoration:underline">看四条赛道怎么选 →</a></div>' +

        '<section class="sec"><div class="sec-head"><h3>JD 原文拆解</h3><span class="sec-no">4 RESPONSIBILITIES</span></div>' +
        '<div class="resp-list">' + respHTML + '</div>' +
        '<div class="tags" style="margin-top:14px"><span class="tag green">强匹配 2</span><span class="tag amber">可迁移 2</span><span class="tag red">待补 0</span></div></section>' +

        '<section class="sec"><div class="sec-head"><h3>要求逐条对照</h3><span class="sec-no">6 REQUIREMENTS</span></div>' +
        '<div class="table-wrap"><table class="req-table"><thead><tr><th>#</th><th>岗位要求</th><th>匹配</th></tr></thead><tbody>' + reqHTML + '</tbody></table></div>' +
        '<p class="small muted" style="margin-top:10px">' + (PUBLIC
          ? '“本科优先”是加分项，不是硬门槛。公开版不展示个人履历；你可以用自己的项目、数据和作品集替换。'
          : '“本科优先”是加分项，不是硬门槛。你的补位材料：多个项目、多部平台 S 级、平台晚会 / 平台 播出、完整后期与外包管理经验。') + '</p></section>' +

        '<section class="sec"><div class="sec-head"><h3>' + (PUBLIC ? '可迁移能力' : '你的简历透视') + '</h3><span class="sec-no">' + (PUBLIC ? 'TRANSFERABLE' : '5 PROJECTS / 2.5 YEARS') + '</span></div>' +
        (PUBLIC ? '' : '<div class="proj-list">' + projectsHTML + '</div>') +
        '<div class="grid grid-3" style="margin-top:16px">' + transHTML + '</div></section>' +

        '<section class="sec"><div class="sec-head"><h3>简历改写：从“做过”到“能扛”</h3><span class="sec-no">RESUME REWRITE</span></div>' +
        '<div class="insight-box" style="margin-bottom:16px"><b>用法：</b>把方括号里的 X 换成你的真实数字；没有数据就删掉，不要编。每条经历尽量写成“动作 + 对象 + 方法 + 结果”。</div>' +
        rewriteHTML + '</section>' +

        '<section class="sec"><div class="sec-head"><h3>面试题库</h3><span class="sec-no">12 QUESTIONS</span></div>' +
        '<p class="small muted" style="margin-bottom:10px">先自己答一遍，再看参考。不要背答案，记框架。</p>' +
        '<div>' + interviewHTML + '</div></section>' +

        '<div class="quote-card" style="margin-top:28px"><span class="qmark">“</span><div><p>面试官不怀疑你能不能干活，他怀疑的是：把你放进“千条级、日更、随时改”的流水线，你会不会崩。你要用产能模型、台账和预案回答他。</p><cite>—— 岗位解码笔记</cite></div></div>'
    };
  };

  /* ---------- 视图：赛道地图 ---------- */
  VIEWS.tracks = function () {
    var T = DATA.tracks;
    var cards = T.items.map(function (t, i) {
      return '<a class="track-card" href="#track-' + t.id + '" data-action="jump" data-target="track-' + t.id + '" style="--track-color:' + t.color + '">' +
        '<div class="track-card-top"><span class="eyebrow">0' + (i + 1) + ' / ' + esc(t.en) + '</span><span class="track-fit">' + t.fit + '<small>%</small></span></div>' +
        '<h3>' + esc(t.name) + '</h3><p>' + esc(t.tagline) + '</p>' +
        '<div class="track-stats">' + t.stats.map(function (s) {
          return '<div><span>' + esc(s.k) + '</span><b>' + esc(s.v) + '</b></div>';
        }).join('') + '</div>' +
        '<div class="tags">' + t.roles.map(function (r) { return '<span class="tag">' + esc(r) + '</span>'; }).join('') + '</div>' +
        '<span class="track-link">看差异 <span class="icon-arrow">↓</span></span></a>';
    }).join('');

    var table = '<div class="table-wrap"><table class="track-table"><thead><tr><th>维度</th>' +
      T.items.map(function (t) { return '<th>' + esc(t.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      T.dimensions.map(function (d) {
        return '<tr><th scope="row">' + esc(d.label) + '</th>' + T.items.map(function (t) {
          return '<td>' + esc(t.table[d.key]) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';

    var details = T.items.map(function (t, i) {
      return '<article class="track-detail" id="track-' + t.id + '" style="--track-color:' + t.color + '">' +
        '<div class="track-detail-head"><div><span class="eyebrow">0' + (i + 1) + ' / ' + esc(t.en) + '</span><h3>' + esc(t.name) + '</h3><p>' + esc(t.tagline) + '</p></div>' +
        '<div class="track-fit">' + t.fit + '<small>% 匹配</small></div></div>' +
        '<div class="track-cols">' +
        '<div><h4>每天在做什么</h4><ul>' + t.daily.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '<div><h4>你的优势</h4><ul>' + t.strengths.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '<div><h4>要补的</h4><ul>' + t.gaps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '</div>' +
        '<div class="track-foot"><div><b>面试会问</b><div class="tags">' + t.interview.map(function (x) { return '<span class="tag">' + esc(x) + '</span>'; }).join('') + '</div></div>' +
        '<div><b>本地机会</b><p>' + esc(t.qingdao) + '</p></div></div></article>';
    }).join('');

    var recs = T.recommendation.map(function (r) {
      return '<div class="card pad-sm"><span class="tag red">' + esc(r.tag) + '</span><h4 style="font:600 20px var(--serif);margin:10px 0 6px">' + esc(r.title) + '</h4>' +
        '<p class="small" style="color:var(--ink-2);line-height:1.8">' + esc(r.desc) + '</p></div>';
    }).join('');

    var resumes = T.resumeVersions.map(function (v) {
      return '<div class="card pad-sm"><span class="eyebrow">' + esc(v.track) + '</span><h4 style="font:600 17px/1.5 var(--serif);margin:8px 0 12px">' + esc(v.headline) + '</h4>' +
        '<ul class="mini-list">' + v.bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul></div>';
    }).join('');

    var q = T.qingdao;
    return {
      html: pageHead('TRACK MAP', '赛道地图', '同样是制片，电视剧、短剧、信息流、动画的生产逻辑完全不同。用同一份简历投所有岗位，是最容易石沉大海的做法。',
        '<a class="btn" href="#/job">回到 JD 解码 →</a>') +
        '<div class="insight-box"><b>先选主线，再改简历：</b>' + (PUBLIC ? '视效统筹背景最匹配电视剧' : '你的履历最匹配电视剧') + '，本地机会最多的是短剧，差异化优势在动画 / 视效，信息流适合练产能。建议投递比例：<b>短剧 50% · 电视剧 25% · 动画 / 视效 25%</b>。</div>' +
        '<div class="track-grid" style="margin-top:18px">' + cards + '</div>' +
        '<section class="sec"><div class="sec-head"><h3>一张表看差异</h3><span class="sec-no">COMPARE / 4 TRACKS</span></div>' + table + '</section>' +
        '<section class="sec"><div class="sec-head"><h3>逐条拆开看</h3><span class="sec-no">DETAILS</span></div>' + details + '</section>' +
        '<section class="sec"><div class="sec-head"><h3>我的投递策略</h3><span class="sec-no">STRATEGY</span></div><div class="grid grid-4">' + recs + '</div></section>' +
        '<section class="sec"><div class="sec-head"><h3>三个简历版本</h3><span class="sec-no">ONE PAGE EACH</span></div>' +
        '<p class="small muted" style="margin-bottom:14px">不要一份简历投所有岗位。保留同一段经历，换“标题 + 前三条”，让 HR 在 10 秒内看到匹配。</p>' +
        '<div class="grid grid-3">' + resumes + '</div></section>' +
        '<section class="sec"><div class="card"><div class="sec-head" style="margin-bottom:14px"><h3 style="font-size:22px">本地市场怎么打</h3><span class="sec-no">QINGDAO</span></div>' +
        '<p class="small" style="color:var(--ink-2);line-height:1.85;max-width:860px">' + esc(q.intro) + '</p>' +
        '<div class="gap-mini" style="margin-top:14px">' + q.facts.map(function (f) {
          return '<div class="gap-mini-row"><div class="t">' + esc(f.k) + '</div><div class="small" style="max-width:70%;text-align:right">' + esc(f.v) + '</div></div>';
        }).join('') + '</div>' +
        '<div class="insight-box green" style="margin-top:16px"><b>谈薪锚点：</b>' + esc(q.note) + '</div>' +
        '<div class="focus-actions" style="margin-top:16px"><a class="btn sm" href="#/tools">去拿岗位工具模板</a><a class="btn ghost sm" href="#/profile">改我的简历</a></div></div></section>' +
        '<div class="quote-card" style="margin-top:28px"><span class="qmark">“</span><div><p>先上车，再换座位。本地的短剧不是“低配电视剧”，它是另一条完整的产品线：周期更短、反馈更快、对制片的全流程能力要求更综合。</p><cite>—— 赛道地图笔记</cite></div></div>'
    };
  };

  /* ---------- 视图：能力诊断 ---------- */
  VIEWS.skills = function () {
    var gaps = domainGaps();
    var worst = gaps.slice(0, 3);
    var strongest = DATA.skills.domains.slice().sort(function (a, b) { return domainAvg(b) - domainAvg(a); }).slice(0, 2);
    var domainsHTML = DATA.skills.domains.map(function (d, di) {
      var avg = domainAvg(d);
      var rows = d.skills.map(function (s) {
        var v = state.skills[s.id] || 0;
        var gap = s.target - v;
        var dots = [0, 1, 2, 3, 4].map(function (n) {
          var cls = 'dot-btn' + (n <= v ? ' on' : '') + (n === s.target ? ' target' : '');
          return '<button class="' + cls + '" data-action="rate" data-skill="' + s.id + '" data-value="' + n + '" title="' + esc(DATA.skills.scale[n]) + '" aria-label="' + esc(s.name + ' ' + DATA.skills.scale[n]) + '">' + n + '</button>';
        }).join('');
        return '<div class="skill-row"><div class="sname">' + esc(s.name) + '<span class="sdesc">' + esc(s.desc) + '</span></div>' +
          '<div class="dots">' + dots + '</div>' +
          '<div class="skill-gap ' + (gap >= 2 ? 'bad' : gap <= 0 ? 'ok' : '') + '">' + (gap > 0 ? '差 ' + gap : '达标') + '</div></div>';
      }).join('');
      return '<div class="domain-block" id="domain-' + d.id + '"><div class="domain-head"><span class="dn">0' + (di + 1) + '</span><h4>' + esc(d.name) + ' <span class="small muted">' + esc(d.en) + '</span></h4>' +
        '<span class="davg">' + avg.toFixed(1) + '<small>/ ' + d.target + '</small></span></div>' + rows + '</div>';
    }).join('');

    return {
      html: pageHead('CAPABILITY', '能力诊断', (PUBLIC
          ? '按目标岗位（执行制片 · 信息流短视频）的 24 项能力自评。初始值按视效统筹背景预填，点圆点改成你的真实判断。'
          : '按目标岗位（执行制片 · 信息流短视频）的 24 项能力自评。初始值已按你的简历预填，点圆点改成你的真实判断。'),
        '<button class="btn ghost" data-action="reset-skills">' + (PUBLIC ? '恢复初始评估' : '恢复简历初评') + '</button>') +
        '<div class="skill-top"><div class="card"><span class="eyebrow">READOUT</span>' +
        '<h3 style="font:600 24px var(--serif);margin:8px 0 10px">你的能力形状</h3>' +
        '<p class="small" style="line-height:1.9">强项在 <b>' + strongest.map(function (d) { return esc(d.name) + ' ' + domainAvg(d).toFixed(1); }).join('、') + '</b>，这是你转制片的底气。' +
        '真正要补的是 <b class="red">' + worst.map(function (g) { return esc(g.domain.name) + '（差 ' + g.gap.toFixed(1) + '）'; }).join('、') + '</b>，它们决定了你能不能从“执行”走到“对项目结果负责”。</p>' +
        '<div class="insight-box" style="margin-top:16px"><b>别平均用力：</b>制作统筹与通用管理已经达标，继续投入的边际收益很低。未来 90 天，把时间压到宣发（尤其信息流投放）、融资分账和前期开发上。</div>' +
        '<div class="tags" style="margin-top:16px"><span class="tag">0 未接触</span><span class="tag">1 了解</span><span class="tag">2 能执行</span><span class="tag">3 能独立负责</span><span class="tag">4 能带团队 / 定标准</span></div>' +
        '<div class="gap-mini" style="margin-top:16px">' +
        '<a class="gap-mini-row" href="#/day/2"><div class="t">先补融资分账：Day 2 + 票房工具</div><div class="v">去学 →</div></a>' +
        '<a class="gap-mini-row" href="#/tracks"><div class="t">选赛道：短剧 / 剧集 / 动画，先定投递主线</div><div class="v">去看 →</div></a>' +
        '<a class="gap-mini-row" href="#/tools"><div class="t">做证据：一张排期表 + 一张单条成本表</div><div class="v">去做 →</div></a>' +
        '</div></div>' +
        '<div class="card radar-card"><h4>能力雷达</h4><div class="legend"><span class="l1"><i></i>我的自评</span><span class="l2"><i></i>目标岗位</span></div>' +
        radarSVG() + '<p class="small muted center" style="margin-top:6px">红色面积越大，越接近目标岗位</p></div></div>' +

        '<section class="sec"><div class="sec-head"><h3>24 项能力</h3><span class="sec-no">CLICK TO RATE</span></div>' +
        '<div class="insight-box" style="margin-bottom:14px"><b>自评口径：</b>0 没接触过；1 知道概念；2 能在指导下完成；3 能独立负责一个项目 / 模块；4 能带团队、定标准、处理例外。</div>' +
        domainsHTML + '</section>' +

        '<section class="sec"><div class="sec-head"><h3>90 天补齐计划</h3><span class="sec-no">ACTION PLAN</span></div>' +
        '<div class="plan-grid">' + DATA.plan.map(function (p) {
          return '<div class="plan-card" data-phase="' + p.phase + '"><span class="weeks">' + esc(p.weeks) + '</span><h4>' + esc(p.title) + '</h4>' +
            '<ul>' + p.items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>' +
            '<div class="out">交付：' + esc(p.output) + '</div></div>';
        }).join('') + '</div></section>' +

        '<div class="quote-card" style="margin-top:26px"><span class="qmark">“</span><div><p>能力不是“学出来”的，是“做出来并被验证”的。每补一个缺口，都要留下一个文件、一次复盘或一个可展示的作品。</p><cite>—— 能力诊断笔记</cite></div></div>'
    };
  };

  /* ---------- 视图：工具箱 ---------- */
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
    return {
      v: v, labor: labor, shoot: shoot, post: post, subtotal: subtotal,
      mgmt: mgmt, tax: tax, total: total, per: per, quote: quote,
      profit: (quote - per) * v.count, unitProfit: quote - per
    };
  }
  function budgetResultHTML(r) {
    var total = r.total || 1;
    var rows = [
      ['人力', r.labor, 'c1'], ['拍摄', r.shoot, 'c2'], ['后期', r.post, 'c3'], ['管理税费', r.mgmt + r.tax, 'c4']
    ];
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
      '<div class="rc-note">简化模型：人力按整月计，拍摄按天 / 条拆分，管理费与税费按比例计提。报价 = 单条成本 ÷ (1 − 毛利率)。实际报价还要考虑平台账期、返点与税费。</div>' +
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
    return {
      target: num(s.target), workdays: num(s.workdays), cycle: num(s.cycle), buffer: num(s.buffer),
      caps: {
        script: num(s.caps.script), shoot: num(s.caps.shoot), edit: num(s.caps.edit), review: num(s.caps.review)
      }
    };
  }
  function computeSchedule(v) {
    v = v || scheduleValues();
    var demand = v.workdays > 0 ? v.target / v.workdays : 0;
    var names = { script: '脚本', shoot: '拍摄', edit: '剪辑', review: '审核' };
    var caps = Object.keys(v.caps).map(function (k) {
      return { key: k, name: names[k], cap: v.caps[k], effective: v.caps[k] * (1 - v.buffer / 100) };
    });
    var bottleneck = caps.reduce(function (a, b) { return b.cap < a.cap ? b : a; }, caps[0]);
    var effective = bottleneck.effective;
    var gap = demand - effective;
    var wip = demand * v.cycle;
    var weeks = Math.max(1, Math.ceil(v.workdays / 5));
    var perWeek = v.target / weeks;
    var weekRows = [];
    var cum = 0;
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
        var dp = Math.round(r.demand / maxCap * 100);
        return '<div class="bar-row"><span class="bl">' + c.name + '</span><div class="track"><i class="' + (c.key === r.bottleneck.key ? 'c2' : 'c1') + '" style="width:' + p + '%"></i></div><span class="bv">' + c.cap + ' 条 / 天</span></div>';
      }).join('') + '</div>' +
      '<div class="rc-note">' + (r.feasible ? '当前产能可覆盖目标。把缓冲留出来，用来应对临时改稿与补拍。' : '建议：提升「' + r.bottleneck.name + '」产能、增加工作日、改批量节拍或外包部分环节；不要用加班硬顶。') + '</div>' +
      '<div class="sens-table"><table><thead><tr><th>周次</th><th>目标</th><th>拍摄日</th><th>累计</th></tr></thead><tbody>' +
      r.weekRows.map(function (w) {
        return '<tr><td>W' + w.week + '</td><td>' + Math.round(w.target) + '</td><td>' + w.shootDays + '</td><td>' + Math.round(w.cum) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="rc-actions"><button class="btn" data-action="export" data-kind="schedule">导出排期 CSV</button>' +
      '<button class="btn" data-action="tool-reset" data-tool="schedule">恢复默认</button></div></div>';
  }
  function scheduleFormHTML() {
    var s = state.tools.schedule;
    return '<form class="tool-form" id="schedule-form" autocomplete="off"><h3>千条级排期</h3>' +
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
    var profit = net - totalCost;
    var denom = (1 - v.taxRate / 100) * (v.share / 100) * (1 - v.fee / 100);
    var breakeven = denom > 0 ? totalCost / denom : 0;
    var roi = totalCost > 0 ? (profit / totalCost) * 100 : 0;
    var mktRecoup = Math.min(Math.max(net, 0), v.mkt);
    var afterMkt = net - mktRecoup;
    var prodRecoup = Math.min(Math.max(afterMkt, 0), v.prod);
    var investorProfit = net - v.mkt - v.prod;
    return {
      v: v, netBox: netBox, producer: producer, fee: fee, net: net, totalCost: totalCost,
      profit: profit, breakeven: breakeven, roi: roi, mktRecoup: mktRecoup,
      prodRecoup: prodRecoup, investorProfit: investorProfit
    };
  }
  function recoupResultHTML(r) {
    var max = Math.max(r.v.box, 1);
    var rows = [
      ['总票房', r.v.box, 'c1'], ['可分账', r.netBox, 'c1'], ['制片方', r.producer, 'c3'],
      ['发行代理费', r.fee, 'c2'], ['净分账', r.net, 'c3'], ['宣发回收', r.mktRecoup, 'c4'], ['制作回收', r.prodRecoup, 'c4'], ['利润', r.investorProfit, 'c4']
    ];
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
    var r = computeRecoup();
    var b = computeBudget();
    var s = computeSchedule();
    return {
      html: pageHead('TOOLKIT', '制片工具箱', '三个最常用的算账模型：单条成本、千条产能、票房回本。所有计算在你的浏览器本地完成，不上传任何数据。',
        '<a class="btn ghost" href="#/glossary">看不懂术语？查词典</a>') +
        '<div class="tool-nav"><a href="#tool-budget" data-action="jump" data-target="tool-budget">01 短视频预算</a>' +
        '<a href="#tool-schedule" data-action="jump" data-target="tool-schedule">02 千条级排期</a>' +
        '<a href="#tool-recoup" data-action="jump" data-target="tool-recoup">03 票房分账</a>' +
        '<a href="#tool-jd" data-action="jump" data-target="tool-jd">04 岗位工具</a>' +
        '<a href="#tool-templates" data-action="jump" data-target="tool-templates">05 Excel 模板</a></div>' +

        '<section class="tool-panel" id="tool-budget">' + budgetFormHTML() + '<div id="budget-result">' + budgetResultHTML(b) + '</div></section>' +
        '<section class="tool-panel" id="tool-schedule">' + scheduleFormHTML() + '<div id="schedule-result">' + scheduleResultHTML(s) + '</div></section>' +
        '<section class="tool-panel" id="tool-recoup">' + recoupFormHTML() + '<div id="recoup-result">' + recoupResultHTML(r) + '</div></section>' +

        '<section class="sec" id="tool-jd"><div class="sec-head"><h3>岗位工具包</h3><span class="sec-no">JD TOOLKIT / 6 TABLES</span></div>' +
        '<p class="small muted" style="margin-bottom:14px">招聘要求里的“表格、排期、台账、进度追踪”，落到工作里就是这 6 张表。全部已做进「执行制片工作台.xlsx」。</p>' +
        '<div class="grid grid-3">' + DATA.jdTools.map(function (t) {
          return '<div class="card pad-sm"><div class="eyebrow">TOOL ' + esc(t.icon) + ' · ' + esc(t.format) + '</div>' +
            '<h4 style="font:600 18px var(--serif);margin:8px 0 5px">' + esc(t.name) + '</h4>' +
            '<p class="small muted" style="line-height:1.75;min-height:44px">' + esc(t.use) + '</p>' +
            '<div class="tags" style="margin-top:8px">' + t.fields.slice(0, 6).map(function (f) { return '<span class="tag">' + esc(f) + '</span>'; }).join('') + '</div></div>';
        }).join('') + '</div>' +
        '<div class="insight-box green" style="margin-top:14px"><b>不会用？</b>先看“进度台账”和“风险登记”两张：一张管交付，一张管意外。面试时把这两张表讲清楚，比说“我很细心”有用得多。</div></section>' +

        '<section class="sec" id="tool-templates"><div class="sec-head"><h3>配套 Excel 模板</h3><span class="sec-no">DOWNLOAD / XLSX</span></div>' +
        '<div class="template-grid">' + DATA.templates.map(function (t) {
          return '<a class="template-card" href="' + encodeURI(t.file) + '" download><span class="tfile">' + esc(t.tag) + '</span><h4>' + esc(t.name) + '</h4>' +
            '<p>' + esc(t.desc) + '</p><span class="dl"><span>下载 .xlsx</span><span>↓</span></span></a>';
        }).join('') + '</div>' +
        '<p class="small muted" style="margin-top:12px">模板内的黄色单元格是输入项，其余带公式；下载后用 Excel / WPS 打开即可。</p></section>' +

        '<div class="quote-card" style="margin-top:28px"><span class="qmark">“</span><div><p>不要用“我很细心”证明你能做执行制片，用一张 1000 条的排期表和一张单条成本表证明。</p><cite>—— 工具箱使用说明</cite></div></div>',

      mount: function () {
        var bf = $('#budget-form');
        if (bf) {
          bf.addEventListener('input', function () {
            state.tools.budget = readBudgetForm();
            save();
            $('#budget-result').innerHTML = budgetResultHTML(computeBudget());
          });
        }
        var sf = $('#schedule-form');
        if (sf) {
          sf.addEventListener('input', function () {
            state.tools.schedule = readScheduleForm();
            save();
            $('#schedule-result').innerHTML = scheduleResultHTML(computeSchedule());
          });
        }
        var rf = $('#recoup-form');
        if (rf) {
          rf.addEventListener('input', function () {
            state.tools.recoup = readRecoupForm();
            save();
            $('#recoup-result').innerHTML = recoupResultHTML(computeRecoup());
          });
        }
      }
    };
  };

  function readBudgetForm() {
    var staff = $$('.staff-row').map(function (row) {
      return { role: row.getAttribute('data-role'), n: num($('.s-n', row).value), pay: num($('.s-pay', row).value) };
    });
    return {
      count: num($('#b-count').value), shootDays: num($('#b-shootDays').value), staff: staff,
      venue: num($('#b-venue').value), gear: num($('#b-gear').value), meal: num($('#b-meal').value),
      props: num($('#b-props').value), actor: num($('#b-actor').value),
      edit: num($('#b-edit').value), pack: num($('#b-pack').value), voice: num($('#b-voice').value),
      mgmt: num($('#b-mgmt').value), tax: num($('#b-tax').value), margin: num($('#b-margin').value)
    };
  }
  function readScheduleForm() {
    return {
      target: num($('#s-target').value), workdays: num($('#s-workdays').value), cycle: num($('#s-cycle').value), buffer: num($('#s-buffer').value),
      caps: {
        script: num($('#s-script').value), shoot: num($('#s-shoot').value), edit: num($('#s-edit').value), review: num($('#s-review').value)
      }
    };
  }
  function readRecoupForm() {
    return {
      prod: num($('#r-prod').value), mkt: num($('#r-mkt').value), box: num($('#r-box').value),
      share: num($('#r-share').value), fee: num($('#r-fee').value), taxRate: num($('#r-taxRate').value)
    };
  }

  /* ---------- 视图：术语词典 ---------- */
  function glossaryCategories() {
    var cats = ['全部'];
    DATA.glossary.forEach(function (g) { if (cats.indexOf(g.cat) === -1) cats.push(g.cat); });
    return cats;
  }
  function glossaryFiltered() {
    var q = ($('#glossary-search') && $('#glossary-search').value || '').trim().toLowerCase();
    var cat = state.ui.glossaryCat || '全部';
    return DATA.glossary.filter(function (g) {
      var okCat = cat === '全部' || g.cat === cat;
      var okQ = !q || (g.t + g.en + g.d + g.cat).toLowerCase().indexOf(q) > -1;
      return okCat && okQ;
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
    var count = DATA.glossary.length;
    return {
      html: pageHead('GLOSSARY', '术语词典', '制片人的黑话与硬概念。看不懂预算表、合同或发行方案时，先来这里查。',
        '<span class="tag">' + count + ' 个词条</span>') +
        '<div class="glossary-toolbar"><div class="search-box"><span class="sicon" aria-hidden="true"></span><input id="glossary-search" type="search" placeholder="搜索术语 / 英文 / 解释" autocomplete="off"></div>' +
        '<div class="cat-chips" id="cat-chips">' + cats.map(function (c) {
          return '<button class="cat-chip' + (state.ui.glossaryCat === c ? ' active' : '') + '" data-action="cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
        }).join('') + '</div><span class="glossary-count" id="glossary-count">' + count + ' 条</span></div>' +
        '<div class="glossary-grid" id="glossary-grid">' + glossaryGridHTML() + '</div>',
      mount: function () {
        var s = $('#glossary-search');
        if (s) {
          s.addEventListener('input', function () {
            $('#glossary-grid').innerHTML = glossaryGridHTML();
            var n = glossaryFiltered().length;
            $('#glossary-count').textContent = n + ' 条';
          });
        }
      }
    };
  };

  /* ---------- 视图：我的档案 ---------- */
  function resumeScanHTML() {
    var text = (state.resumeText || '').toLowerCase();
    var totalW = 0, hitW = 0;
    var hits = [], misses = [];
    DATA.scanKeywords.forEach(function (k) {
      totalW += k.w;
      var hit = text.indexOf(k.k.toLowerCase()) > -1;
      if (hit) { hitW += k.w; hits.push(k); } else { misses.push(k); }
    });
    var score = totalW ? Math.round(hitW / totalW * 100) : 0;
    var numbers = (text.match(/\d+(\.\d+)?\s*(%|万|条|部|人|天|个|年|月)?/g) || []).length;
    var missTop = misses.slice().sort(function (a, b) { return b.w - a.w; }).slice(0, 10);
    return '<div class="resume-analyze"><div class="ra-head"><div><div class="eyebrow">RESUME SCAN</div><div class="ra-score">' + score + '<small>% 关键词覆盖</small></div></div>' +
      '<div class="small muted" style="text-align:right">命中 ' + hits.length + ' / ' + DATA.scanKeywords.length + ' 个关键词<br>检测到 ' + numbers + ' 处数字 / 指标</div></div>' +
      '<div class="kw-title">已命中</div><div class="kw-list">' + (hits.length ? hits.map(function (k) { return '<span class="kw hit">' + esc(k.k) + '</span>'; }).join('') : '<span class="small muted">暂无</span>') + '</div>' +
      '<div class="kw-title">还缺（按岗位重要度排序）</div><div class="kw-list">' + (missTop.length ? missTop.map(function (k) { return '<span class="kw miss">' + esc(k.k) + '</span>'; }).join('') : '<span class="small muted">全部覆盖</span>') + '</div>' +
      '<p class="small muted" style="margin-top:12px">' + (numbers < 6 ? '量化数据偏少：每条经历尽量补上“多少条 / 多少人 / 多少天 / 多少 %”。' : '数字量不错，继续确保每个数字都能在面试中解释来源。') +
      ' 关键词不是让你堆词，而是提醒你：简历里要有“排期、台账、交付、供应商、成本、风险”这些制片语言。</p></div>';
  }
  VIEWS.profile = function () {
    var p = state.profile;
    var units = learnedCount();
    var tasks = 0, bests = 0;
    DATA.course.forEach(function (c) { if (dayData(c.id).task) tasks++; bests += quizStats(c.id).best; });
    var done = DATA.course.filter(function (c) { return dayComplete(c.id); }).length;
    return {
      html: pageHead('PROFILE', '我的档案', '所有数据只保存在这台电脑的浏览器里。简历与自评可以随时修改，岗位匹配会同步更新。',
        DATA.resume.pdf ? '<a class="btn ghost" href="' + encodeURI(DATA.resume.pdf) + '" target="_blank">打开原始简历 PDF</a>' : '') +
        '<section class="profile-hero"><div class="big-avatar">' + esc((p.name || '我').slice(0, 1)) + '</div>' +
        '<div><h3>' + esc(p.name) + '</h3><p>' + esc(p.current) + (p.city ? ' · ' + esc(p.city) : '') + ' · ' + (PUBLIC ? '多部剧集经验' : esc(DATA.resume.years) + '经验') + ' · 目标：' + esc(p.target) + '</p>' +
        '<div class="tags"><span class="tag red">' + esc(p.salary) + '</span>' +
        (PUBLIC
          ? '<span class="tag">公开版 · 匿名</span><span class="tag green">视效统筹背景</span>'
          : '<span class="tag">' + esc(DATA.resume.education) + '</span><span class="tag">' + esc(p.availability) + '</span><span class="tag green">多个项目</span><span class="tag green">多部平台 S 级</span>') +
        '</div></div>' +
        '<div class="ph-side">' +
        (p.phone ? 'PHONE<br>' + esc(p.phone) : '') +
        (p.phone && p.email ? '<br><br>' : '') +
        (p.email ? 'EMAIL<br>' + esc(p.email) : '') +
        (!p.phone && !p.email ? '公开版已隐藏联系方式' : '') +
        '</div></section>' +

        '<div class="stat-mini-grid" style="margin-top:18px">' +
        '<div class="stat-mini"><b>' + units + '</b><span>已掌握单元 / 40</span></div>' +
        '<div class="stat-mini"><b>' + tasks + '</b><span>已完成实战任务</span></div>' +
        '<div class="stat-mini"><b>' + bests + '</b><span>自测最佳总题数 / 20</span></div>' +
        '<div class="stat-mini"><b>' + done + '</b><span>已完成天数 / 5</span></div></div>' +

        '<section class="sec"><div class="sec-head"><h3>基本信息</h3><span class="sec-no">EDITABLE</span></div>' +
        '<form class="card" id="profile-form"><div class="field-row-3">' +
        '<div class="field"><label>姓名</label><input class="input" id="p-name" value="' + esc(p.name) + '"></div>' +
        '<div class="field"><label>当前职位</label><input class="input" id="p-current" value="' + esc(p.current) + '"></div>' +
        '<div class="field"><label>目标岗位</label><input class="input" id="p-target" value="' + esc(p.target) + '"></div></div>' +
        '<div class="field-row-3"><div class="field"><label>城市</label><input class="input" id="p-city" value="' + esc(p.city) + '"></div>' +
        '<div class="field"><label>期望薪资</label><input class="input" id="p-salary" value="' + esc(p.salary) + '"></div>' +
        '<div class="field"><label>到岗时间</label><input class="input" id="p-availability" value="' + esc(p.availability) + '"></div></div>' +
        '<div class="field-row"><div class="field"><label>电话</label><input class="input" id="p-phone" value="' + esc(p.phone) + '"></div>' +
        '<div class="field"><label>邮箱</label><input class="input" id="p-email" value="' + esc(p.email) + '"></div></div>' +
        '<div class="field"><label>一句话定位</label><textarea class="input" id="p-summary" rows="4">' + esc(p.summary) + '</textarea></div>' +
        '<button class="btn" type="button" data-action="save-profile">保存档案</button></form></section>' +

        '<section class="sec"><div class="sec-head"><h3>简历关键词体检</h3><span class="sec-no">JD KEYWORDS</span></div>' +
        '<div class="card"><p class="small muted" style="margin-bottom:10px">把简历文本粘在下面，点“开始体检”。系统会对照目标岗位关键词，标出已命中和缺失项（只在本地计算）。</p>' +
        '<textarea class="input" id="resume-text" rows="9" placeholder="粘贴简历文本...">' + esc(state.resumeText) + '</textarea>' +
        '<div class="data-actions"><button class="btn" data-action="scan-resume">开始体检</button>' +
        '<button class="btn ghost" data-action="save-resume">保存简历文本</button></div>' +
        '<div id="scan-result" style="margin-top:14px">' + resumeScanHTML() + '</div></div></section>' +

        '<section class="sec"><div class="sec-head"><h3>数据管理</h3><span class="sec-no">LOCAL ONLY</span></div>' +
        '<div class="card"><p class="small muted">学习进度、能力自评、工具参数与简历文本都保存在本机浏览器（localStorage）。换电脑或清缓存前，先导出备份。</p>' +
        '<div class="data-actions"><button class="btn ghost" data-action="export-data">导出全部数据 JSON</button>' +
        '<button class="btn ghost" data-action="import-data">导入数据 JSON</button>' +
        '<button class="btn ghost danger" data-action="reset-progress">清空学习进度</button></div>' +
        '<p class="small muted" style="margin-top:10px">“清空学习进度”不会删除个人档案与能力自评。</p></div></section>' +

        '<div class="quote-card" style="margin-top:26px"><span class="qmark">“</span><div><p>' + (PUBLIC
          ? '把经历从“我参与过”翻译成“我负责过什么、解决了什么问题、结果如何”。'
          : '你已经有 多部作品。接下来要做的，是把它们从“我参与过”翻译成“我负责过什么、解决了什么问题、结果如何”。') + '</p><cite>—— 档案页笔记</cite></div></div>'
    };
  };

  /* ---------- 交互：全局 ---------- */
  function toggleUnit(dayId, unitId) {
    openUnits[unitId] = !openUnits[unitId];
    var el = $('.unit[data-unit="' + unitId + '"]');
    if (el) {
      el.classList.toggle('open', !!openUnits[unitId]);
      var btn = $('.unit-toggle', el);
      if (btn) btn.setAttribute('aria-expanded', openUnits[unitId] ? 'true' : 'false');
    }
  }
  function toggleLearn(dayId, unitId, btn) {
    var d = dayData(dayId);
    var i = d.learned.indexOf(unitId);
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
  }
  function resetQuiz(dayId) {
    var d = dayData(dayId);
    d.quiz.answers = {};
    save();
    rerender();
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
  function rateSkill(skillId, value) {
    state.skills[skillId] = clamp(value, 0, 4);
    save();
    rerender();
  }
  function saveProfile() {
    state.profile.name = $('#p-name').value.trim() || '我';
    state.profile.current = $('#p-current').value.trim();
    state.profile.target = $('#p-target').value.trim();
    state.profile.city = $('#p-city').value.trim();
    state.profile.salary = $('#p-salary').value.trim();
    state.profile.availability = $('#p-availability').value.trim();
    state.profile.phone = $('#p-phone').value.trim();
    state.profile.email = $('#p-email').value.trim();
    state.profile.summary = $('#p-summary').value.trim();
    save();
    toast('档案已保存');
    rerender();
  }
  function saveResumeText() {
    state.resumeText = $('#resume-text').value;
    save();
    toast('简历文本已保存');
  }
  function importData() {
    var input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json';
    input.onchange = function () {
      var f = input.files && input.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(reader.result);
          var next = obj.state || obj;
          if (!next || !next.progress) throw new Error('文件缺少进度数据');
          localStorage.setItem(STORE, JSON.stringify(next));
          state = loadState();
          toast('导入成功');
          render();
        } catch (e) { toast('导入失败：' + e.message); }
      };
      reader.readAsText(f);
    };
    input.click();
  }
  function exportAll() {
    download('制片舱-数据备份-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ exportedAt: new Date().toISOString(), state: state }, null, 2), 'application/json');
  }
  function resetProgress() {
    if (!confirm('确定清空 5 天的学习进度、自测与任务勾选吗？个人档案和能力自评不会删除。')) return;
    state.progress = { days: {} };
    save();
    toast('学习进度已清空');
    rerender();
  }

  /* ---------- 导出 CSV ---------- */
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
      rows.push([]);
      rows.push(['需求日产能', s.demand.toFixed(1)]);
      rows.push(['有效日产能', s.effective.toFixed(1)]);
      rows.push(['瓶颈', s.bottleneck.name]);
      rows.push(['WIP', Math.round(s.wip)]);
      download('千条级排期-' + new Date().toISOString().slice(0, 10) + '.csv', csv(rows));
    } else if (kind === 'recoup') {
      var rr = computeRecoup();
      rows = [['指标', '数值（万元）'], ['制作成本', rr.v.prod], ['宣发成本', rr.v.mkt], ['总投入', rr.totalCost],
        ['总票房', rr.v.box], ['可分账票房', Math.round(rr.netBox)], ['制片方分账', Math.round(rr.producer)],
        ['发行代理费', Math.round(rr.fee)], ['制片方净分账', Math.round(rr.net)], ['宣发回收', Math.round(rr.mktRecoup)],
        ['制作回收', Math.round(rr.prodRecoup)], ['利润', Math.round(rr.profit)], ['回本票房', Math.round(rr.breakeven)], ['ROI(%)', rr.roi.toFixed(1)]];
      download('电影票房分账-' + new Date().toISOString().slice(0, 10) + '.csv', csv(rows));
    }
  }

  /* ---------- 全局事件 ---------- */
  function handleAction(e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    if (action !== 'jump' && el.tagName === 'A' && el.getAttribute('href') && el.getAttribute('href').charAt(0) !== '#') return;
    switch (action) {
      case 'toggle-unit': e.preventDefault(); toggleUnit(el.getAttribute('data-day'), el.getAttribute('data-unit')); break;
      case 'toggle-learn': e.preventDefault(); e.stopPropagation(); toggleLearn(el.getAttribute('data-day'), el.getAttribute('data-unit'), el); break;
      case 'answer': e.preventDefault(); answerQuiz(el.getAttribute('data-day'), +el.getAttribute('data-q'), +el.getAttribute('data-i'), el); break;
      case 'quiz-reset': e.preventDefault(); resetQuiz(el.getAttribute('data-day')); break;
      case 'play-video': e.preventDefault(); openVideo(el.getAttribute('data-day')); break;
      case 'close-modal': e.preventDefault(); closeModal(); break;
      case 'copy-path': e.preventDefault(); copyText(el.getAttribute('data-path')); break;
      case 'rate': e.preventDefault(); rateSkill(el.getAttribute('data-skill'), +el.getAttribute('data-value')); break;
      case 'reset-skills': e.preventDefault(); state.skills = defaultSkills(); save(); rerender(); toast('已恢复简历初评'); break;
      case 'reset-progress': e.preventDefault(); resetProgress(); break;
      case 'tool-reset': e.preventDefault(); state.tools[el.getAttribute('data-tool')] = clone(DATA.defaults[el.getAttribute('data-tool')]); save(); rerender(); toast('已恢复默认参数'); break;
      case 'export': e.preventDefault(); exportCSV(el.getAttribute('data-kind')); break;
      case 'jump': e.preventDefault(); var t = document.getElementById(el.getAttribute('data-target')); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); break;
      case 'cat': e.preventDefault(); state.ui.glossaryCat = el.getAttribute('data-cat'); save(); rerender(); break;
      case 'save-profile': e.preventDefault(); saveProfile(); break;
      case 'save-resume': e.preventDefault(); saveResumeText(); break;
      case 'scan-resume': e.preventDefault(); state.resumeText = $('#resume-text').value; save(); $('#scan-result').innerHTML = resumeScanHTML(); toast('体检完成'); break;
      case 'export-data': e.preventDefault(); exportAll(); break;
      case 'import-data': e.preventDefault(); importData(); break;
      default: break;
    }
  }
  function handleChange(e) {
    var el = e.target;
    if (el.getAttribute && el.getAttribute('data-action') === 'toggle-task') {
      var dayId = el.getAttribute('data-day');
      dayData(dayId).task = el.checked;
      save();
      updateDayProgress(dayId);
    }
  }
  function openNav() { document.body.classList.add('nav-open'); var b = $('#menu-btn'); if (b) b.setAttribute('aria-expanded', 'true'); }
  function closeNav() { document.body.classList.remove('nav-open'); var b = $('#menu-btn'); if (b) b.setAttribute('aria-expanded', 'false'); }
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var l = $('#theme-label');
    if (l) l.textContent = state.theme === 'dark' ? '纸张模式' : '放映厅模式';
  }
  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    save(); applyTheme();
  }

  function init() {
    applyTheme();
    updateRail();
    var mb = $('#menu-btn');
    if (mb) mb.addEventListener('click', function () { document.body.classList.contains('nav-open') ? closeNav() : openNav(); });
    var scrim = $('#scrim');
    if (scrim) scrim.addEventListener('click', closeNav);
    ['#theme-toggle', '#theme-toggle-top'].forEach(function (s) {
      var b = $(s); if (b) b.addEventListener('click', toggleTheme);
    });
    $$('.nav-item').forEach(function (a) { a.addEventListener('click', closeNav); });
    document.addEventListener('click', handleAction);
    document.addEventListener('change', handleChange);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeModal(); closeNav(); }
    });
    window.addEventListener('hashchange', function () { closeNav(); render(); });
    if (!location.hash) history.replaceState(null, '', '#/home');
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
