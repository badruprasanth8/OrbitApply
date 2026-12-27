/* resume-scan docs — interactive step-by-step animated diagrams.
 * Modeled on Devin's engineering blog visuals: numbered step pills, animated
 * SVG flow arrows, auto-advancing timer with Pause/Play, clickable steps.
 * Diagram data is injected by the server as window.DOCS_DIAGRAMS; placeholder
 * <div class="diagram" data-diagram="key"> elements are upgraded in place. */
(function () {
  'use strict';

  var diagrams = window.DOCS_DIAGRAMS || {};
  var NS = 'http://www.w3.org/2000/svg';
  var VW = 780; // viewBox width
  var VH = 120; // viewBox height
  var NODE_W = 158;
  var NODE_H = 64;
  var NODE_Y = 28;
  var STEP_MS = 2800;

  function el(tag, attrs) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function nodePositions(count) {
    var gap = (VW - count * NODE_W) / (count + 1);
    var out = [];
    for (var i = 0; i < count; i++) out.push(gap + i * (NODE_W + gap));
    return out;
  }

  function buildDiagram(host, def) {
    host.innerHTML = '';

    var title = document.createElement('div');
    title.className = 'diagram-title';
    title.textContent = def.title;
    var sub = document.createElement('div');
    sub.className = 'diagram-sub';
    sub.textContent = def.subtitle;
    host.appendChild(title);
    host.appendChild(sub);

    var stage = document.createElement('div');
    stage.className = 'diagram-stage';
    var svg = el('svg', { class: 'flow', viewBox: '0 0 ' + VW + ' ' + VH, role: 'img', 'aria-label': def.title });
    var xs = nodePositions(def.steps.length);
    var nodeEls = [];
    var arrowEls = [];

    // arrows first so nodes paint over their ends
    for (var a = 0; a < def.steps.length - 1; a++) {
      var x1 = xs[a] + NODE_W;
      var x2 = xs[a + 1];
      var y = NODE_Y + NODE_H / 2;
      var arrow = el('path', {
        class: 'flow-arrow',
        d: 'M ' + (x1 + 3) + ' ' + y + ' L ' + (x2 - 8) + ' ' + y,
        'marker-end': 'url(#arrowhead-' + def.key + ')',
      });
      arrowEls.push(arrow);
      svg.appendChild(arrow);
    }

    // arrowhead marker
    var defs = el('defs', {});
    var marker = el('marker', {
      id: 'arrowhead-' + def.key, markerWidth: '8', markerHeight: '8',
      refX: '6', refY: '3', orient: 'auto',
    });
    var tri = el('path', { d: 'M0,0 L6,3 L0,6 z', fill: '#0052CC' });
    marker.appendChild(tri);
    defs.appendChild(marker);
    svg.appendChild(defs);

    def.steps.forEach(function (step, i) {
      var g = el('g', { class: 'flow-node', 'data-step': String(i) });
      var rect = el('rect', {
        class: 'nodebox', x: String(xs[i]), y: String(NODE_Y),
        width: String(NODE_W), height: String(NODE_H), rx: '10',
        fill: '#FFFFFF', stroke: '#E2E8F0', 'stroke-width': '1.4',
      });
      g.appendChild(rect);
      var num = el('text', {
        x: String(xs[i] + 12), y: String(NODE_Y + 20),
        'font-family': 'JetBrains Mono, monospace', 'font-size': '10.5',
        'font-weight': '700', fill: '#0052CC',
      });
      num.textContent = '0' + (i + 1);
      g.appendChild(num);
      var label = el('text', {
        x: String(xs[i] + 12), y: String(NODE_Y + 40),
        'font-family': 'Inter, sans-serif', 'font-size': '11.5',
        'font-weight': '600', fill: '#0F172A',
      });
      // wrap long labels into two lines
      var words = step.label.split(' ');
      var line1 = '';
      var line2 = '';
      words.forEach(function (w) {
        if ((line1 + ' ' + w).trim().length <= 20 && !line2) line1 = (line1 + ' ' + w).trim();
        else line2 = (line2 + ' ' + w).trim();
      });
      label.textContent = line1;
      g.appendChild(label);
      if (line2) {
        var l2 = el('text', {
          x: String(xs[i] + 12), y: String(NODE_Y + 55),
          'font-family': 'Inter, sans-serif', 'font-size': '11.5',
          'font-weight': '600', fill: '#0F172A',
        });
        l2.textContent = line2;
        g.appendChild(l2);
      }
      g.addEventListener('click', function () { goTo(i); pause(); });
      nodeEls.push(g);
      svg.appendChild(g);
    });

    stage.appendChild(svg);
    host.appendChild(stage);

    // step pills
    var pills = document.createElement('div');
    pills.className = 'step-pills';
    var pillEls = def.steps.map(function (step, i) {
      var pill = document.createElement('button');
      pill.className = 'step-pill';
      pill.textContent = '0' + (i + 1) + ' ' + step.label;
      pill.addEventListener('click', function () { goTo(i); pause(); });
      pills.appendChild(pill);
      return pill;
    });
    host.appendChild(pills);

    // detail panel
    var detail = document.createElement('div');
    detail.className = 'step-detail';
    host.appendChild(detail);

    // controls
    var controls = document.createElement('div');
    controls.className = 'diagram-controls';
    var btn = document.createElement('button');
    btn.className = 'btn-playpause';
    var progressWrap = document.createElement('div');
    progressWrap.className = 'diagram-progress';
    var progressBar = document.createElement('i');
    progressWrap.appendChild(progressBar);
    controls.appendChild(btn);
    controls.appendChild(progressWrap);
    host.appendChild(controls);

    var current = 0;
    var playing = true;
    var timer = null;
    var progressed = 0;

    function render() {
      nodeEls.forEach(function (n, i) { n.classList.toggle('active', i === current); });
      pillEls.forEach(function (p, i) { p.classList.toggle('active', i === current); });
      arrowEls.forEach(function (arrow, i) { arrow.classList.toggle('lit', playing && i === current - 1 || (playing && current === 0 && i === arrowEls.length - 1)); });
      var step = def.steps[current];
      detail.innerHTML = '';
      var kick = document.createElement('span');
      kick.className = 'step-kicker';
      kick.textContent = 'STEP 0' + (current + 1) + ' / 0' + def.steps.length + ' — ' + step.label;
      detail.appendChild(kick);
      detail.appendChild(document.createTextNode(step.detail));
      btn.innerHTML = playing
        ? '<svg width="9" height="10" viewBox="0 0 9 10"><rect x="0" y="0" width="3" height="10" fill="currentColor"/><rect x="6" y="0" width="3" height="10" fill="currentColor"/></svg> Pause'
        : '<svg width="9" height="10" viewBox="0 0 9 10"><path d="M0,0 L9,5 L0,10 z" fill="currentColor"/></svg> Play';
    }

    function goTo(i) {
      current = i;
      progressed = 0;
      progressBar.style.width = '0%';
      render();
    }

    function tick() {
      if (!playing) return;
      progressed += 100;
      progressBar.style.width = Math.min(100, (progressed / STEP_MS) * 100) + '%';
      if (progressed >= STEP_MS) {
        progressed = 0;
        current = (current + 1) % def.steps.length;
        render();
      }
    }

    function play() { playing = true; render(); }
    function pause() { playing = false; render(); }

    btn.addEventListener('click', function () { playing ? pause() : play(); });

    timer = setInterval(tick, 100);
    render();
  }

  function boot() {
    var hosts = document.querySelectorAll('.diagram[data-diagram]');
    hosts.forEach(function (host) {
      var key = host.getAttribute('data-diagram');
      var def = diagrams[key];
      if (!def) return;
      def.key = key;
      buildDiagram(host, def);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* prompt library — copy + deep-link buttons (server-rendered markup) */
  document.addEventListener('click', function (e) {
    var copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      var text = copyBtn.getAttribute('data-copy');
      var done = function () {
        copyBtn.classList.add('copied');
        copyBtn.textContent = 'Copied ✓';
        setTimeout(function () { copyBtn.classList.remove('copied'); copyBtn.textContent = 'Copy'; }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
      else done();
    }
  });
})();
