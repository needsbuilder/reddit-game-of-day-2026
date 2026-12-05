// Lays several states out side by side in frames of one size. See sheet.html.
const q = new URLSearchParams(location.search);
const w = Number(q.get('w') || 390);
const h = Number(q.get('h') || 844);
for (const s of (q.get('s') || 'plate').split(',')) {
  const f = document.createElement('iframe');
  f.src = `index.html?${s}${w}#${s}`;
  f.title = s;
  f.style.cssText = `border:0;width:${w}px;height:${h}px;background:#fff;flex:none`;
  // Hold every animation at its last frame, so a sheet shows settled states.
  f.onload = () => {
    const st = f.contentDocument.createElement('style');
    st.textContent = '*,*::before,*::after{animation-duration:.01ms!important;animation-delay:0s!important}';
    f.contentDocument.head.appendChild(st);
  };
  document.body.appendChild(f);
}
