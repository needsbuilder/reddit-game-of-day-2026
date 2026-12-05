// See frame.html. Hash: <state>@<width>x<height>, for example plate@390x844.
(() => {
  const match = /^#?([^@]*)@(\d+)x(\d+)$/.exec(location.hash);
  const frame = document.getElementById('frame');
  const state = match ? match[1] : 'plate';
  frame.style.width = `${match ? match[2] : 390}px`;
  frame.style.height = `${match ? match[3] : 844}px`;
  frame.src = `index.html#${state}`;
})();
