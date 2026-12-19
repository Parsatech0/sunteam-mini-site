/* ==========================================================================
   SunTeam mini-site — Interactions
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  var faInt = new Intl.NumberFormat('fa-IR');
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduceMotion = !!(reduceMq && reduceMq.matches);
  if (reduceMq) {
    var onReduceChange = function (e) { reduceMotion = e.matches; };
    if (reduceMq.addEventListener) reduceMq.addEventListener('change', onReduceChange);
    else if (reduceMq.addListener) reduceMq.addListener(onReduceChange);
  }

  function faNum(n) { return faInt.format(n); }
  function faPercent(n) { return '٪' + faNum(n); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  /* ======================================================================
     THEME
     ====================================================================== */
  var themeToggle = $('#themeToggle');
  var themeMeta = $('#themeColorMeta');

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }
  function applyTheme(theme, persist) {
    if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    if (themeMeta) themeMeta.setAttribute('content', theme === 'dark' ? '#0B0C0F' : '#FFD400');
    if (themeToggle) {
      themeToggle.setAttribute('aria-label', theme === 'dark' ? 'تغییر به حالت روشن' : 'تغییر به حالت تیره');
      themeToggle.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      themeToggle.setAttribute('title', theme === 'dark' ? 'حالت روشن' : 'حالت تیره');
    }
    if (persist) {
      try { localStorage.setItem('sun-theme', theme); } catch (e) {}
    }
  }
  // Switch theme with a circular reveal (View Transitions) and a cross-fade fallback.
  function setTheme(theme, origin) {
    if (theme === currentTheme()) return;
    var root = document.documentElement;
    if (themeToggle) {
      themeToggle.classList.remove('is-switching');
      void themeToggle.offsetWidth;
      themeToggle.classList.add('is-switching');
      setTimeout(function () { themeToggle.classList.remove('is-switching'); }, 620);
    }
    if (origin && !reduceMotion && typeof document.startViewTransition === 'function') {
      try {
        var vt = document.startViewTransition(function () { applyTheme(theme, true); });
        vt.ready.then(function () {
          var w = window.innerWidth, h = window.innerHeight;
          var r = Math.hypot(Math.max(origin.x, w - origin.x), Math.max(origin.y, h - origin.y));
          root.animate(
            { clipPath: ['circle(0px at ' + origin.x + 'px ' + origin.y + 'px)', 'circle(' + r + 'px at ' + origin.x + 'px ' + origin.y + 'px)'] },
            { duration: 700, easing: 'cubic-bezier(.2, .8, .2, 1)', pseudoElement: '::view-transition-new(root)' }
          );
        }).catch(function () {});
        return;
      } catch (err) { /* fall back to cross-fade below */ }
    }
    root.classList.add('theme-anim');
    applyTheme(theme, true);
    setTimeout(function () { root.classList.remove('theme-anim'); }, 600);
  }
  applyTheme(currentTheme(), false);
  if (themeToggle) {
    themeToggle.addEventListener('click', function (e) {
      var r = themeToggle.getBoundingClientRect();
      var x = e.clientX, y = e.clientY;
      if (!x && !y) { x = r.left + r.width / 2; y = r.top + r.height / 2; }
      setTheme(currentTheme() === 'dark' ? 'light' : 'dark', { x: x, y: y });
    });
  }
  // Follow the OS colour scheme while the visitor has not picked a theme manually.
  if (window.matchMedia) {
    var schemeMq = window.matchMedia('(prefers-color-scheme: dark)');
    var onSchemeChange = function (ev) {
      var stored = null;
      try { stored = localStorage.getItem('sun-theme'); } catch (e) {}
      if (stored !== 'dark' && stored !== 'light') applyTheme(ev.matches ? 'dark' : 'light', false);
    };
    if (schemeMq.addEventListener) schemeMq.addEventListener('change', onSchemeChange);
    else if (schemeMq.addListener) schemeMq.addListener(onSchemeChange);
  }

  /* ======================================================================
     MOBILE MENU
     ====================================================================== */
  var menuBtn = $('#menuBtn');
  var menu = $('#mobileMenu');
  var menuScrim = $('#menuScrim');
  var menuClose = $('#menuClose');
  var menuOpen = false;
  var lastFocus = null;

  function setMenu(open) {
    if (!menu || !menuBtn || !menuScrim) return;
    menuOpen = open;
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? 'بستن منو' : 'باز کردن منو');
    menu.setAttribute('aria-hidden', open ? 'false' : 'true');
    document.body.classList.toggle('menu-open', open);
    if (open) {
      lastFocus = document.activeElement;
      menuScrim.hidden = false;
      requestAnimationFrame(function () {
        menuScrim.classList.add('is-open');
        menu.classList.add('is-open');
      });
      if (menuClose) setTimeout(function () { menuClose.focus(); }, 60);
    } else {
      menuScrim.classList.remove('is-open');
      menu.classList.remove('is-open');
      setTimeout(function () { if (!menuOpen) menuScrim.hidden = true; }, 380);
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    updateScrollUI();
  }

  if (menuBtn) menuBtn.addEventListener('click', function () { setMenu(!menuOpen); });
  if (menuClose) menuClose.addEventListener('click', function () { setMenu(false); });
  if (menuScrim) menuScrim.addEventListener('click', function () { setMenu(false); });
  if (menu) {
    $$('a', menu).forEach(function (a) {
      a.addEventListener('click', function () { setMenu(false); });
    });
    menu.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab' || !menuOpen) return;
      var f = $$('a[href], button:not([disabled])', menu);
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menuOpen) setMenu(false);
  });
  window.addEventListener('resize', function () {
    if (window.innerWidth > 980 && menuOpen) setMenu(false);
  });

  /* ======================================================================
     SCROLL UI: progress, header, to-top, mobile cta, scroll spy
     ====================================================================== */
  var header = $('#siteHeader');
  var progressBar = $('#scrollProgress');
  var toTop = $('#toTop');
  var mobileCta = $('#mobileCta');
  var footer = $('#footer');
  var spyLinks = $$('.nav-links a[data-spy]');
  var spySections = spyLinks.map(function (a) { return document.getElementById(a.getAttribute('data-spy')); }).filter(Boolean);
  var heroSection = $('#hero');
  var heroScrollEl = $('#heroInner');
  var ticking = false;

  function updateScrollUI() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var doc = document.documentElement;
    var max = Math.max(1, doc.scrollHeight - window.innerHeight);
    var ratio = clamp(y / max, 0, 1);

    if (progressBar) progressBar.style.width = (ratio * 100).toFixed(2) + '%';
    if (toTop) toTop.style.setProperty('--p', ratio.toFixed(3));
    if (header) header.classList.toggle('is-scrolled', y > 20);

    // Depth effect: hero content drifts and fades as the page scrolls away.
    if (heroSection && heroScrollEl) {
      var hH = heroSection.offsetHeight || 1;
      if (!reduceMotion && y < hH) {
        var hp = clamp(y / hH, 0, 1);
        heroScrollEl.style.transform = 'translate3d(0,' + (y * 0.14).toFixed(1) + 'px,0)';
        heroScrollEl.style.opacity = (1 - hp * 0.92).toFixed(3);
      } else if (heroScrollEl.style.transform || heroScrollEl.style.opacity) {
        heroScrollEl.style.transform = '';
        heroScrollEl.style.opacity = '';
      }
    }

    var nearFooter = false;
    if (footer) {
      var fTop = footer.getBoundingClientRect().top;
      nearFooter = fTop < window.innerHeight - 40;
    }
    if (toTop) toTop.classList.toggle('is-visible', y > 760 && !nearFooter);
    if (mobileCta) mobileCta.classList.toggle('is-visible', y > 480 && !nearFooter && !menuOpen);

    var probe = window.innerHeight * 0.42;
    var activeId = '';
    for (var i = 0; i < spySections.length; i++) {
      var r = spySections[i].getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) { activeId = spySections[i].id; break; }
    }
    spyLinks.forEach(function (a) {
      a.classList.toggle('is-active', a.getAttribute('data-spy') === activeId);
    });
  }
  function requestScrollUpdate() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; updateScrollUI(); });
  }
  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  window.addEventListener('resize', requestScrollUpdate);
  window.addEventListener('load', updateScrollUI);
  updateScrollUI();

  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ======================================================================
     REVEAL ON SCROLL
     ====================================================================== */
  var revealEls = $$('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          revealIO.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    revealEls.forEach(function (el) { revealIO.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('in-view'); });
  }

  /* ======================================================================
     COUNTERS
     ====================================================================== */
  var counters = $$('[data-count]');
  function runCounter(el) {
    var target = parseFloat(el.getAttribute('data-count')) || 0;
    var prefix = el.getAttribute('data-prefix') || '';
    var suffix = el.getAttribute('data-suffix') || '';
    if (reduceMotion) {
      el.textContent = prefix + faNum(target) + suffix;
      return;
    }
    var dur = 1700, start = null, finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      el.textContent = prefix + faNum(target) + suffix;
    }
    function step(ts) {
      if (finished) return;
      if (start === null) start = ts;
      var p = clamp((ts - start) / dur, 0, 1);
      var val = Math.round(target * easeOutCubic(p));
      el.textContent = prefix + faNum(val) + suffix;
      if (p < 1) requestAnimationFrame(step); else finish();
    }
    requestAnimationFrame(step);
    setTimeout(finish, dur + 150); // guarantee the final value even if rAF is throttled
  }
  if ('IntersectionObserver' in window) {
    var countIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          runCounter(entry.target);
          countIO.unobserve(entry.target);
        }
      });
    }, { threshold: 0.5 });
    counters.forEach(function (el) { countIO.observe(el); });
  } else {
    counters.forEach(runCounter);
  }

  /* ======================================================================
     GLOW CARD SPOTLIGHT
     ====================================================================== */
  $$('.glow-card').forEach(function (card) {
    card.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left).toFixed(1) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top).toFixed(1) + 'px');
    });
  });

  /* ======================================================================
     CLICK RIPPLE (buttons & primary pills)
     ====================================================================== */
  $$('.btn, .tb-link').forEach(function (btn) {
    btn.addEventListener('pointerdown', function (e) {
      if (reduceMotion) return;
      var r = btn.getBoundingClientRect();
      var size = Math.max(r.width, r.height) * 1.25;
      var sp = document.createElement('span');
      sp.className = 'ripple';
      sp.style.width = sp.style.height = size + 'px';
      sp.style.left = (e.clientX - r.left - size / 2) + 'px';
      sp.style.top = (e.clientY - r.top - size / 2) + 'px';
      btn.appendChild(sp);
      setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 700);
    });
  });

  /* ======================================================================
     HERO PARALLAX (pointer, fine devices only)
     ====================================================================== */
  var heroStage = $('#heroStage');
  var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (heroStage && canHover && !reduceMotion) {
    var layers = $$('[data-parallax]', heroStage).map(function (el) {
      el.style.transition = 'transform .25s ease-out';
      return { el: el, f: parseFloat(el.getAttribute('data-parallax')) || 1 };
    });
    var hero = $('#hero');
    var raf = null, tx = 0, ty = 0;
    function applyHero() {
      raf = null;
      layers.forEach(function (l) {
        l.el.style.transform = 'translate3d(' + (tx * 13 * l.f).toFixed(2) + 'px,' + (ty * 13 * l.f).toFixed(2) + 'px,0)';
      });
    }
    if (hero) {
      hero.addEventListener('pointermove', function (e) {
        var r = hero.getBoundingClientRect();
        tx = clamp((e.clientX - r.left) / r.width - 0.5, -0.5, 0.5) * -1;
        ty = clamp((e.clientY - r.top) / r.height - 0.5, -0.5, 0.5) * -1;
        if (!raf) raf = requestAnimationFrame(applyHero);
      });
      hero.addEventListener('pointerleave', function () {
        tx = 0; ty = 0;
        if (!raf) raf = requestAnimationFrame(applyHero);
      });
    }
  }

  /* ======================================================================
     PLAN TABS
     ====================================================================== */
  var planTabs = $$('.plan-tab');
  var planPanels = $$('.plan-panel');
  function activateTab(tab, focus) {
    var name = tab.getAttribute('data-tab');
    planTabs.forEach(function (t) {
      var on = t === tab;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.setAttribute('tabindex', on ? '0' : '-1');
      if (on && focus) t.focus();
    });
    planPanels.forEach(function (p) {
      var on = p.getAttribute('data-panel') === name;
      p.classList.toggle('is-active', on);
      p.hidden = !on;
    });
    if (name === 'team' && teamTierEl) {
      // replay the summary + heat-cell entrance when the tab is opened
      teamTierEl.style.animation = 'none';
      void teamTierEl.offsetWidth;
      teamTierEl.style.animation = '';
    }
  }
  planTabs.forEach(function (tab, idx) {
    tab.addEventListener('click', function () { activateTab(tab, false); });
    tab.addEventListener('keydown', function (e) {
      var dir = 0;
      if (e.key === 'ArrowLeft') dir = 1;        // RTL: left = next
      else if (e.key === 'ArrowRight') dir = -1; // RTL: right = prev
      else if (e.key === 'Home') dir = -99;
      else if (e.key === 'End') dir = 99;
      if (!dir) return;
      e.preventDefault();
      var n = planTabs.length;
      var next = dir === -99 ? 0 : dir === 99 ? n - 1 : (idx + dir + n) % n;
      activateTab(planTabs[next], true);
    });
  });

  /* ======================================================================
     TEAM TIER TABLE (2★ → 6★)
     ====================================================================== */
  var tiers = (window.SUN_DATA && window.SUN_DATA.tiers) || [];
  var tierPillsWrap = $('#tierPills');
  var teamTierEl = $('#teamTier');
  var tierState = { index: 0 };
  var HEAT_MAX = 27;

  function renderTierPills() {
    if (!tierPillsWrap) return;
    tierPillsWrap.innerHTML = tiers.map(function (t, i) {
      return '<button type="button" class="tier-pill' + (i === tierState.index ? ' is-active' : '') + '" role="tab" id="tier-tab-' + i +
        '" aria-selected="' + (i === tierState.index ? 'true' : 'false') + '" aria-controls="teamTier" tabindex="' + (i === tierState.index ? '0' : '-1') +
        '" data-tier="' + i + '">' +
        '<span class="stars" aria-hidden="true">' + '★'.repeat(t.stars) + '</span>' +
        '<span>' + faNum(t.stars) + ' ستاره</span></button>';
    }).join('');
  }

  function renderTier(index) {
    if (!teamTierEl || !tiers[index]) return;
    tierState.index = index;
    var t = tiers[index];

    $$('.tier-pill', tierPillsWrap).forEach(function (pill, i) {
      var on = i === index;
      pill.classList.toggle('is-active', on);
      pill.setAttribute('aria-selected', on ? 'true' : 'false');
      pill.setAttribute('tabindex', on ? '0' : '-1');
    });

    var cellIndex = 0;
    var rowsHtml = t.rows.map(function (row) {
      var cells = row.values.map(function (v) {
        var h = clamp(v / HEAT_MAX, 0.05, 1);
        var hot = h > 0.62 ? ' is-hot' : '';
        var html = '<td class="pct num' + hot + '" style="--h:' + h.toFixed(3) + ';--i:' + (cellIndex++) + '">' + faPercent(v) + '</td>';
        return html;
      }).join('');
      return '<tr><td class="range">' + row.label + '</td>' + cells + '</tr>';
    }).join('');

    var headHtml = '<tr><th scope="col">حجم تیم فروش</th>' + t.columns.map(function (c) {
      return '<th scope="col">' + c + '</th>';
    }).join('') + '</tr>';

    var notesHtml = t.notes.map(function (note) {
      return '<p><svg class="ic" aria-hidden="true"><use href="#i-sparkles"></use></svg><span>' + note + '</span></p>';
    }).join('');

    var rangeShort = t.range.replace('حجم تیم فروش: ', '');

    teamTierEl.innerHTML =
      '<div class="tier-summary">' +
        '<div class="tier-badge">' +
          '<span class="stars" aria-hidden="true">' + '★'.repeat(t.stars) + '</span>' +
          '<b>' + t.title + '</b>' +
        '</div>' +
        '<div class="tier-meta">' +
          '<span><svg class="ic" aria-hidden="true"><use href="#i-users"></use></svg>' + t.minTeams + '</span>' +
          '<span><svg class="ic" aria-hidden="true"><use href="#i-chart"></use></svg>' + rangeShort + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="heat-table-wrap">' +
        '<table class="heat-table">' +
          '<thead>' + headHtml + '</thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
      '</div>' +
      '<div class="tier-notes">' + notesHtml + '</div>';

    // restart the container entrance animation
    teamTierEl.style.animation = 'none';
    void teamTierEl.offsetWidth;
    teamTierEl.style.animation = '';
  }

  if (tierPillsWrap && teamTierEl && tiers.length) {
    renderTierPills();
    renderTier(0);
    tierPillsWrap.addEventListener('click', function (e) {
      var pill = e.target.closest ? e.target.closest('.tier-pill') : null;
      if (!pill) return;
      renderTier(parseInt(pill.getAttribute('data-tier'), 10));
    });
    tierPillsWrap.addEventListener('keydown', function (e) {
      var keyDir = 0;
      if (e.key === 'ArrowLeft') keyDir = 1;
      else if (e.key === 'ArrowRight') keyDir = -1;
      else if (e.key === 'Home') keyDir = -99;
      else if (e.key === 'End') keyDir = 99;
      if (!keyDir) return;
      e.preventDefault();
      var n = tiers.length;
      var next = keyDir === -99 ? 0 : keyDir === 99 ? n - 1 : (tierState.index + keyDir + n) % n;
      renderTier(next);
      var pill = $('#tier-tab-' + next);
      if (pill) pill.focus();
    });
  }

  /* ======================================================================
     BV REWARD CALCULATOR
     ====================================================================== */
  var calc = (function () {
    var bands = [10, 13, 19, 25];
    var bandsWrap = $('#bandControl');
    var range = $('#bvRange');
    var bvOut = $('#bvOutput');
    var rewardOut = $('#calcReward');
    var formulaOut = $('#calcFormula');
    var resultEl = $('.calc-result');
    var state = { band: 0, bv: 1920000, shown: 0 };
    var rafId = null, tweenToken = 0;

    function bump() {
      if (!resultEl || reduceMotion) return;
      resultEl.classList.remove('is-bump');
      void resultEl.offsetWidth;
      resultEl.classList.add('is-bump');
    }
    if (resultEl) {
      resultEl.addEventListener('animationend', function (e) {
        if (e.animationName === 'bump') resultEl.classList.remove('is-bump');
      });
    }

    function fillRange() {
      if (!range) return;
      var min = +range.min, max = +range.max;
      var pct = clamp((state.bv - min) / (max - min), 0, 1) * 100;
      range.style.setProperty('--fill', pct.toFixed(2) + '%');
    }

    function tweenReward(to) {
      if (!rewardOut) return;
      if (reduceMotion) {
        state.shown = to;
        rewardOut.textContent = faNum(to);
        return;
      }
      if (rafId) cancelAnimationFrame(rafId);
      var my = ++tweenToken;
      var from = state.shown, start = null, dur = 420, done = false;
      function finish() {
        if (done || my !== tweenToken) return;
        done = true;
        state.shown = to;
        rewardOut.textContent = faNum(to);
      }
      function step(ts) {
        if (done || my !== tweenToken) return;
        if (start === null) start = ts;
        var p = clamp((ts - start) / dur, 0, 1);
        var val = Math.round(from + (to - from) * easeOutCubic(p));
        state.shown = val;
        rewardOut.textContent = faNum(val);
        if (p < 1) rafId = requestAnimationFrame(step); else finish();
      }
      rafId = requestAnimationFrame(step);
      setTimeout(finish, dur + 90); // guarantee the final value even if rAF is throttled
    }

    function update() {
      var rate = bands[state.band];
      var reward = Math.round(state.bv * rate / 100);
      fillRange();
      if (bvOut) bvOut.textContent = faNum(state.bv) + ' تومان';
      tweenReward(reward);
      if (formulaOut) {
        formulaOut.textContent = state.bv.toLocaleString('en-US') + ' × ' + rate + '% = ' + reward.toLocaleString('en-US');
      }
    }

    if (bandsWrap) {
      $$('button', bandsWrap).forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.band = parseInt(btn.getAttribute('data-band'), 10) || 0;
          $$('button', bandsWrap).forEach(function (b) {
            var on = b === btn;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
          update();
          bump();
        });
      });
    }
    if (range) {
      state.bv = +range.value || state.bv;
      range.addEventListener('input', function () {
        state.bv = +range.value || 0;
        update();
      });
      range.addEventListener('change', bump);
    }
    state.shown = Math.round(state.bv * bands[state.band] / 100);
    update();

    return { update: update };
  })();

  /* ======================================================================
     RANKS EXPLORER
     ====================================================================== */
  var ranks = (window.SUN_DATA && window.SUN_DATA.ranks) || [];
  var rankListEl = $('#rankList');
  var rankDetailEl = $('#rankDetail');
  var rankState = { index: 0 };

  function rankDetailHTML(r, i) {
    var total = ranks.length;
    var dots = '';
    for (var k = 0; k < total; k++) dots += '<i class="' + (k <= i ? 'on' : '') + '"></i>';
    return '' +
      '<div class="rd-top">' +
        '<div class="rd-medal" aria-hidden="true">' +
          '<svg class="ic"><use href="#i-' + r.icon + '"></use></svg>' +
          '<b>' + faNum(i + 1) + '</b>' +
        '</div>' +
        '<div class="rd-head">' +
          '<span class="rd-tier"><i></i>' + r.group + ' · پله‌ی ' + faNum(i + 1) + ' از ' + faNum(total) + '</span>' +
          '<h3 class="rd-name">' + r.name + '</h3>' +
          '<div class="rd-progress"><div class="rd-dots" aria-hidden="true">' + dots + '</div>' +
          '<span>' + faPercent(Math.round((i + 1) / total * 100)) + ' مسیر</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="rd-grid">' +
        '<div class="rd-block">' +
          '<h4><svg class="ic" aria-hidden="true"><use href="#i-target"></use></svg> شرط رسیدن به این سمت</h4>' +
          '<p>' + r.condition + '</p>' +
        '</div>' +
        '<div class="rd-block">' +
          '<h4><svg class="ic" aria-hidden="true"><use href="#i-users"></use></svg> وظایف این سمت</h4>' +
          '<p>' + r.duty + '</p>' +
        '</div>' +
        '<div class="rd-block rd-benefit is-full">' +
          '<h4><svg class="ic" aria-hidden="true"><use href="#i-gift"></use></svg> مزایا و پاداش‌ها</h4>' +
          '<p>' + r.benefit + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="rd-foot">' +
        '<small>این توضیح خلاصه است؛ شرایط دقیق و به‌روز را در صفحه‌ی رسمی طرح درآمدی ببین.</small>' +
        '<a class="text-link" href="https://sunteam-mlm.com/plan" target="_blank" rel="noopener">طرح کامل در سایت رسمی' +
        '<svg class="ic" aria-hidden="true"><use href="#i-external"></use></svg></a>' +
      '</div>';
  }

  function selectRank(index, opts) {
    if (!rankDetailEl || !ranks[index]) return;
    opts = opts || {};
    rankState.index = index;
    var r = ranks[index];

    $$('.rank-item', rankListEl).forEach(function (btn, i) {
      var on = i === index;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.setAttribute('tabindex', on ? '0' : '-1');
      if (on && opts.focus) btn.focus();
    });

    rankDetailEl.style.setProperty('--rc', r.color);
    rankDetailEl.innerHTML = rankDetailHTML(r, index);
    rankDetailEl.classList.remove('swap');
    void rankDetailEl.offsetWidth;
    rankDetailEl.classList.add('swap');

    if (opts.scroll) {
      var active = $$('.rank-item', rankListEl)[index];
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  if (rankListEl && rankDetailEl && ranks.length) {
    rankListEl.innerHTML = ranks.map(function (r, i) {
      return '<button type="button" class="rank-item' + (i === 0 ? ' is-active' : '') + '" role="tab" id="rank-tab-' + i +
        '" aria-selected="' + (i === 0 ? 'true' : 'false') + '" aria-controls="rankDetail" tabindex="' + (i === 0 ? '0' : '-1') +
        '" data-rank="' + i + '" style="--c:' + r.color + '">' +
        '<span class="ri-num">' + faNum(i + 1) + '</span>' +
        '<span class="ri-dot" aria-hidden="true"></span>' +
        '<span class="ri-name">' + r.name + '</span>' +
        '<span class="ri-tier">' + r.group + '</span>' +
        '</button>';
    }).join('');

    selectRank(0);

    rankListEl.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.rank-item') : null;
      if (!btn) return;
      selectRank(parseInt(btn.getAttribute('data-rank'), 10), { scroll: false });
    });

    rankListEl.addEventListener('keydown', function (e) {
      var dir = 0;
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') dir = 1;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') dir = -1;
      else if (e.key === 'Home') dir = -99;
      else if (e.key === 'End') dir = 99;
      if (!dir) return;
      e.preventDefault();
      var n = ranks.length;
      var next = dir === -99 ? 0 : dir === 99 ? n - 1 : (rankState.index + dir + n) % n;
      selectRank(next, { focus: true, scroll: true });
    });
  }

  /* ======================================================================
     FAQ ACCORDION
     ====================================================================== */
  var faqItems = $$('.faq-item');
  faqItems.forEach(function (item) {
    var btn = $('.faq-q', item);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var willOpen = !item.classList.contains('is-open');
      faqItems.forEach(function (other) {
        other.classList.remove('is-open');
        var b = $('.faq-q', other);
        if (b) b.setAttribute('aria-expanded', 'false');
      });
      if (willOpen) {
        item.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  /* ======================================================================
     MISC
     ====================================================================== */
  // Smooth in-page anchors (respect reduced motion; compensate for fixed header)
  $$('a[href^="#"]').forEach(function (a) {
    var id = a.getAttribute('href');
    if (!id || id === '#') return;
    a.addEventListener('click', function (e) {
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      var offset = (header ? header.getBoundingClientRect().height : 70) + 16;
      var top = target.getBoundingClientRect().top + (window.pageYOffset || 0) - offset;
      window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? 'auto' : 'smooth' });
      if (history.replaceState) history.replaceState(null, '', id);
    });
  });

  // Year-free footer already says ۱۴۰۵; expose ready flag for debugging
  document.documentElement.setAttribute('data-ready', 'true');
})();
