/* =========================================================================
   MBTI Career Navigator — アプリ本体
   ハッシュルーティング / 診断 / スコアリング / 結果・詳細・一覧の描画 / 共有
   ========================================================================= */
(function () {
  "use strict";

  var app = document.getElementById("app");
  var state = { answers: {} }; // 診断の回答 index -> value(1..5)

  /* ---------- ユーティリティ ---------- */
  function el(html) { var d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstChild; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function groupOf(code) { return GROUPS[TYPES[code].group]; }
  function go(hash) { location.hash = hash; }
  function scrollTop() { window.scrollTo(0, 0); }

  /* 4文字コードと A/T を分解。例: "INTJ-A" -> {base:"INTJ", id:"A"} */
  function parseCode(raw) {
    raw = (raw || "").toUpperCase();
    var m = raw.match(/^([EI][NS][TF][JP])(?:-?([AT]))?$/);
    if (!m) return null;
    return { base: m[1], id: m[2] || null };
  }

  /* ---------- 共有 ---------- */
  function shareUrl(url, label) {
    url = url || location.href;
    if (navigator.share) {
      navigator.share({ title: "MBTI キャリア診断", text: "MBTI×キャリアの相性診断をやってみよう", url: url })
        .catch(function () {});
      return;
    }
    copyToClipboard(url);
  }
  function copyToClipboard(text) {
    text = text || location.href;
    var done = function () { toast("リンクをコピーしました"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text); done(); });
    } else { legacyCopy(text); done(); }
  }
  function legacyCopy(text) {
    var t = document.createElement("textarea");
    t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(t);
  }
  var toastTimer = null;
  function toast(msg) {
    var t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 1800);
  }

  /* ---------- スコアリング ---------- */
  function computeResult(answers) {
    var axisNess = { EI: 0, SN: 0, TF: 0, JP: 0, AT: 0 };
    QUESTIONS.forEach(function (q, i) {
      var v = answers[i];
      if (v == null) v = 3;
      var contrib = v - 3; // -2..+2、その質問の pole 方向
      var poles = AXES[q.axis];
      // poles[0] 方向への寄与に正規化
      axisNess[q.axis] += (q.pole === poles[0]) ? contrib : -contrib;
    });
    var spectrum = {};
    ["EI", "SN", "TF", "JP"].forEach(function (ax) {
      var poles = AXES[ax];
      var ness = axisNess[ax];
      var max = 4 * 2; // 1軸4問 × 最大2
      var pct0 = Math.round(((ness + max) / (2 * max)) * 100); // poles[0] 側の強さ 0..100
      var winner = pct0 >= 50 ? poles[0] : poles[1];
      spectrum[ax] = { pct0: pct0, winner: winner, strength: pct0 >= 50 ? pct0 : 100 - pct0 };
    });
    // 4文字コードを E/I, S/N, T/F, J/P の順で組み立て
    var code = spectrum.EI.winner + spectrum.SN.winner + spectrum.TF.winner + spectrum.JP.winner;

    // A/T
    var atPoles = AXES.AT;
    var atNess = axisNess.AT;
    var atMax = 4 * 2;
    var atPct0 = Math.round(((atNess + atMax) / (2 * atMax)) * 100);
    var idWinner = atPct0 >= 50 ? atPoles[0] : atPoles[1]; // A or T
    spectrum.AT = { pct0: atPct0, winner: idWinner, strength: atPct0 >= 50 ? atPct0 : 100 - atPct0 };

    return { code: code, id: idWinner, spectrum: spectrum };
  }

  /* ---------- 部品 ---------- */
  function badge(code) {
    var g = groupOf(code);
    return '<span class="badge" style="--accent:' + g.accent + '">' + esc(g.name) + '</span>';
  }
  function typeChip(code, sub) {
    var t = TYPES[code]; var g = groupOf(code);
    return '<a class="chip" href="#/type/' + code + '" style="--accent:' + g.accent + '">' +
      '<span class="chip-code">' + esc(code) + '</span>' +
      '<span class="chip-name">' + esc(t.name) + (sub ? '・' + esc(sub) : '') + '</span></a>';
  }
  function list(items) { return '<ul class="bullets">' + items.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join("") + '</ul>'; }

  function spectrumRow(ax, sp) {
    var lab = AXIS_LABELS[ax];
    var dotPos = 100 - sp.pct0; // 0=左, 100=右
    var leftActive = sp.pct0 >= 50;
    return '' +
      '<div class="spec">' +
        '<div class="spec-labels">' +
          '<span class="' + (leftActive ? "on" : "") + '">' + esc(lab.left) + '</span>' +
          '<span class="' + (!leftActive ? "on" : "") + '">' + esc(lab.right) + '</span>' +
        '</div>' +
        '<div class="spec-track"><div class="spec-dot" style="left:' + dotPos + '%"></div></div>' +
        '<div class="spec-pct">' + sp.strength + '%</div>' +
      '</div>';
  }

  /* タイプ詳細の本体（結果・カタログ共通）。result があればスペクトル表示 */
  function typeDetailBody(code, id, result) {
    var t = TYPES[code]; var g = groupOf(code);
    var idInfo = IDENTITY[id] || null;
    var fullCode = id ? code + "-" + id : code;

    var spectrumHtml = "";
    if (result) {
      spectrumHtml =
        '<section class="card"><h2>あなたの傾向</h2>' +
        spectrumRow("EI", result.spectrum.EI) +
        spectrumRow("SN", result.spectrum.SN) +
        spectrumRow("TF", result.spectrum.TF) +
        spectrumRow("JP", result.spectrum.JP) +
        spectrumRow("AT", result.spectrum.AT) +
        '</section>';
    }

    var idHtml = "";
    if (idInfo) {
      var atNote = t.atNote ? t.atNote[id] : "";
      idHtml =
        '<section class="card id-card"><h2>' + esc(idInfo.name) + '（-' + id + ' / ' + esc(idInfo.nameEn) + '）</h2>' +
        '<p>' + esc(idInfo.summary) + '</p>' +
        (atNote ? '<p class="id-note"><strong>' + esc(code) + '-' + id + 'の傾向：</strong>' + esc(atNote) + '</p>' : '') +
        '<div class="two-col">' +
          '<div><h3>仕事での強み</h3>' + list(idInfo.careerStrengths) + '</div>' +
          '<div><h3>注意したい点</h3>' + list(idInfo.careerWatch) + '</div>' +
        '</div>' +
        '<p class="tip"><strong>活かし方：</strong>' + esc(idInfo.tip) + '</p>' +
        '</section>';
    }

    var goodHtml = t.goodMatches.map(function (m) {
      return '<div class="match"><div class="match-head">' + typeChip(m.code) + '</div>' +
        '<p>' + esc(m.reason) + '</p></div>';
    }).join("");
    var cautionHtml = t.workCautions.map(function (m) {
      return '<div class="match"><div class="match-head">' + typeChip(m.code) + '</div>' +
        '<p>' + esc(m.reason) + '</p></div>';
    }).join("");

    return '' +
      '<header class="type-hero" style="--accent:' + g.accent + '">' +
        '<div class="type-hero-top">' + badge(code) +
          '<button class="ghost-btn" data-share="' + esc("#/" + (result ? "result" : "type") + "/" + fullCode) + '">共有</button>' +
        '</div>' +
        '<div class="type-code">' + esc(fullCode) + '</div>' +
        '<div class="type-name">' + esc(t.name) + ' <span class="type-name-en">' + esc(t.nameEn) + '</span></div>' +
        '<p class="type-catch">' + esc(t.catch) + '</p>' +
      '</header>' +

      spectrumHtml +

      '<section class="card"><h2>このタイプの特徴</h2><p>' + esc(t.overview) + '</p>' +
        '<div class="traits">' + t.traits.map(function (x) { return '<span class="trait">' + esc(x) + '</span>'; }).join("") + '</div>' +
      '</section>' +

      '<section class="card"><h2>仕事での強み</h2>' + list(t.strengths) + '</section>' +
      '<section class="card"><h2>つまずきやすい点</h2>' + list(t.weaknesses) + '</section>' +

      '<section class="card highlight"><h2>キャリアアップ戦略</h2>' + list(t.careerStrategy) + '</section>' +

      '<section class="card"><h2>活躍しやすい職種・役割</h2>' +
        '<div class="roles">' + t.roles.map(function (r) { return '<span class="role">' + esc(r) + '</span>'; }).join("") + '</div>' +
      '</section>' +

      idHtml +

      '<section class="card"><h2>相性の良いタイプ</h2><p class="sub">協働すると強みが噛み合い、成果につながりやすい組み合わせです。</p>' +
        '<div class="matches">' + goodHtml + '</div></section>' +

      '<section class="card"><h2>連携に工夫が必要なタイプ</h2><p class="sub">価値観やテンポが異なるぶん、意図のすり合わせ次第で良い補完関係になります。</p>' +
        '<div class="matches">' + cautionHtml + '</div></section>';
  }

  /* ---------- ページ ---------- */
  function viewHome() {
    var groupsHtml = Object.keys(GROUPS).map(function (k) {
      var g = GROUPS[k];
      var members = TYPE_ORDER.filter(function (c) { return TYPES[c].group === k; });
      return '<div class="group-card" style="--accent:' + g.accent + '">' +
        '<div class="group-card-head"><span class="group-dot"></span><strong>' + esc(g.name) + '</strong>' +
        '<span class="group-en">' + esc(g.nameEn) + ' · ' + esc(g.letters) + '</span></div>' +
        '<p>' + esc(g.desc) + '</p>' +
        '<div class="group-codes">' + members.map(function (c) {
          return '<a href="#/type/' + c + '">' + c + '</a>'; }).join("") + '</div>' +
      '</div>';
    }).join("");

    return el('<div class="page">' +
      '<section class="hero">' +
        '<div class="hero-tag">MBTI × キャリア</div>' +
        '<h1>あなたの強みを、<br>キャリアの武器に。</h1>' +
        '<p class="hero-lead">16タイプ × 自己主張型(A)/慎重型(T) の計32タイプを、ビジネスパーソンのキャリアアップ視点で診断。強み・弱み・相性、そして次の一歩がわかります。</p>' +
        '<div class="hero-actions">' +
          '<button class="primary-btn" data-go="#/test">無料で診断をはじめる</button>' +
          '<button class="line-btn" data-go="#/types">32タイプ一覧を見る</button>' +
        '</div>' +
        '<div class="hero-meta">所要時間 約3分 · 全20問 · 登録不要</div>' +
      '</section>' +

      '<section class="features">' +
        '<div class="feature"><div class="feature-ic">◆</div><div><strong>キャリア視点の診断</strong><p>性格だけでなく、仕事の強み・つまずき・伸ばし方まで具体的に。</p></div></div>' +
        '<div class="feature"><div class="feature-ic">◆</div><div><strong>相性で見るチーム連携</strong><p>協働しやすいタイプ／工夫が要るタイプを理由つきで提案。</p></div></div>' +
        '<div class="feature"><div class="feature-ic">◆</div><div><strong>A/T で深掘り</strong><p>同じタイプでもストレス耐性で変わる働き方の傾向まで。</p></div></div>' +
      '</section>' +

      '<section class="groups"><h2 class="section-title">4つのグループ</h2>' + groupsHtml + '</section>' +

      '<section class="cta-band">' +
        '<p>同僚やチームにも共有して、お互いの強みを知ろう。</p>' +
        '<button class="line-btn" data-share="#/">このサイトを共有する</button>' +
      '</section>' +
    '</div>');
  }

  function viewTypes() {
    var groupsHtml = Object.keys(GROUPS).map(function (k) {
      var g = GROUPS[k];
      var members = TYPE_ORDER.filter(function (c) { return TYPES[c].group === k; });
      var cards = members.map(function (c) {
        var t = TYPES[c];
        return '<a class="type-card" href="#/type/' + c + '" style="--accent:' + g.accent + '">' +
          '<div class="type-card-code">' + c + '</div>' +
          '<div class="type-card-name">' + esc(t.name) + '</div>' +
          '<div class="type-card-catch">' + esc(t.catch) + '</div>' +
        '</a>';
      }).join("");
      return '<div class="type-group"><div class="type-group-head" style="--accent:' + g.accent + '">' +
        '<span class="group-dot"></span><strong>' + esc(g.name) + '</strong>' +
        '<span class="group-en">' + esc(g.letters) + '</span></div>' +
        '<div class="type-grid">' + cards + '</div></div>';
    }).join("");

    return el('<div class="page">' +
      '<div class="back-row"><button class="back-btn" data-go="#/">‹ ホーム</button></div>' +
      '<h1 class="page-title">32タイプ一覧</h1>' +
      '<p class="page-lead">タイプを選ぶと、キャリア視点の詳細と A/T 別の傾向を確認できます。</p>' +
      groupsHtml +
    '</div>');
  }

  function viewTest() {
    var page = el('<div class="page test-page">' +
      '<div class="back-row"><button class="back-btn" data-go="#/">‹ やめる</button></div>' +
      '<div class="progress"><div class="progress-bar"><div class="progress-fill" id="pfill"></div></div>' +
        '<div class="progress-text" id="ptext"></div></div>' +
      '<div id="q-area"></div>' +
    '</div>');

    var idx = 0;
    var answers = {};
    var scale = [
      { v: 5, label: "とても\nそう思う" },
      { v: 4, label: "そう思う" },
      { v: 3, label: "どちらとも\nいえない" },
      { v: 2, label: "あまり\n思わない" },
      { v: 1, label: "まったく\n思わない" }
    ];

    function renderQ() {
      var q = QUESTIONS[idx];
      var fill = page.querySelector("#pfill");
      var ptext = page.querySelector("#ptext");
      fill.style.width = (idx / QUESTIONS.length * 100) + "%";
      ptext.textContent = "質問 " + (idx + 1) + " / " + QUESTIONS.length;

      var area = page.querySelector("#q-area");
      var opts = scale.map(function (s) {
        var on = answers[idx] === s.v ? " on" : "";
        return '<button class="scale-btn lv' + s.v + on + '" data-v="' + s.v + '">' +
          '<span class="scale-dot"></span><span class="scale-label">' + esc(s.label).replace(/\n/g, "<br>") + '</span></button>';
      }).join("");
      area.innerHTML =
        '<div class="q-card">' +
          '<div class="q-num">Q' + (idx + 1) + '</div>' +
          '<div class="q-text">' + esc(q.text) + '</div>' +
          '<div class="scale">' + opts + '</div>' +
        '</div>' +
        '<div class="q-nav">' +
          '<button class="line-btn small" id="prevBtn"' + (idx === 0 ? " disabled" : "") + '>‹ 前へ</button>' +
          '<span class="q-hint">直感で選んでください</span>' +
        '</div>';

      area.querySelectorAll(".scale-btn").forEach(function (b) {
        b.addEventListener("click", function () {
          answers[idx] = parseInt(b.getAttribute("data-v"), 10);
          if (idx < QUESTIONS.length - 1) { idx++; renderQ(); scrollToQ(); }
          else { finish(); }
        });
      });
      var prev = area.querySelector("#prevBtn");
      if (prev) prev.addEventListener("click", function () { if (idx > 0) { idx--; renderQ(); scrollToQ(); } });
    }

    function scrollToQ() { var a = page.querySelector(".q-card"); if (a) window.scrollTo(0, 0); }

    function finish() {
      var fill = page.querySelector("#pfill");
      fill.style.width = "100%";
      var res = computeResult(answers);
      go("#/result/" + res.code + "-" + res.id);
    }

    setTimeout(renderQ, 0);
    return page;
  }

  function viewResult(rawCode) {
    var parsed = parseCode(rawCode);
    if (!parsed || !TYPES[parsed.base]) return view404();
    var code = parsed.base;
    var id = parsed.id || "A";

    // 直近の診断スコアがあれば spectrum を表示
    var result = state.lastResult && state.lastResult.code === code && state.lastResult.id === id ? state.lastResult : null;

    var page = el('<div class="page result-page">' +
      '<div class="result-banner"><span>診断結果</span></div>' +
      '<div id="detail"></div>' +
      '<section class="result-actions">' +
        '<button class="primary-btn" data-share="#/result/' + code + '-' + id + '">結果を共有する</button>' +
        '<button class="line-btn" data-go="#/test">もう一度診断する</button>' +
        '<button class="line-btn" data-go="#/types">他のタイプを見る</button>' +
      '</section>' +
    '</div>');

    page.querySelector("#detail").innerHTML = typeDetailBody(code, id, result);
    return page;
  }

  function viewTypeDetail(rawCode) {
    var parsed = parseCode(rawCode);
    if (!parsed || !TYPES[parsed.base]) return view404();
    var code = parsed.base;
    var curId = parsed.id || "A";

    var page = el('<div class="page detail-page">' +
      '<div class="back-row"><button class="back-btn" data-go="#/types">‹ 一覧へ</button></div>' +
      '<div class="id-toggle">' +
        '<button class="id-tab' + (curId === "A" ? " on" : "") + '" data-id="A">A · 自己主張型</button>' +
        '<button class="id-tab' + (curId === "T" ? " on" : "") + '" data-id="T">T · 慎重型</button>' +
      '</div>' +
      '<div id="detail"></div>' +
    '</div>');

    page.querySelector("#detail").innerHTML = typeDetailBody(code, curId, null);
    page.querySelectorAll(".id-tab").forEach(function (b) {
      b.addEventListener("click", function () {
        var nid = b.getAttribute("data-id");
        go("#/type/" + code + "-" + nid);
      });
    });
    return page;
  }

  function view404() {
    return el('<div class="page"><div class="back-row"><button class="back-btn" data-go="#/">‹ ホーム</button></div>' +
      '<h1 class="page-title">ページが見つかりません</h1>' +
      '<p class="page-lead">URLをご確認ください。</p></div>');
  }

  /* ---------- ルーター ---------- */
  function render() {
    var hash = location.hash.replace(/^#/, "") || "/";
    var parts = hash.split("/").filter(Boolean); // ["result","INTJ-A"]
    var node;

    if (parts.length === 0) node = viewHome();
    else if (parts[0] === "test") node = viewTest();
    else if (parts[0] === "types") node = viewTypes();
    else if (parts[0] === "result") {
      // 診断完了直後はスコアを保持
      if (state.pendingResult) { state.lastResult = state.pendingResult; state.pendingResult = null; }
      node = viewResult(parts[1]);
    }
    else if (parts[0] === "type") node = viewTypeDetail(parts[1]);
    else node = view404();

    app.innerHTML = "";
    app.appendChild(node);
    bindActions(app);
    scrollTop();
  }

  function bindActions(root) {
    root.querySelectorAll("[data-go]").forEach(function (b) {
      b.addEventListener("click", function () { go(b.getAttribute("data-go")); });
    });
    root.querySelectorAll("[data-share]").forEach(function (b) {
      b.addEventListener("click", function () {
        var target = b.getAttribute("data-share");
        var url = location.href.split("#")[0] + (target === "#/" ? "" : target);
        shareUrl(url);
      });
    });
  }

  // computeResult の結果を result ルートへ渡すため、finish() で hash 遷移する前に保持
  var _compute = computeResult;
  computeResult = function (answers) {
    var r = _compute(answers);
    state.pendingResult = r;
    return r;
  };

  window.addEventListener("hashchange", render);
  window.addEventListener("DOMContentLoaded", render);
  if (document.readyState !== "loading") render();
})();
