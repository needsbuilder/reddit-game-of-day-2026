// Screenshot helper, not part of the design. Nothing here is to be ported.
//
// tools/ui/shot.ts drives headless Chrome on macOS, whose window cannot be
// narrower than 500px. "--w 390" therefore crops a 500px-wide layout instead
// of giving a 390px one. To get a true viewport this page shows itself in an
// iframe of the wanted size:
//
//   #plate@360x640   an iframe of exactly 360 by 640
//   #plate           in headless Chrome at the 500px floor: an iframe 390 wide
//                    and as tall as the window (the tool's default width)
//
//   node tools/ui/shot.ts proto/ui/counter/index.html out.png --w 360 --h 640 --hash plate@360x640
//
// In an ordinary browser, and at any width over 500, the page is left alone.

(function () {
  'use strict';
  const asked = location.hash.match(/^#([\w-]*)@(\d+)x(\d+)$/);
  const atTheFloor =
    window.top === window && window.innerWidth === 500 && /HeadlessChrome/.test(navigator.userAgent);
  if (!asked && !atTheFloor) return;

  window.FRAMED = true; // app.js stands down in the outer page
  const state = asked ? asked[1] : location.hash.replace('#', '');
  const width = asked ? `${asked[2]}px` : '390px';
  const height = asked ? `${asked[3]}px` : '100%';
  document.addEventListener('DOMContentLoaded', () => {
    const frame = document.createElement('iframe');
    frame.src = `index.html#${state}`;
    frame.title = 'Probably Edible';
    frame.style.cssText = `position:fixed;left:0;top:0;width:${width};height:${height};border:0`;
    document.body.textContent = '';
    document.body.style.background = '#fff';
    document.body.appendChild(frame);
  });
})();
