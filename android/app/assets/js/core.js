/* YakiQuiz Android — core runtime: state, storage, router, UI helpers, TTS */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'yakiquiz.state.v1';

  var DEFAULTS = {
    settings: {
      theme: 'system',
      level: 'N5',
      minQ: 2,
      maxQ: 5,
      reviewCount: 10,
      randomCount: 10,
      autoSpeak: true,
      rate: 0.92,
      kanaType: 'hira',
      kanaGroup: 'seion',
      // 'md' is the crisp 1.0× standard. Legacy storage values
      // (compact / normal / large) are still accepted by normalizeFz().
      fontSize: 'md'
    },
    stats: { days: {}, streak: 0, last: '', answered: 0, correct: 0 },
    kana: { mastered: {}, wrong: {}, written: {} },
    words: { known: {}, saved: [] },
    wrong: [],
    history: [],
    lessons: {},
    lastSession: null
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function merge(base, extra) {
    var out = clone(base);
    if (!extra || typeof extra !== 'object') return out;
    Object.keys(extra).forEach(function (k) {
      var v = extra[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
        out[k] = merge(out[k], v);
      } else if (v !== undefined) {
        out[k] = v;
      }
    });
    return out;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return clone(DEFAULTS);
      return merge(DEFAULTS, JSON.parse(raw));
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  var state = load();
  var saveTimer = null;

  function save(immediate) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    var write = function () {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* quota */ }
    };
    if (immediate) write(); else saveTimer = setTimeout(write, 120);
  }

  // 原地重置，保持 state 引用不变（各模块都持有同一个对象引用）
  function reset() {
    var fresh = clone(DEFAULTS);
    Object.keys(state).forEach(function (k) { delete state[k]; });
    Object.keys(fresh).forEach(function (k) { state[k] = fresh[k]; });
    state.settings.fontSize = normalizeFz(state.settings.fontSize);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(fzKey);
    } catch (e) {}
    setTheme('system');
  }

  // ---------- utilities ----------
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function yesterdayKey() {
    var d = new Date();
    d.setDate(d.getDate() - 1);
    return todayKey(d);
  }

  var WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

  function dateLabel(d) {
    d = d || new Date();
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WEEK[d.getDay()];
  }

  function timeLabel(ts) {
    var d = new Date(ts);
    return (d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function sample(arr, n) { return shuffle(arr).slice(0, n); }

  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // ---------- toast ----------
  var toastEl = null, toastTimer = null;
  function toast(msg, ms) {
    toastEl = toastEl || $('#toast');
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 1800);
  }

  // ---------- sheet ----------
  var sheetOpen = false;
  function sheet(html, opts) {
    opts = opts || {};
    var mask = $('#sheet-mask'), box = $('#sheet');
    if (!mask || !box) return;
    box.innerHTML = '<div class="sheet-grip"></div>' + html;
    box.classList.toggle('tall', !!opts.tall);
    mask.classList.add('open');
    sheetOpen = true;
    mask.onclick = function (e) { if (e.target === mask) closeSheet(); };
    var first = box.querySelector('[data-autofocus]');
    if (first && first.focus) { try { first.focus(); } catch (err) {} }
    if (opts.after) opts.after(box);
  }

  function closeSheet() {
    var mask = $('#sheet-mask');
    if (mask) mask.classList.remove('open');
    sheetOpen = false;
  }

  // ---------- confirm ----------
  function confirmBox(title, message, okText) {
    return new Promise(function (resolve) {
      var mask = $('#modal-mask'), box = $('#modal');
      if (!mask || !box) { resolve(window.confirm(message || title)); return; }
      box.innerHTML =
        '<div class="modal-title">' + esc(title) + '</div>' +
        (message ? '<div class="modal-body">' + esc(message) + '</div>' : '') +
        '<div class="modal-actions">' +
        '<button class="btn ghost" data-modal="0">取消</button>' +
        '<button class="btn primary" data-modal="1">' + esc(okText || '确定') + '</button>' +
        '</div>';
      mask.classList.add('open');
      function done(v) {
        mask.classList.remove('open');
        box.innerHTML = '';
        resolve(v);
      }
      box.querySelectorAll('[data-modal]').forEach(function (b) {
        b.onclick = function () { done(b.getAttribute('data-modal') === '1'); };
      });
      mask.onclick = function (e) { if (e.target === mask) done(false); };
    });
  }

  // ---------- theme ----------
  var bridge = global.Android || null;
  var themeKey = 'yakiquiz.theme';
  var fzKey = 'yakiquiz.fz';
  // Subtle, layout-safe reading sizes. Keep the old preset names for the
  // settings screen while clamping "large" to a barely perceptible step.
  var FONT_SIZES = { sm: 0.94, md: 1, lg: 1.05 };
  var FZ_PRESETS = { compact: 'sm', normal: 'md', large: 'lg' };
  var mediaTheme = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  var systemDark = !!mediaTheme.matches;

  function themeMode(mode) {
    return ['light', 'dark', 'system'].indexOf(mode) < 0 ? 'system' : mode;
  }

  function normalizeFz(mode) {
    if (mode === 'sm') return 'compact';
    if (mode === 'md') return 'normal';
    if (mode === 'lg') return 'large';
    return ['compact', 'normal', 'large'].indexOf(mode) < 0 ? 'normal' : mode;
  }

  function fzScale(mode) {
    var preset = FZ_PRESETS[normalizeFz(mode)] || 'md';
    return FONT_SIZES[preset] || 1;
  }

  function fontSizeLabel(mode) {
    var fz = normalizeFz(mode || state.settings.fontSize);
    return fz === 'large' ? '大字' : (fz === 'compact' ? '紧凑' : '标准');
  }

  function syncFzVar() {
    try {
      document.documentElement.style.setProperty('--fz', String(fzScale(state.settings.fontSize)));
    } catch (e) {}
  }

  function updateDrawerQuickState() {
    var themeBtn = $('.dr-theme-quick');
    if (themeBtn) {
      var themeLabel = isDark() ? '浅色' : '深色';
      themeBtn.textContent = themeLabel;
      themeBtn.setAttribute('aria-label', '切换到' + themeLabel);
    }
    var fzBtn = $('.dr-fz-quick');
    if (fzBtn) {
      var label = fontSizeLabel();
      fzBtn.textContent = '字号·' + label;
      fzBtn.setAttribute('aria-label', '切换字号，当前' + label);
    }
  }

  // The settings screen still writes data-fz directly; keep the inline --fz
  // override in sync so every entry point obeys the same 0.94 / 1.0 / 1.05 scale.
  function watchFzVar() {
    if (!global.MutationObserver || !document.documentElement) return;
    try {
      var observer = new global.MutationObserver(function () {
        var attr = document.documentElement.getAttribute('data-fz');
        if (attr) state.settings.fontSize = normalizeFz(attr);
        syncFzVar();
        updateDrawerQuickState();
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-fz'] });
    } catch (e) {}
  }

  try {
    state.settings.theme = themeMode(localStorage.getItem(themeKey) || state.settings.theme);
    var storedFz = localStorage.getItem(fzKey);
    state.settings.fontSize = normalizeFz(storedFz || state.settings.fontSize);
    // Persist legacy aliases (lg / md / sm) as the settings-screen names.
    if (storedFz && storedFz !== state.settings.fontSize) {
      try { localStorage.setItem(fzKey, state.settings.fontSize); } catch (e2) {}
    }
    if (bridge && bridge.isSystemDark) systemDark = !!bridge.isSystemDark();
  } catch (e) {}
  watchFzVar();
  syncFzVar();

  function isDark() {
    return state.settings.theme === 'dark' || (state.settings.theme === 'system' && systemDark);
  }

  function applyFontSize() {
    var fz = normalizeFz(state.settings.fontSize);
    state.settings.fontSize = fz;
    document.documentElement.setAttribute('data-fz', fz);
    syncFzVar();
    var fzBtn = $('.tb-fz');
    if (fzBtn) fzBtn.textContent = fontSizeLabel(fz);
    $$('.fz-seg button').forEach(function (button) {
      var selected = button.getAttribute('data-v') === fz;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    updateDrawerQuickState();
  }

  function applyTheme() {
    var dark = isDark();
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var themeMeta = $('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = dark ? '#111113' : '#F4F4F2';
    applyFontSize();
    if (bridge) {
      try {
        if (bridge.setThemeMode) bridge.setThemeMode(state.settings.theme);
        if (bridge.setTheme) bridge.setTheme(dark);
      } catch (e) {}
    }
    var quick = $('.theme-quick-btn');
    if (quick) {
      quick.textContent = dark ? '浅色' : '深色';
      quick.setAttribute('aria-label', dark ? '切换到浅色' : '切换到深色');
    }
    $$('.theme-seg button').forEach(function (button) {
      var selected = button.getAttribute('data-v') === state.settings.theme;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    if (global.YQ_WRITE && global.YQ_WRITE.redraw) global.YQ_WRITE.redraw();
  }

  function setTheme(mode) {
    state.settings.theme = themeMode(mode);
    try { localStorage.setItem(themeKey, state.settings.theme); } catch (e) {}
    save(true);
    applyTheme();
  }

  function setFontSize(mode) {
    state.settings.fontSize = normalizeFz(mode);
    try { localStorage.setItem(fzKey, state.settings.fontSize); } catch (e) {}
    save(true);
    applyFontSize();
  }

  function cycleFontSize() {
    var cur = normalizeFz(state.settings.fontSize);
    var next = cur === 'normal' ? 'large' : (cur === 'large' ? 'compact' : 'normal');
    setFontSize(next);
    toast('字号已切换为：' + fontSizeLabel(next) + ' · ' + fzScale(next).toFixed(2) + '×', 1400);
  }

  function toggleDarkQuick() { setTheme(isDark() ? 'light' : 'dark'); }

  function onSystemThemeChanged(dark) {
    systemDark = !!dark;
    if (state.settings.theme === 'system') applyTheme();
  }

  function themeColors() {
    var style = global.getComputedStyle(document.documentElement);
    return {
      padGridOuter: style.getPropertyValue('--pad-grid-outer').trim(),
      padGridInner: style.getPropertyValue('--pad-grid-inner').trim(),
      padRef: style.getPropertyValue('--pad-ref').trim(),
      padStroke: style.getPropertyValue('--pad-stroke').trim()
    };
  }

  if (!bridge) {
    var updateMediaTheme = function (event) { onSystemThemeChanged(event.matches); };
    if (mediaTheme.addEventListener) mediaTheme.addEventListener('change', updateMediaTheme);
    else mediaTheme.addListener(updateMediaTheme);
  }

  // ---------- Japanese speech ----------
  var kana = /[ぁ-ゖァ-ヺｦ-ﾟ]/;
  var han = /[一-龯㐀-䶿々〆〇]/;

  // Characters that exist only in simplified Chinese (or Chinese-only
  // particles). Japanese shinjitai such as 来 / 点 / 国 / 当 / 前 / 高 / 会 /
  // 社 / 体 / 机 / 将 / 与 / 没 / 写 are deliberately NOT listed here: they are
  // ordinary Japanese kanji and must never split a Japanese run.
  var CN_CHARS = '这为给让从说请们吗题词课语读汉后个还选项应现惯务动确规线释讲转听边够过对进开关实发类两办见觉帮谢难结时长爱欢义该种东电脑认经总简单么很她它您你谁哪呢吧啊呀哦嗯头岁儿车马鸟鱼龙龟鸡鸭鹅钱银铁钢钟饭饮买卖贵样问错误虽书图馆药乐气变广艺步产业举习绘录议论谈闻试权约备兴历运扫质职咖啡则别并带员团围园场厂师张强术态势观战证资济价值费邮话视译练验预';
  var CN_PHRASES = ['不是','就是','但是','而是','也是','只是','还是','可是','于是','所以','如果','可以','以及','相当于','本句','礼貌体','句子','日文','中文','例如','比如','句意','接在','今天','明天','昨天','前天','想要','知道','没有','一起','时候'];
  var chineseBoundary = new RegExp('[' + CN_CHARS + ']|' + CN_PHRASES.join('|'), 'g');
  var chineseAny = new RegExp('[' + CN_CHARS + ']|' + CN_PHRASES.join('|'));
  var quotePattern = /「[^」]*」|『[^』]*』|（[^）]*）|\([^)]*\)/g;
  var japaneseRun = /[ぁ-ゖァ-ヺｦ-ﾟ一-龯㐀-䶿々〆〇ー―〜～0-9０-９]+(?:[ \u3000・、。！？?!0-9０-９]+[ぁ-ゖァ-ヺｦ-ﾟ一-龯㐀-䶿々〆〇ー―〜～0-9０-９]+)*[。！？」』!?]?/g;

  // Pure-kanji Japanese words that are safe to read outside an isJa context.
  // This list is intentionally small: Chinese prose also contains many common
  // Han words, and reading all of them would leak Chinese into TTS.
  var JP_KANJI_SAFE = Object.create(null);
  ('中国 日本 会社員 日本語 日本人 外国 外国人 学生 学校 会社 社会 会話 電話 電車 駅 病院 銀行 郵便局 公園 ' +
   '映画館 美術館 図書館 交番 信号 交差点 横断歩道 駐車場 空港 新幹線 地下鉄 旅行 買い物 料理 掃除 ' +
   '洗濯 宿題 試験 質問 説明 約束 準備 用意 用事 予定 経験 興味 趣味 特技 習慣 文化 歴史 地理 科学 ' +
   '数学 音楽 映画 絵画 写真 運動 散歩 一人 二人 大人 子供 家族 両親 兄弟 姉妹 祖父 祖母 友達 名前 ' +
   '年齢 住所 誕生日 天気 元気 病気 薬 歯医者 眼科 外科 内科 漢字 平仮名 片仮名 文法 単語 発音 授業 ' +
   '教室 体育館 自転車 今日 明日 昨日 毎日 今朝 今年 来年 去年 時間 先生 本当 大丈夫').split(' ').forEach(function (word) {
    if (word) JP_KANJI_SAFE[word] = 1;
  });

  var vocabCache = null;
  var vocabCacheCount = -1;
  function vocabMap() {
    var list = global.YQ_VOCAB || [];
    if (vocabCache && vocabCacheCount === list.length) return vocabCache;
    var map = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (item && item.w) map[item.w] = item.r || true;
    }
    vocabCache = map;
    vocabCacheCount = list.length;
    return map;
  }

  function isKnownJapaneseWord(word) {
    var value = String(word || '').trim();
    if (!value) return false;
    if (JP_KANJI_SAFE[value]) return true;
    return !!vocabMap()[value];
  }

  function allMatches(text, regex) {
    var flags = regex.flags.indexOf('g') >= 0 ? regex.flags : regex.flags + 'g';
    var re = new RegExp(regex.source, flags);
    var out = [], m;
    while ((m = re.exec(text)) !== null) {
      out.push(m);
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }

  function hasJapanese(text, opts) {
    var value = String(text == null ? '' : text);
    if (!value.trim()) return false;
    if (opts && opts.reading && kana.test(String(opts.reading))) return true;
    if (kana.test(value)) return true;
    if (opts && opts.isJa) return han.test(value);
    return !!JP_KANJI_SAFE[value.trim()];
  }

  // A quote that contains no kana is Japanese only when it looks like a
  // Japanese lexeme (or a short kanji compound), not Chinese prose.
  function isJapaneseQuoteText(text) {
    var value = String(text || '');
    if (kana.test(value)) return true;
    var compact = value.replace(/[\s\u3000・、。，．！？?!「」『』（）()【】〔〕〈〉《》…—―〜～\[\]]/g, '');
    if (!compact || !han.test(compact)) return false;
    if (chineseAny.test(compact)) return false;
    if (isKnownJapaneseWord(compact)) return true;
    if (compact.length === 1) return false;
    return compact.length <= 12 && /^[一-龯㐀-䶿々〆〇0-9０-９]+$/.test(compact);
  }

  // Chinese prose can touch a Japanese run without punctuation (是学生です).
  // Trim only the few copulas/particles that cannot start a Japanese word,
  // with exceptions for real Japanese words such as 是非 / 了解 / 在宅.
  function trimChineseLead(value) {
    var previous;
    do {
      previous = value;
      value = value.replace(/^(?:是(?!非|正)|的(?!確)|了(?!解|承|知|見)|在(?!宅|庫|院|学|住|日|留|籍|任|職|来|る|り)|于|也)/, '');
    } while (value !== previous);
    return value;
  }

  function scanRuns(text, base, quoted, opts) {
    var runs = [];
    var isJaContext = !!(opts && opts.isJa);
    var offset = 0;
    allMatches(text, chineseBoundary).concat([{ index: text.length, 0: '' }]).forEach(function (separator) {
      var fragment = text.slice(offset, separator.index);
      allMatches(fragment, japaneseRun).forEach(function (match) {
        var raw = match[0].replace(/[」』]$/, '');
        var value = quoted ? raw : trimChineseLead(raw);
        if (!value) return;
        var leading = raw.length - value.length;
        // A lone particle between two quotes (「学生」と「会社員」) is not
        // worth a separate utterance and makes the queue sound choppy.
        if (!quoted && value.length <= 3 && /^[はがをにでともやのへからまでより]+$/.test(value)) return;
        if (!kana.test(value) && !isJaContext && !JP_KANJI_SAFE[value]) return;
        if (!hasJapanese(value, isJaContext ? { isJa: true } : null)) return;
        var start = base + offset + match.index + leading;
        runs.push({ start: start, end: start + value.length, text: value });
      });
      offset = separator.index + separator[0].length;
    });
    return runs;
  }

  function japaneseParts(text, opts) {
    var parts = [];
    var offset = 0;
    allMatches(text, quotePattern).forEach(function (quote) {
      var start = quote.index;
      parts = parts.concat(scanRuns(text.slice(offset, start), offset, false, opts));
      var inner = quote[0].slice(1, -1);
      var end = start + quote[0].length;
      if (kana.test(inner)) {
        var spoken = scanRuns(inner, 0, true, null).map(function (part) { return part.text; });
        if (spoken.length) parts.push({ start: start, end: end, text: spoken.join('／'), runs: spoken });
      } else if (han.test(inner) && isJapaneseQuoteText(inner)) {
        var clean = inner.replace(/^\s+|\s+$/g, '');
        if (clean) parts.push({ start: start, end: end, text: clean, runs: [clean] });
      }
      offset = end;
    });
    return parts.concat(scanRuns(text.slice(offset), offset, false, opts));
  }

  function extractJapaneseRuns(rawText, opts) {
    var result = [];
    japaneseParts(String(rawText || ''), opts).forEach(function (part) {
      (part.runs || [part.text]).forEach(function (run) {
        var value = String(run == null ? '' : run).trim();
        if (value && value !== result[result.length - 1]) result.push(value);
      });
    });
    return result;
  }

  function formatInlineQuotes(rawText, opts) {
    var text = String(rawText || '');
    var html = '';
    var offset = 0;
    japaneseParts(text, opts).forEach(function (part) {
      html += esc(text.slice(offset, part.start)) +
        '<span class="jp-quote" role="button" tabindex="0" data-act="speakQuote" data-text="' +
        esc(part.text) + '">' + esc(text.slice(part.start, part.end)) + '</span>';
      offset = part.end;
    });
    return html + esc(text.slice(offset));
  }

  var stemBreak = /\n|[A-Za-z](?=[「『])|[「」『』【】〔〕〈〉《》]|（\s*）|\(\s*\)|\[\s*[_＿]+\s*\]|[_＿]{2,}|\[\s*★\s*\]|★|[。、，．！？?!…]/g;
  function formatStemSegments(rawStem) {
    var text = String(rawStem || '').replace(/\r\n?/g, '\n');
    var html = '';
    var offset = 0;
    function segment(end) {
      var value = text.slice(offset, end);
      if (!value) return '';
      if (!canSpeak(value, { isJa: true })) return esc(value);
      return '<span class="tap-seg" role="button" tabindex="0" data-act="speakSeg" data-ja="1" data-text="' +
        esc(value.trim()) + '">' + esc(value) + '</span>';
    }
    allMatches(text, stemBreak).forEach(function (separator) {
      var start = separator.index;
      var mark = separator[0];
      if ('。、，．！？?!…'.indexOf(mark) >= 0) html += segment(start + mark.length);
      else {
        html += segment(start);
        if (mark === '\n') html += '<br>';
        else if (mark.indexOf('★') >= 0) html += '<span class="star-slot">★</span>';
        else if (/^[（(\[_＿]/.test(mark)) html += '<span class="blank">（　）</span>';
        else html += esc(mark);
      }
      offset = start + mark.length;
    });
    return html + segment(text.length);
  }

  function canSpeak(text, opts) {
    return hasJapanese(text, opts);
  }

  var speechToken = 0;
  var activeElement = null;
  var activeElements = [];
  var pending = null;
  var nextUtterance = 0;

  function collectSpeakEls(opts) {
    var els = [];
    function add(el) {
      if (!el || el.nodeType !== 1 || !el.classList || els.indexOf(el) >= 0) return;
      els.push(el);
    }
    if (opts) {
      add(opts.el);
      if (opts.els && opts.els.nodeType === 1) add(opts.els);
      else if (opts.els) Array.prototype.slice.call(opts.els).forEach(add);
    }
    return els;
  }

  function markSpeaking(els, on) {
    (els || []).forEach(function (el) {
      if (!el || !el.classList) return;
      if (on) el.classList.add('speaking');
      else el.classList.remove('speaking');
    });
  }

  // ---------- hybrid native kana studio audio ----------
  // YQ_KANA_AUDIO maps every isolated hiragana / katakana / yoon syllable to a
  // studio clip stem under audio/kana/. Only an exact single-syllable match
  // takes this zero-latency path; words, sentences and custom readings keep
  // going to VOICEVOX (0.vvm) so their prosody stays natural.
  var activeKanaAudio = null;
  var kanaAudioCache = {};

  function lookupKanaAudio(text) {
    var key = String(text || '').trim();
    if (!key) return '';
    if (global.YQ_KANA_AUDIO && global.YQ_KANA_AUDIO[key]) {
      return 'audio/kana/' + global.YQ_KANA_AUDIO[key] + '.mp3';
    }
    return '';
  }

  // One Audio element per clip is created once and reused forever, so
  // replaying the same kana starts from a warm cache (0ms latency).
  function kanaAudioFor(src) {
    var cached = kanaAudioCache[src];
    if (cached) return cached;
    if (typeof global.Audio !== 'function') return null;
    var audio;
    try { audio = new global.Audio(src); } catch (e) { return null; }
    try { audio.preload = 'auto'; } catch (e) {}
    kanaAudioCache[src] = audio;
    return audio;
  }

  function releaseKanaAudio(audio) {
    if (!audio) return;
    try { audio.onended = null; audio.onerror = null; } catch (e) {}
    try { audio.pause(); audio.currentTime = 0; } catch (e) {}
    if (activeKanaAudio === audio) activeKanaAudio = null;
  }

  function onNativeTtsDone(id, ok) {
    // Native voices finish at a different moment than the final mora; always
    // tear the karaoke sweep down so no stale highlight survives playback.
    if (!id || !kara.id || String(id) === String(kara.id)) karaStop();
    if (!pending || pending.id !== id) return;
    var utterance = pending;
    pending = null;
    clearTimeout(utterance.timer);
    utterance.resolve(!!ok);
  }

  function clearSpeaking() {
    markSpeaking(activeElements, false);
    activeElement = null;
    activeElements = [];
  }

  function stopSpeak() {
    speechToken++;
    // A native studio clip is not owned by the bridge, so kill it here first.
    releaseKanaAudio(activeKanaAudio);
    activeKanaAudio = null;
    clearSpeaking();
    karaStop();
    if (pending) onNativeTtsDone(pending.id, false);
    try {
      if (bridge && bridge.stopSpeak) bridge.stopSpeak();
      else if (!bridge && global.speechSynthesis) global.speechSynthesis.cancel();
    } catch (e) {}
  }

  function failUtterance(id) {
    // In a desktop browser with no Japanese voice the engine fails instantly.
    // Keep the estimated karaoke sweep alive long enough to preview, then let
    // the normal onNativeTtsDone teardown clear it.
    if (kara.el && !kara.native && kara.spans.length) {
      var token = kara.token;
      var wait = 180 + kara.spans.length * 165 + 500;
      setTimeout(function () {
        if (token !== kara.token) return;
        if (kara.el && kara.native) return;
        onNativeTtsDone(id, false);
      }, wait);
      return;
    }
    onNativeTtsDone(id, false);
  }

  function startUtterance(text, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var id = 'ja-' + (++nextUtterance);
      if (kara.el) kara.id = id;
      var rate = opts.rate || state.settings.rate || 0.92;
      pending = {
        id: id, resolve: resolve,
        timer: setTimeout(function () { stopSpeak(); }, Math.max(20000, text.length * 1000))
      };

      // VOICEVOX (or the browser system voice): used for every word / sentence
      // and as the safety net whenever a studio clip cannot play.
      function startEngineSpeech() {
        try {
          if (bridge && bridge.speakJa) bridge.speakJa(text, rate, !!opts.isKana, id);
          else if (!bridge && global.speechSynthesis) {
            var voices = global.speechSynthesis.getVoices();
            var voice = voices.find(function (v) { return /^ja(?:-|_|\b)/i.test(v.lang); });
            if (!voice) return failUtterance(id);
            var utterance = new SpeechSynthesisUtterance(text);
            utterance.voice = voice;
            utterance.lang = 'ja-JP';
            utterance.rate = rate;
            utterance.onend = function () { onNativeTtsDone(id, true); };
            utterance.onerror = function () { onNativeTtsDone(id, false); };
            global.speechSynthesis.speak(utterance);
          } else failUtterance(id);
        } catch (e) { failUtterance(id); }
      }

      // An isolated kana / yoon syllable hits the cached studio clip first.
      var kanaClip = lookupKanaAudio(text);
      var audio = kanaClip ? kanaAudioFor(kanaClip) : null;
      if (audio) {
        var fellBack = false;
        var fallBack = function () {
          // Missing file, unsupported codec or a blocked autoplay must never
          // go silent: hand the very same utterance to the native engine.
          if (fellBack) return;
          fellBack = true;
          if (activeKanaAudio === audio) activeKanaAudio = null;
          try { audio.onended = null; audio.onerror = null; } catch (e) {}
          try { audio.pause(); } catch (e) {}
          // The session may have been stopped while the clip was loading.
          if (!pending || pending.id !== id) return;
          startEngineSpeech();
        };
        if (activeKanaAudio && activeKanaAudio !== audio) releaseKanaAudio(activeKanaAudio);
        activeKanaAudio = audio;
        try { audio.currentTime = 0; } catch (e) {}
        audio.playbackRate = Math.max(0.65, Math.min(1.25, rate || 1.0));
        audio.onended = function () {
          if (activeKanaAudio === audio) activeKanaAudio = null;
          onNativeTtsDone(id, true);
        };
        audio.onerror = function () { fallBack(); };
        var p = null;
        try { p = audio.play(); } catch (e) { fallBack(); return; }
        if (p && typeof p.catch === 'function') p.catch(function () { fallBack(); });
        return;
      }
      startEngineSpeech();
    });
  }

  function ttsCapsInfo() {
    if (!bridge || !bridge.ttsCaps) return null;
    try { return JSON.parse(bridge.ttsCaps()); } catch (e) { return null; }
  }

  var ttsNotice = '';
  function showTtsNotice(kind) {
    if (ttsNotice === kind) return;
    // A definitively failed engine must never fall back to the "preparing" hint.
    if (kind === 'loading' && ttsNotice === 'failed') return;
    ttsNotice = kind;
    if (kind === 'failed') toast('离线语音初始化失败，请到「设置 → 诊断与崩溃日志」导出日志', 3200);
    else if (kind === 'unavailable') toast('macOS 未检测到日语语音，请先在系统设置中添加日语语音', 3200);
    else toast('语音引擎准备中…', 1600);
  }

  function notifyTtsLoading(opts) {
    if (!opts || !opts.user || !opts.el) return;
    if (!bridge) {
      var voices = global.speechSynthesis && global.speechSynthesis.getVoices
        ? global.speechSynthesis.getVoices() : [];
      if (!voices || !voices.length) showTtsNotice('loading');
      else ttsNotice = '';
      return;
    }
    var caps = ttsCapsInfo();
    var ready = false;
    if (caps) ready = !!(caps.local || caps.sysJa);
    else {
      try { ready = !!(bridge.ttsAvailable && bridge.ttsAvailable()); } catch (e) { ready = false; }
    }
    if (ready) { ttsNotice = ''; return; }
    if (caps && caps.state === 'unavailable' && !caps.sysJa) {
      showTtsNotice('unavailable');
      return;
    }
    if (!caps || caps.loading || caps.state === 'loading' || caps.state === 'idle') {
      showTtsNotice('loading');
      return;
    }
    if (caps.state === 'failed' && !caps.local && !caps.sysJa) showTtsNotice('failed');
    else showTtsNotice('loading');
  }

  // ---------- real-time karaoke highlight ----------
  // One `.mo` span is one spoken unit. Small yoon / vowel kana merge into the
  // preceding kana so a span never splits a single mora (きょ / ふぁ / ウィ).
  var KARA_SMALL = 'ゃゅょぁぃぅぇぉャュョァィゥェォ';
  var KARA_MOJI = /[ぁ-ゖァ-ヺｦ-ﾟーｰ一-龯㐀-䶿々〆〇]/;

  function karaokeHtml(text) {
    var value = String(text == null ? '' : text);
    var html = '';
    var buffer = '';
    var mora = 0;
    function flush() {
      if (!buffer) return;
      html += '<span class="mo" data-m="' + mora + '">' + esc(buffer) + '</span>';
      mora++;
      buffer = '';
    }
    for (var i = 0; i < value.length; i++) {
      var ch = value.charAt(i);
      if (KARA_MOJI.test(ch)) {
        // ゃゅょ / ぁぃぅぇぉ and their katakana forms ride on the previous unit.
        if (buffer && KARA_SMALL.indexOf(ch) < 0) flush();
        buffer += ch;
      } else {
        flush();
        html += esc(ch);
      }
    }
    flush();
    return html;
  }

  var kara = {
    el: null, spans: [], starts: [], ends: [],
    raf: 0, fallback: 0, startMs: 0, token: 0,
    active: -1, doneUpTo: -1, finished: false, native: false, id: ''
  };

  function karaNow() {
    return (global.performance && global.performance.now) ? global.performance.now() : Date.now();
  }

  function karaRequest(fn) {
    if (global.requestAnimationFrame) return global.requestAnimationFrame(fn);
    return setTimeout(function () { fn(karaNow()); }, 16);
  }

  function karaCancelFrame() {
    if (kara.raf) {
      if (global.cancelAnimationFrame) global.cancelAnimationFrame(kara.raf);
      else clearTimeout(kara.raf);
      kara.raf = 0;
    }
    if (kara.fallback) { clearTimeout(kara.fallback); kara.fallback = 0; }
  }

  function karaClearMarks(el) {
    var root = el || kara.el;
    if (!root || !root.querySelectorAll) return;
    var lit = root.querySelectorAll('.mo.kara, .mo.kara-done');
    for (var i = 0; i < lit.length; i++) {
      lit[i].classList.remove('kara');
      lit[i].classList.remove('kara-done');
    }
  }

  function karaStop() {
    kara.token++;
    karaCancelFrame();
    karaClearMarks(kara.el);
    kara.el = null;
    kara.spans = [];
    kara.starts = [];
    kara.ends = [];
    kara.active = -1;
    kara.doneUpTo = -1;
    kara.finished = false;
    kara.native = false;
    kara.id = '';
  }

  function karaResolveEl(opts) {
    var el = opts && opts.karaokeEl;
    if (typeof el === 'string') {
      try { el = document.querySelector(el); } catch (e) { el = null; }
    }
    if (!el && opts && opts.el && opts.el.closest) {
      el = opts.el.closest('.kara-box, [data-kara]');
      // Some cards place the speak button beside the lyrics box rather than
      // inside it; check the immediate wrapper as a last convenience.
      if (!el && opts.el.parentNode && opts.el.parentNode.querySelector) {
        el = opts.el.parentNode.querySelector('.kara-box, [data-kara]');
      }
    }
    return el && el.nodeType === 1 ? el : null;
  }

  function karaPrepare(el, spans) {
    karaStop();
    kara.el = el;
    kara.spans = spans;
    kara.startMs = 0;
    karaClearMarks(el);
    var token = kara.token;
    // Native VOICEVOX calls __onTtsTimings immediately. Browsers and fallback
    // system voices never do, so after 180ms we run an estimated 165ms / mora
    // sweep to keep the desktop preview alive.
    kara.fallback = setTimeout(function () {
      kara.fallback = 0;
      if (token !== kara.token || kara.native || !kara.el) return;
      karaEstimate(token);
    }, 180);
  }

  function karaStart(opts) {
    var el = karaResolveEl(opts);
    if (!el) return;
    var spans = el.querySelectorAll ? el.querySelectorAll('.mo') : [];
    if (!spans.length) return;
    karaPrepare(el, Array.prototype.slice.call(spans));
  }

  function karaDiscover() {
    var list = document.querySelectorAll('.kara-box, [data-kara]');
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect();
      if (r.width > 8 && r.height > 8 && list[i].querySelector('.mo')) return list[i];
    }
    return null;
  }

  function karaTimings(list) {
    var out = [];
    if (!list || !list.length) return out;
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var s = Number(item.s != null ? item.s : item.start);
      var e = Number(item.e != null ? item.e : item.end);
      if (!isFinite(s) || !isFinite(e)) continue;
      if (e < s) { var swap = s; s = e; e = swap; }
      out.push({ s: s, e: e });
    }
    if (!out.length) return out;
    var max = 0;
    for (var j = 0; j < out.length; j++) if (out[j].e > max) max = out[j].e;
    // Android / iOS report milliseconds; tolerate second-based payloads.
    if (max > 0 && max < 20) {
      for (var k = 0; k < out.length; k++) { out[k].s *= 1000; out[k].e *= 1000; }
    }
    out.sort(function (a, b) { return a.s - b.s; });
    return out;
  }

  // Kanji tokens can make the span count differ from the mora count. Sample
  // the timing curve proportionally so a 2-kanji / 5-mora word still sweeps
  // evenly instead of racing ahead or stalling on the last token.
  function karaBoundary(list, pos, isEnd) {
    var n = list.length;
    if (pos <= 0) return list[0].s;
    if (pos >= n) return list[n - 1].e;
    var i = Math.floor(pos);
    var frac = pos - i;
    if (frac < 0.0001) return isEnd ? list[i - 1].e : list[i].s;
    return list[i].s + (list[i].e - list[i].s) * frac;
  }

  function karaMap(list) {
    var n = kara.spans.length;
    var m = list.length;
    if (!n || !m) return false;
    var starts = new Array(n);
    var ends = new Array(n);
    for (var i = 0; i < n; i++) {
      starts[i] = karaBoundary(list, i * m / n, false);
      ends[i] = karaBoundary(list, (i + 1) * m / n, true);
      if (ends[i] < starts[i]) ends[i] = starts[i];
    }
    kara.starts = starts;
    kara.ends = ends;
    return true;
  }

  function karaPaint(elapsed, token) {
    if (token !== kara.token) return true;
    var spans = kara.spans;
    var count = spans.length;
    if (!count) return true;
    var active = -1;
    var done = -1;
    for (var i = 0; i < count; i++) {
      if (elapsed >= kara.ends[i]) done = i;
      else if (elapsed >= kara.starts[i]) { active = i; break; }
      else break;
    }
    if (done > kara.doneUpTo) {
      for (var d = Math.max(0, kara.doneUpTo + 1); d <= done; d++) {
        if (!spans[d]) continue;
        spans[d].classList.remove('kara');
        spans[d].classList.add('kara-done');
      }
      kara.doneUpTo = done;
    }
    if (active !== kara.active) {
      var prev = kara.active;
      if (prev >= 0 && spans[prev]) {
        spans[prev].classList.remove('kara');
        if (prev !== active) spans[prev].classList.add('kara-done');
      }
      if (active >= 0 && spans[active]) {
        spans[active].classList.add('kara');
        spans[active].classList.remove('kara-done');
      }
      kara.active = active;
    }
    if (elapsed > kara.ends[count - 1] + 220) {
      kara.finished = true;
      return true;
    }
    return false;
  }

  function karaLoop(token) {
    if (token !== kara.token) return;
    karaCancelFrame();
    function tick(now) {
      kara.raf = 0;
      if (token !== kara.token) return;
      var elapsed = Math.max(0, now - kara.startMs);
      var ended = karaPaint(elapsed, token);
      if (!ended && token === kara.token) kara.raf = karaRequest(tick);
    }
    kara.raf = karaRequest(tick);
  }

  function karaEstimate(token) {
    if (token !== kara.token || !kara.spans.length) return;
    var per = 165;
    var n = kara.spans.length;
    var starts = new Array(n);
    var ends = new Array(n);
    for (var i = 0; i < n; i++) {
      starts[i] = i * per;
      ends[i] = (i + 1) * per;
    }
    kara.starts = starts;
    kara.ends = ends;
    kara.native = false;
    kara.finished = false;
    kara.active = -1;
    kara.doneUpTo = -1;
    kara.startMs = karaNow();
    karaPaint(0, token);
    karaLoop(token);
  }

  function onTtsTimings(id, timings) {
    if (arguments.length === 1 && Array.isArray(id)) { timings = id; id = ''; }
    if (typeof timings === 'string') {
      try { timings = JSON.parse(timings); } catch (e) { return; }
    }
    var list = karaTimings(timings);
    if (!list.length) return;
    if (!pending && !kara.el) return;
    var targetId = id == null ? '' : String(id);
    if (targetId && pending && pending.id && targetId !== pending.id) return;
    if (targetId && kara.id && targetId !== kara.id) return;

    if (!kara.el || !document.body.contains(kara.el)) {
      var found = karaDiscover();
      if (!found) return;
      var spans = found.querySelectorAll('.mo');
      if (!spans.length) return;
      karaPrepare(found, Array.prototype.slice.call(spans));
    } else {
      // A live re-render may have replaced the spans while the container
      // itself stayed mounted; always re-query before painting.
      var live = kara.el.querySelectorAll('.mo');
      if (live.length) kara.spans = Array.prototype.slice.call(live);
    }
    if (!kara.el) return;
    karaCancelFrame();
    kara.native = true;
    kara.finished = false;
    kara.active = -1;
    kara.doneUpTo = -1;
    karaClearMarks(kara.el);
    if (!karaMap(list)) return;
    kara.startMs = karaNow();
    var token = kara.token;
    karaPaint(0, token);
    karaLoop(token);
  }

  global.__onTtsTimings = function () { return onTtsTimings.apply(null, arguments); };

  async function speakQueue(runs, opts) {
    opts = opts || {};
    var spoken = (runs || []).map(function (run) {
      return String(run == null ? '' : run).trim();
    }).filter(function (run) { return run.length > 0; });
    if (!spoken.length) return;
    var els = collectSpeakEls(opts);
    notifyTtsLoading(opts);
    var toggled = opts.el && opts.el === activeElement;
    stopSpeak();
    if (toggled) return;
    karaStart(opts);
    var token = speechToken;
    activeElement = opts.el || (els[0] || null);
    activeElements = els;
    markSpeaking(activeElements, true);
    for (var i = 0; i < spoken.length && token === speechToken; i++) {
      var piece = spoken[i];
      if (!piece || !canSpeak(piece, opts)) continue;
      var ok = await startUtterance(piece, opts);
      if (!ok) {
        // An empty / non-Japanese fragment must never stop valid runs.
        if (!piece.trim() || !canSpeak(piece, opts)) continue;
        break;
      }
    }
    if (token === speechToken) clearSpeaking();
  }

  var PURE_KANA_READING = /^[\u3041-\u3096\u30A1-\u30FC・\s]+$/;
  var SENTENCE_PUNCT = /[。！？!?、]/;

  // Standalone kanji words are ambiguous to OpenJTalk (会う → あう, 家 →
  // いえ / うち / け). Trust the dictionary reading only for short,
  // punctuation-free tokens: long sentences still need their real context.
  function usableReading(text, opts) {
    var reading = opts && opts.reading != null ? String(opts.reading).trim() : '';
    if (!reading || !PURE_KANA_READING.test(reading)) return '';
    var token = String(text || '').trim();
    if (token.length > 8 || SENTENCE_PUNCT.test(token)) return '';
    return reading.replace(/[\s・]+/g, '');
  }

  function speakOptions(opts, reading) {
    var out = opts;
    if ((reading && !opts.isKana) || (!reading && opts.reading)) {
      out = {};
      Object.keys(opts).forEach(function (key) { out[key] = opts[key]; });
      if (reading) {
        // Mark the exact kana reading so the native engine uses its kana
        // query instead of running G2P over the original kanji token.
        out.reading = reading;
        out.isKana = true;
      } else {
        // An unusable reading must not make unrelated text look speakable.
        out.reading = '';
      }
    }
    return out;
  }

  function speak(text, opts) {
    opts = opts || {};
    var reading = usableReading(text, opts);
    var value = reading || text;
    var speechOpts = speakOptions(opts, reading);
    var runs;
    if (opts.isJa || opts.isKana || reading) {
      runs = [value];
    } else {
      runs = extractJapaneseRuns(value, speechOpts);
      if (!runs.length && canSpeak(value, speechOpts)) runs = [value];
    }
    return speakQueue(runs, speechOpts);
  }

  function speakJapaneseIn(text, opts) { return speakQueue(extractJapaneseRuns(text, opts), opts); }

  var SPEAKER_SVG_INNER =
    '<path class="spk-body" d="M54,1h4v3h-4zM51,4h7v3h-7zM48,7h10v3h-10zM45,10h13v3h-13zM42,13h16v3h-16zM41,16h17v1h-17zM38,17h20v3h-20zM35,20h23v3h-23zM32,23h26v3h-26zM29,26h29v3h-29zM26,29h32v3h-32zM25,32h33v1h-33zM0,33h58v44h-58zM25,77h33v1h-33zM26,78h32v3h-32zM29,81h29v3h-29zM32,84h26v3h-26zM35,87h23v3h-23zM38,90h20v3h-20zM41,93h17v1h-17zM42,94h16v3h-16zM45,97h13v3h-13zM48,100h10v3h-10zM51,103h7v3h-7zM54,106h4v3h-4z"/>' +
    '<path class="spk-w spk-w1" d="M64,26h3v3h-3zM67,29h3v10h-3zM70,39h3v26h-3zM67,65h3v9h-3zM64,74h3v3h-3z"/>' +
    '<path class="spk-w spk-w2" d="M81,20h3v3h-3zM84,23h3v13h-3zM87,36h3v29h-3zM84,65h3v12h-3zM81,77h3v4h-3z"/>' +
    '<path class="spk-w spk-w3" d="M96,10h4v3h-4zM100,13h3v10h-3zM103,23h3v10h-3zM106,33h3v32h-3zM103,65h3v9h-3zM100,74h3v10h-3zM96,84h4v3h-4z"/>' +
    '<path class="spk-w spk-w4" d="M112,7h3v3h-3zM115,10h4v6h-4zM116,16h3v1h-3zM119,17h3v6h-3zM122,23h3v13h-3zM125,36h3v25h-3zM122,61h3v13h-3zM119,74h3v7h-3zM115,81h4v6h-4zM112,87h3v3h-3z"/>';

  function speakerIcon(extraClass) {
    var cls = 'px-spk' + (extraClass ? ' ' + extraClass : '');
    return '<svg class="' + cls + '" viewBox="0 0 128 110" aria-hidden="true" focusable="false" shape-rendering="crispEdges">' +
      SPEAKER_SVG_INNER + '</svg>';
  }

  function speechButton(cls, label, text, opts) {
    opts = opts || {};
    var actionName = opts.mixed ? 'speakJaIn' : 'speak';
    if (opts.mixed ? !extractJapaneseRuns(text).length : !canSpeak(opts.reading || text, opts)) return '';
    return '<button type="button" class="' + cls + '" data-act="' + actionName + '" data-text="' +
      esc(text) + '"' + (opts.isJa ? ' data-ja="1"' : '') + (opts.isKana ? ' data-kana="1"' : '') +
      (opts.reading ? ' data-reading="' + esc(opts.reading) + '"' : '') +
      ' aria-label="' + esc(label) + '">' + speakerIcon() + (opts.showLabel ? ' ' + esc(label) : '') + '</button>';
  }

  function haptic(ms) {
    if (bridge && bridge.vibrate) { try { bridge.vibrate(ms || 12); } catch (e) {} }
  }

  // Forward JS runtime errors into Android AppLogger when running in native shell
  var jsErrors = [];
  function recordJsError(msg) {
    var line = new Date().toISOString().slice(11, 23) + ' [JS] ' + String(msg || '');
    jsErrors.push(line);
    if (jsErrors.length > 40) jsErrors.shift();
    if (bridge && bridge.logEvent) {
      try { bridge.logEvent('JS', String(msg || '')); } catch (e) {}
    }
  }
  global.addEventListener('error', function (ev) {
    recordJsError((ev.message || 'error') + ' @' + (ev.filename || '') + ':' + (ev.lineno || 0));
  });
  global.addEventListener('unhandledrejection', function (ev) {
    var r = ev && ev.reason;
    recordJsError('unhandledrejection: ' + (r && r.stack ? r.stack : String(r)));
  });

  // ---------- router + spatial directional transitions ("从哪来回哪去") ----------
  var routes = {};
  var current = { name: '/home', params: {} };
  var prevRouteName = null;
  var navOrigin = null; // 'drawer' | 'back' | null
  var navStack = [];
  var internalNav = false;

  function pushNavPath(path) {
    if (!navStack.length) { navStack.push(path); return; }
    if (navStack[navStack.length - 1] !== path) {
      navStack.push(path);
      if (navStack.length > 40) navStack.shift();
    }
  }
  function setReturn() { /* superseded by unified navStack */ }
  function getReturn(routePattern, fallback) {
    return prevPath() || fallback || '/home';
  }
  function prevPath() {
    return navStack.length > 1 ? navStack[navStack.length - 2] : null;
  }
  function canBack() {
    return navStack.length > 1;
  }
  function routeLabelForPath(path) {
    if (!path) return '';
    var hit = matchRoute(path);
    if (!hit) return '';
    return CRUMB_MAP[hit.name] || '';
  }
  function prevLabel(fallbackLabel) {
    var p = prevPath();
    return routeLabelForPath(p) || fallbackLabel || '上一页';
  }
  function back(fallback) {
    var target;
    if (navStack.length > 1) {
      navStack.pop();
      target = navStack[navStack.length - 1];
    } else {
      target = fallback || '/home';
      navStack = [target];
    }
    navOrigin = 'back';
    internalNav = true;
    var base = location.href.split('#')[0];
    if (('#' + target) === location.hash) {
      render();
    } else {
      location.replace(base + '#' + target);
    }
  }
  function goBackTo(routePattern, fallback) {
    back(fallback);
  }

  var ROUTE_DEPTH = {
    '/home': 0,
    '/daily': 1, '/learn': 1, '/learn/words': 1, '/kanji': 1, '/learn/lessons': 1,
    '/review': 1, '/practice': 1, '/lab': 1, '/me': 1, '/guides': 1, '/settings': 1,
    '/lesson/:id': 2, '/me/wrong': 2, '/me/history': 2, '/me/words': 2, '/about': 2,
    '/quiz': 3, '/result': 3, '/flash': 3, '/write': 3
  };
  var LEARN_TABS = { '/learn': 0, '/learn/words': 1, '/learn/lessons': 2 };

  function pickTransition(fromName, toName) {
    if (!fromName || fromName === toName) return '';
    if (navOrigin === 'drawer') return 'anim-from-drawer';
    if (navOrigin === 'back') return 'anim-back';
    if (LEARN_TABS[fromName] != null && LEARN_TABS[toName] != null) {
      return LEARN_TABS[toName] > LEARN_TABS[fromName] ? 'anim-forward' : 'anim-back';
    }
    var d1 = ROUTE_DEPTH[fromName] != null ? ROUTE_DEPTH[fromName] : 1;
    var d2 = ROUTE_DEPTH[toName] != null ? ROUTE_DEPTH[toName] : 1;
    if (d2 > d1) return 'anim-forward';
    if (d2 < d1) return 'anim-back';
    return 'anim-fade';
  }

  var animClearTimer = null;
  function animateView(view, cls) {
    if (animClearTimer) { clearTimeout(animClearTimer); animClearTimer = null; }
    view.classList.remove('anim-forward', 'anim-back', 'anim-from-drawer', 'anim-fade');
    if (!cls) return;
    void view.offsetWidth;
    view.classList.add(cls);
    animClearTimer = setTimeout(function () {
      view.classList.remove('anim-forward', 'anim-back', 'anim-from-drawer', 'anim-fade');
      animClearTimer = null;
    }, 280);
  }

  function parsePath() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) h = '/home';
    return h;
  }

  function matchRoute(path) {
    var segs = path.split('/').filter(Boolean);
    var names = Object.keys(routes);
    for (var i = 0; i < names.length; i++) {
      var pat = names[i].split('/').filter(Boolean);
      if (pat.length !== segs.length) continue;
      var params = {}, ok = true;
      for (var j = 0; j < pat.length; j++) {
        if (pat[j].charAt(0) === ':') params[pat[j].slice(1)] = decodeURIComponent(segs[j]);
        else if (pat[j] !== segs[j]) { ok = false; break; }
      }
      if (ok) return { name: names[i], params: params };
    }
    return null;
  }

  function route(name, fn) { routes[name] = fn; }

  function go(path, replace) {
    if (!path) return;
    if (path.charAt(0) !== '/') path = '/' + path;
    var curPath = parsePath();
    if (!navStack.length) navStack.push(curPath);
    if (replace === 'reset') {
      navStack = [path];
    } else if (replace) {
      navStack[navStack.length - 1] = path;
    } else {
      pushNavPath(path);
    }
    internalNav = true;
    if (('#' + path) === location.hash) {
      render();
    } else if (replace) {
      var base = location.href.split('#')[0];
      location.replace(base + '#' + path);
    } else {
      location.hash = path;
    }
  }

  function render() {
    stopSpeak();
    var path = parsePath();
    if (!internalNav) {
      if (!navStack.length) {
        navStack.push(path);
      } else if (navStack.length >= 2 && navStack[navStack.length - 2] === path) {
        navStack.pop();
        navOrigin = 'back';
      } else {
        pushNavPath(path);
      }
    }
    internalNav = false;
    var hit = matchRoute(path);
    if (!hit) { hit = { name: '/home', params: {} }; }
    document.body.setAttribute('data-route', hit.name);
    var animCls = pickTransition(prevRouteName, hit.name);
    navOrigin = null;
    prevRouteName = hit.name;
    current = hit;
    var view = $('#view');
    if (!view) return;
    var out;
    try {
      out = routes[hit.name](hit.params);
    } catch (err) {
      view.innerHTML = '<div class="pad"><div class="card error">页面出错了：' + esc(err.message) + '</div></div>';
      if (global.console) console.error(err);
      return;
    }
    var res = typeof out === 'string' ? { html: out } : (out || { html: '' });
    view.innerHTML = res.html || '';
    animateView(view, animCls);
    document.body.classList.toggle('immersive', !!res.immersive);
    document.body.classList.toggle('writing', !!res.writing);
    var scroll = $('#view');
    if (scroll) scroll.scrollTop = 0;
    if (res.after) { try { res.after(); } catch (e) { console.error(e); } }
    if (global.YQ_SCREENS && global.YQ_SCREENS.bindInputs) {
      try { global.YQ_SCREENS.bindInputs(); } catch (e2) { console.error(e2); }
    }
    updateChrome();
    applyTheme();
    window.scrollTo(0, 0);
    if (!res.immersive && global.YQ_GUIDE && global.YQ_GUIDE.maybeAutoShow) {
      global.YQ_GUIDE.maybeAutoShow(hit.name);
    }
  }

  // ---------- taps ----------
  var actions = {};
  function action(name, fn) { actions[name] = fn; }

  var playElement = function (node) {
    var text = node.getAttribute('data-text');
    if (text == null) text = node.textContent || '';
    var reading = node.getAttribute('data-reading') || '';
    speak(text, {
      el: node,
      user: true,
      isJa: node.hasAttribute('data-ja'),
      isKana: node.hasAttribute('data-kana'),
      reading: reading
    });
  };
  action('speak', playElement);
  action('speakSeg', playElement);
  action('speakQuote', function (el) {
    var text = el.getAttribute('data-text') || '';
    var parts = text.split('／').map(function (part) { return part.trim(); }).filter(Boolean);
    speakQueue(parts, { el: el, user: true, isJa: true });
  });
  action('speakJaIn', function (el) {
    speakJapaneseIn(el.getAttribute('data-text') || '', { el: el, user: true });
  });
  action('setTheme', function (el) { setTheme(el.getAttribute('data-v')); });
  action('setFontSize', function (el) { setFontSize(el.getAttribute('data-v')); });
  action('cycleFontSize', cycleFontSize);
  action('toggleThemeQuick', toggleDarkQuick);

  document.addEventListener('keydown', function (event) {
    if ((event.key === 'Enter' || event.key === ' ') && event.target && event.target.matches && event.target.matches('[role="button"][data-act]')) {
      event.preventDefault();
      event.target.click();
    }
  });

  document.addEventListener('click', function (e) {
    var node = e.target;
    while (node && node !== document.body) {
      if (node.getAttribute && node.getAttribute('data-act')) break;
      node = node.parentNode;
    }
    if (!node || node === document.body) return;
    var act = node.getAttribute('data-act');
    if (!actions[act]) return;
    if (node.getAttribute('data-stop') !== null) e.preventDefault();
    try { actions[act](node, e); } catch (err) { console.error(err); }
  }, false);

  // ---------- stats helpers ----------
  function recordStudy(n, correct) {
    var key = todayKey();
    var days = state.stats.days;
    days[key] = (days[key] || 0) + (n || 1);
    state.stats.answered = (state.stats.answered || 0) + (n || 0);
    state.stats.correct = (state.stats.correct || 0) + (correct || 0);
    if (state.stats.last !== key) {
      state.stats.streak = (state.stats.last === yesterdayKey()) ? (state.stats.streak || 0) + 1 : 1;
      state.stats.last = key;
    }
    save();
  }

  function todayCount() { return state.stats.days[todayKey()] || 0; }

  function streak() { return state.stats.streak || 0; }

  function wrongCount() { return state.wrong.length; }

  // ---------- Top Bar & Tactical Left Sidebar Drawer (1st / 2nd / 3rd level IA) ----------
  var drawerOpen = false;

  var CRUMB_MAP = {
    '/home':          '今日',
    '/daily':         '每日学习',
    '/learn':         '五十音',
    '/learn/words':   '词库',
    '/kanji':         '汉字',
    '/learn/kanji':   '汉字',
    '/learn/lessons': '系统课',
    '/lesson/:id':    '课程详情',
    '/review':        '遗忘复习',
    '/practice':      '语法刷题',
    '/me/wrong':      '错题本',
    '/me/history':    '练习记录',
    '/me/words':      '单词本',
    '/lab':           '自写朗读',
    '/me':            '我的',
    '/guides':        '功能引导',
    '/settings':      '设置',
    '/about':         '关于',
    '/quiz':          '练习',
    '/result':        '测验结果',
    '/flash':         '单词闪卡',
    '/write':         '手写练习'
  };

  function isRouteMatch(target, curName) {
    if (target === curName) return true;
    if (target === '/learn/lessons' && curName === '/lesson/:id') return true;
    if (target === '/settings' && curName === '/about') return true;
    if (target === '/me' && (curName === '/me/history' || curName === '/me/words')) return true;
    return false;
  }

  function renderDrawer() {
    var box = $('#drawer');
    if (!box) return;
    var cur = current.name || '/home';
    var due = 0;
    if (global.YQ_SRS && typeof global.YQ_SRS.getSummary === 'function') {
      try { due = global.YQ_SRS.getSummary().dueCount || 0; } catch (e) {}
    }
    var wrong = state.wrong ? state.wrong.length : 0;

    var YQ = global.YQ || {};
    var st = (YQ.Progress && YQ.Progress.getCurrentStage) ? YQ.Progress.getCurrentStage() : { stage: 'S0', label: 'S0 零基础', isZeroBase: true };
    if (!st || typeof st !== 'object') st = { stage: 'S0', label: 'S0 零基础', isZeroBase: true };
    var stage = st.stage || 'S0';
    var stageLabel = st.label || (stage === 'S0' ? 'S0 零基础' : stage);
    var isZero = stage === 'S0';
    var isN = /^N[1-5]$/.test(stage);

    var inheritedKanji = 0;
    try {
      if (YQ.Progress && typeof YQ.Progress.getInheritedKanji === 'function') {
        var inherited = YQ.Progress.getInheritedKanji();
        if (typeof inherited === 'number') inheritedKanji = inherited;
        else if (inherited && typeof inherited.length === 'number') inheritedKanji = inherited.length;
      }
    } catch (e) { inheritedKanji = 0; }

    var dots = '<span class="hg-dot-matrix" aria-hidden="true">' +
      '<span></span><span></span><span></span>' +
      '<span></span><span></span><span></span>' +
      '<span></span><span></span><span></span>' +
    '</span>';

    function itemHtml(code, label, to, opts) {
      opts = opts || {};
      var cls = 'dr-item' + (opts.on ? ' on' : '') + (opts.cls ? ' ' + opts.cls : '');
      var right = '';
      if (opts.badge != null && opts.badge !== '') {
        right += '<em class="dr-badge' + (opts.badgeOn ? ' on' : '') + '">' + esc(opts.badge) + '</em>';
      }
      if (opts.tag) right += '<em class="dr-tag dr-meta">' + esc(opts.tag) + '</em>';
      return '<button type="button" class="' + cls + '" data-act="drawerGo" data-to="' + esc(to) + '">' +
        (code ? '<span class="dr-code">' + esc(code) + '</span>' : '') +
        '<span class="dr-label">' + esc(label) + '</span>' +
        right +
      '</button>';
    }

    // 1. Primary: one clear daily main line, no duplicate 今日 / 每日学习 entries.
    var primary =
      '<div class="dr-group dr-primary">' +
        '<div class="dr-gtitle">主线</div>' +
        itemHtml('01', '今日主线', '/home', {
          on: cur === '/home' || cur === '/daily',
          badge: stage,
          cls: 'primary'
        }) +
        itemHtml('02', '遗忘巩固', '/review', {
          on: cur === '/review',
          badge: due > 0 ? due : '',
          badgeOn: true,
          cls: 'primary'
        }) +
      '</div>';

    // 2. Curriculum: strict Zero-Base -> Advanced order with stage-aware emphasis.
    var kanaCls = '';
    var kanaTag = '';
    if (isZero) {
      kanaCls = 'stage-focus';
      kanaTag = '当前主修';
    } else if (stage === 'N4' || stage === 'N3' || stage === 'N2' || stage === 'N1') {
      kanaCls = 'stage-dim';
      kanaTag = '基础';
    }

    var wordCls = '';
    var wordTag = '';
    if (isZero) {
      wordTag = '已学假名词';
    } else if (stage === 'N5' || stage === 'N4' || stage === 'N3') {
      wordCls = 'stage-focus';
      wordTag = '当前主修';
    }

    var kanjiCls = '';
    var kanjiTag = '';
    if (isZero) {
      kanjiCls = 'stage-dim';
      kanjiTag = 'N5解锁';
    } else {
      kanjiTag = inheritedKanji > 0 ? inheritedKanji : '2,383';
    }

    var grammarCls = '';
    var grammarTag = '';
    if (isZero) {
      grammarCls = 'stage-dim';
      grammarTag = 'N5解锁';
    } else if (isN) {
      grammarCls = 'stage-focus';
      grammarTag = 'N5–N1';
    }

    var curriculum =
      '<div class="dr-group dr-curriculum">' +
        '<div class="dr-gtitle">渐进学习</div>' +
        itemHtml('03', '五十音', '/learn', {
          on: cur === '/learn' || cur === '/learn/kana' || cur === '/kana-drill',
          cls: kanaCls,
          tag: kanaTag
        }) +
        itemHtml('04', '单词', '/learn/words', {
          on: cur === '/learn/words' || cur === '/word-drill',
          cls: wordCls,
          tag: wordTag
        }) +
        itemHtml('05', '系统课程', '/learn/lessons', {
          on: cur === '/learn/lessons' || cur === '/lesson' || cur === '/lesson/:id',
          tag: '30 课'
        }) +
        itemHtml('06', '汉字精修', '/kanji', {
          on: cur === '/kanji' || cur === '/learn/kanji',
          cls: kanjiCls,
          tag: kanjiTag
        }) +
        itemHtml('07', '语法刷题', '/practice', {
          on: cur === '/practice' || cur === '/quiz',
          cls: grammarCls,
          tag: grammarTag
        }) +
      '</div>';

    // 3. Secondary tools stay compact and secondary to the learning ladder.
    var tools =
      '<div class="dr-group dr-tools">' +
        '<div class="dr-gtitle">辅助工具</div>' +
        itemHtml('', '错题本', '/me/wrong', {
          on: cur === '/me/wrong',
          badge: wrong > 0 ? wrong : '',
          cls: 'secondary'
        }) +
        itemHtml('', '自写朗读', '/lab', {
          on: cur === '/lab',
          cls: 'secondary'
        }) +
        itemHtml('', '手写练习', '/write', {
          on: cur === '/write',
          cls: 'secondary'
        }) +
      '</div>';

    var foot = [
      { label: '我的', to: '/me' },
      { label: '引导', to: '/guides' },
      { label: '设置', to: '/settings' }
    ].map(function (f) {
      return '<button type="button" class="dr-foot-btn" data-act="drawerGo" data-to="' + esc(f.to) + '">' + esc(f.label) + '</button>';
    }).join('');

    // Utility controls live here instead of clogging the /home header.
    var quickTheme = isDark() ? '浅色' : '深色';
    var quickFz = fontSizeLabel();
    var quick =
      '<div class="dr-quick" aria-label="快捷设置" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:7px 14px 8px;background:var(--surface-soft);border-bottom:1px solid var(--line);">' +
        '<button type="button" class="dr-foot-btn dr-theme-quick" data-act="toggleThemeQuick" aria-label="切换到' + quickTheme + '">' + quickTheme + '</button>' +
        '<button type="button" class="dr-foot-btn dr-fz-quick" data-act="cycleFontSize" aria-label="切换字号，当前' + quickFz + '">字号·' + quickFz + '</button>' +
        '<button type="button" class="dr-foot-btn dr-guide-quick" data-act="drawerGuide" aria-label="打开本页引导">本页引导</button>' +
      '</div>';

    box.innerHTML =
      '<div class="dr-head">' +
        '<div class="dr-brand">' + dots + '<div class="dr-title">YAKIQUIZ</div></div>' +
        '<button type="button" class="dr-close" data-act="closeDrawer" aria-label="关闭菜单">✕</button>' +
      '</div>' +
      '<div class="dr-status dr-head-status">' +
        '<button type="button" class="dr-stage-pill" data-act="drawerStage" aria-label="切换学习起点">' + esc(stageLabel) + ' · 切换起点</button>' +
        '<span class="dr-head-stats">连续 ' + streak() + ' 天 · 今日 ' + todayCount() + ' 题</span>' +
      '</div>' +
      quick +
      '<div class="dr-scroll">' + primary + curriculum + tools + '</div>' +
      '<div class="dr-footer" aria-label="系统"><div class="dr-footer-grid">' + foot + '</div></div>';
  }

  function openDrawer() {
    renderDrawer();
    var mask = $('#drawer-mask');
    if (!mask) return;
    mask.classList.add('open');
    drawerOpen = true;
    mask.onclick = function (e) { if (e.target === mask) closeDrawer(); };
  }

  function closeDrawer() {
    var mask = $('#drawer-mask');
    if (mask) mask.classList.remove('open');
    drawerOpen = false;
  }

  function toggleDrawer() {
    if (drawerOpen) closeDrawer(); else openDrawer();
  }

  function updateChrome() {
    var cur = current.name || '/home';
    var bar = $('#topbar');
    if (bar) {
      var title = CRUMB_MAP[cur] || '今日';
      var guideRoute = cur === '/learn/kanji' ? '/kanji' : cur;
      var gid = (global.YQ_GUIDE && global.YQ_GUIDE.guideIdForRoute) ? global.YQ_GUIDE.guideIdForRoute(guideRoute) : null;
      var unseenGuide = !!(gid && global.YQ_GUIDE && global.YQ_GUIDE.hasUnseen && (function () {
        try { return global.YQ_GUIDE.hasUnseen(guideRoute); } catch (e) { return false; }
      })());
      var isHome = cur === '/home';
      // ≡ is the single menu entrance on every screen now that the bottom bar
      // carries only the four study tabs; deep sub-pages keep their own ← back
      // button inside the page. 大字 / 深浅色 moved into the ≡ quick bar (and
      // /settings), so the right side keeps at most one quiet page-guide entry.
      var guideBtn = gid
        ? '<div class="tb-right"><button type="button" class="tb-guide' + (unseenGuide ? ' unseen has-dot' : '') +
            '" data-act="openPageGuide" aria-label="打开本页引导" title="本页引导">' +
            (isHome ? '?' : '引导') +
          '</button></div>'
        : '';
      bar.innerHTML =
        '<button type="button" id="tb-menu" class="tb-menu" data-act="toggleDrawer" aria-label="菜单">' +
          '<span class="tb-burger" aria-hidden="true"><i></i><i></i><i></i></span>' +
        '</button>' +
        '<div class="tb-crumb"><b class="tb-c2">' + esc(title) + '</b></div>' +
        guideBtn;
    }
    var tnav = $('#thumb-nav');
    if (tnav) {
      var due = 0;
      try {
        if (global.YQ_SRS && typeof global.YQ_SRS.getSummary === 'function') {
          due = global.YQ_SRS.getSummary().dueCount || 0;
        }
      } catch (e) {}
      var questBadge = '';
      var questAllDone = false;
      try {
        if (global.YQ && global.YQ.Progress && typeof global.YQ.Progress.getStagePlan === 'function') {
          var pl = global.YQ.Progress.getStagePlan();
          if (pl && pl.totalSteps) questBadge = pl.doneSteps + '/' + pl.totalSteps;
          questAllDone = !!(pl && pl.totalSteps > 0 && pl.doneSteps >= pl.totalSteps);
        }
      } catch (e) {}
      var reviewBadge = due > 0 ? String(due) : '';
      tnav.innerHTML =
        '<button type="button" class="tn-btn' + (cur === '/home' || cur === '/daily' ? ' on' : '') + '" data-act="goto" data-to="/home">' +
          (questBadge ? '<i class="tn-badge' + (questAllDone ? ' done' : ' on') + '">' + esc(questBadge) + '</i>' : '') +
          '<span class="tn-code">01</span>' +
          '<b class="tn-label">今日</b>' +
        '</button>' +
        '<button type="button" class="tn-btn' + (cur === '/learn' || cur === '/learn/kana' ? ' on' : '') + '" data-act="goto" data-to="/learn">' +
          '<span class="tn-code">02</span>' +
          '<b class="tn-label">五十音</b>' +
        '</button>' +
        '<button type="button" class="tn-btn' + (cur === '/learn/words' ? ' on' : '') + '" data-act="goto" data-to="/learn/words">' +
          '<span class="tn-code">03</span>' +
          '<b class="tn-label">词库</b>' +
        '</button>' +
        '<button type="button" class="tn-btn' + (cur === '/review' ? ' on' : '') + '" data-act="goto" data-to="/review">' +
          (reviewBadge ? '<i class="tn-badge on">' + esc(reviewBadge) + '</i>' : '') +
          '<span class="tn-code">04</span>' +
          '<b class="tn-label">复习</b>' +
        '</button>';
      // Four study tabs only: the ≡ drawer at the top-left is the single menu
      // entrance now. Pin the grid to four equal columns in place so the tabs
      // always fill the bar, even if app.css still ships the legacy 5-column
      // template.
      tnav.style.gridTemplateColumns = 'repeat(4, minmax(0, 1fr))';
    }
    if (drawerOpen) renderDrawer();
  }

  action('toggleDrawer', toggleDrawer);
  action('closeDrawer', closeDrawer);
  action('drawerStage', function () { closeDrawer(); if (YQ.Progress && YQ.Progress.openStageModal) YQ.Progress.openStageModal(); });
  action('drawerGuide', function () {
    closeDrawer();
    if (actions.openPageGuide) actions.openPageGuide();
    else go('/guides');
  });
  action('goto', function (el) {
    var to = el.getAttribute('data-to');
    if (to) go(to);
  });
  action('back', function (el) {
    back(el.getAttribute('data-fallback') || '/home');
  });
  action('drawerGo', function (el) {
    var to = el.getAttribute('data-to');
    closeDrawer();
    if (to) {
      navOrigin = 'drawer';
      go(to);
    }
  });

  function iconSvg(name) {
    var paths = {
      home: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/>',
      book: '<path d="M5 4.5h9a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M17 7.5h2a1 1 0 0 1 1 1V20"/>',
      quiz: '<path d="M4 6h16v9H9l-4 4z"/><path d="M9 10h6"/>',
      user: '<circle cx="12" cy="8.5" r="3.2"/><path d="M5.5 20c.8-3.6 3.3-5.2 6.5-5.2s5.7 1.6 6.5 5.2"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || '') + '</svg>';
  }

  global.YQ = {
    state: state,
    DEFAULTS: DEFAULTS,
    save: save,
    reset: function () { reset(); },
    clone: clone,
    merge: merge,
    esc: esc,
    $: $,
    $$: $$,
    pad2: pad2,
    todayKey: todayKey,
    dateLabel: dateLabel,
    timeLabel: timeLabel,
    shuffle: shuffle,
    sample: sample,
    uniq: uniq,
    toast: toast,
    sheet: sheet,
    closeSheet: closeSheet,
    isSheetOpen: function () { return sheetOpen; },
    openDrawer: openDrawer,
    closeDrawer: closeDrawer,
    isDrawerOpen: function () { return drawerOpen; },
    updateChrome: updateChrome,
    confirm: confirmBox,
    speak: speak,
    lookupKanaAudio: lookupKanaAudio,
    karaokeHtml: karaokeHtml,
    onTtsTimings: onTtsTimings,
    canSpeak: canSpeak,
    speakQueue: speakQueue,
    speakJapaneseIn: speakJapaneseIn,
    stopSpeak: stopSpeak,
    onNativeTtsDone: onNativeTtsDone,
    extractJapaneseRuns: extractJapaneseRuns,
    hasJapanese: hasJapanese,
    formatInlineQuotes: formatInlineQuotes,
    formatStemSegments: formatStemSegments,
    speakerIcon: speakerIcon,
    speechButton: speechButton,
    applyTheme: applyTheme,
    setTheme: setTheme,
    applyFontSize: applyFontSize,
    setFontSize: setFontSize,
    cycleFontSize: cycleFontSize,
    toggleDarkQuick: toggleDarkQuick,
    isDark: isDark,
    themeColors: themeColors,
    onSystemThemeChanged: onSystemThemeChanged,
    haptic: haptic,
    bridge: bridge,
    route: route,
    go: go,
    back: back,
    canBack: canBack,
    prevPath: prevPath,
    prevLabel: prevLabel,
    navStack: function () { return navStack.slice(); },
    setReturn: setReturn,
    getReturn: getReturn,
    goBackTo: goBackTo,
    render: render,
    action: action,
    recordStudy: recordStudy,
    todayCount: todayCount,
    streak: streak,
    wrongCount: wrongCount,
    current: function () { return current; },
    icon: iconSvg
  };
})(window);
