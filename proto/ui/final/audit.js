// Loads every state at every size in a frame and measures what the brief
// asks for: nothing overflows, tap targets are 44px, print is 15px or more,
// handwriting 17px or more, and how much of the Log is in view.
//
//   chrome --headless --allow-file-access-from-files --virtual-time-budget=60000 \
//     --dump-dom proto/ui/final/audit.html
(async () => {
  const PHONE = ['plate', 'selected', 'chew', 'lived', 'died', 'call', 'call-ok', 'call-empty', 'end', 'end-dead', 'cracked', 'log'];
  const SIZES = [[360, 640], [390, 844], [430, 932], [900, 640], [375, 600], [320, 568]];
  const CARDS = [[320, 512], [390, 512], [720, 512], [880, 512]];
  const jobs = [];
  for (const [w, h] of SIZES) for (const s of PHONE) jobs.push([s, w, h]);
  for (const [w, h] of CARDS) for (const s of ['inline', 'inline-old']) jobs.push([s, w, h]);

  const lines = [];
  const frame = document.createElement('iframe');
  frame.style.cssText = 'border:0;display:block';
  document.body.appendChild(frame);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  for (const [state, w, h] of jobs) {
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
    frame.src = `index.html?${state}${w}#${state}`;
    await new Promise((r) => { frame.onload = r; });
    const doc = frame.contentDocument;
    await doc.fonts.ready;
    await wait(2600);
    const win = frame.contentWindow;
    const issues = [];
    const root = doc.documentElement;
    if (root.scrollWidth > w + 1) issues.push(`page wider than viewport: ${root.scrollWidth}`);
    if (root.scrollHeight > h + 1) issues.push(`page taller than viewport: ${root.scrollHeight}`);

    const name = (el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(' ').join('.')}`;
    const inLog = (el) => !!el.closest('.log-rows');

    for (const el of doc.querySelectorAll('#app *')) {
      const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('.sr') || el.closest('.sprout-ground')) continue;
      // out of the viewport (the Log's own scroll area excepted)
      if (!inLog(el) && !el.closest('svg') && el.tagName !== 'IMG' && !el.closest('.endcard, .call')) {
        if (r.right > w + 1 || r.left < -1) issues.push(`off side: ${name(el)} ${Math.round(r.left)}..${Math.round(r.right)}`);
        if (r.bottom > h + 1) issues.push(`below fold: ${name(el)} bottom ${Math.round(r.bottom)}`);
      }
      // clipped text
      if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && !el.classList.contains('log-rows') && !el.closest('svg')) {
        issues.push(`clipped: ${name(el)} ${el.scrollWidth}>${el.clientWidth}`);
      }
      // tap targets
      if (el.tagName === 'BUTTON') {
        if (r.height < 43.5 || r.width < 43.5) issues.push(`small target: ${name(el)} ${Math.round(r.width)}x${Math.round(r.height)} "${el.textContent.trim().slice(0, 20)}"`);
      }
      // type sizes: only elements that own text
      const ownsText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (ownsText) {
        const size = parseFloat(cs.fontSize);
        const hand = cs.fontFamily.includes('Aurore');
        if (size < (hand ? 17 : 15) - 0.01) issues.push(`small type: ${name(el)} ${size}px${hand ? ' (hand)' : ''}`);
      }
    }
    // text that spills out of its box sideways (nowrap labels)
    for (const el of doc.querySelectorAll('.stat, .word, .words-trait, .fig, .rest-fig, .btn, .runhead > *, .log-head > *, .obs-fate, .leader, .bill-item, .honour dt, .tally-item')) {
      for (const kid of el.children) {
        const a = el.getBoundingClientRect();
        const b = kid.getBoundingClientRect();
        if (b.width && (b.right > a.right + 1.5 || b.left < a.left - 1.5) && !kid.matches('.fig-art, .rest-art, .pen-ring, svg')) {
          issues.push(`spill: ${name(kid)} out of ${name(el)} by ${Math.round(Math.max(b.right - a.right, a.left - b.left))}px`);
        }
      }
    }
    // overlapping siblings in the running head and Log head
    for (const sel of ['.runhead', '.log-head', '.card-head']) {
      const box = doc.querySelector(sel);
      if (!box) continue;
      const kids = [...box.children].filter((k) => k.tagName !== 'svg' && !k.matches('.card-title, .tally'));
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].getBoundingClientRect(); const b = kids[j].getBoundingClientRect();
        const range = doc.createRange(); range.selectNodeContents(kids[i]); const ta = range.getBoundingClientRect();
        range.selectNodeContents(kids[j]); const tb = range.getBoundingClientRect();
        if (ta.right > tb.left + 1 && tb.right > ta.left + 1 && ta.bottom > tb.top + 1 && tb.bottom > ta.top + 1) issues.push(`overlap in ${sel}`);
      }
    }
    const rows = doc.querySelector('.log-rows');
    const logNote = rows && rows.clientHeight ? ` log rows ${rows.clientHeight}px` : '';
    const plateEl = doc.querySelector('.card-plate');
    const frameNote = plateEl ? ` frame bottom ${Math.round(plateEl.getBoundingClientRect().bottom)}` : '';
    const barEl = doc.querySelector('.bar');
    if (barEl) for (const sel of ['.words', '.call', '.endcard', '.guide', '.stage', '.explain', '.plate']) { const x = doc.querySelector(sel); if (x && x.getBoundingClientRect().bottom > barEl.getBoundingClientRect().top + 1) issues.push(`${sel} runs under the bar by ${Math.round(x.getBoundingClientRect().bottom - barEl.getBoundingClientRect().top)}px`); }
    for (const sel of ['.call', '.endcard']) { const x = doc.querySelector(sel); if (x && win.getComputedStyle(x).overflowY !== 'visible' && x.scrollHeight > x.clientHeight + 1) issues.push(`${sel} scrolls: ${x.scrollHeight} in ${x.clientHeight}`); }
    const btn = doc.querySelector('.card .btn');
    const cardNote = btn ? ` button bottom ${Math.round(btn.getBoundingClientRect().bottom)}` : '';
    const uniq = [...new Set(issues)];
    lines.push(`${state} ${w}x${h}:${logNote}${cardNote}${frameNote} ${uniq.length ? `\n   - ${uniq.join('\n   - ')}` : 'ok'}`);
  }
  frame.remove();
  document.getElementById('out').textContent = lines.join('\n');
  document.title = 'done';
})();
