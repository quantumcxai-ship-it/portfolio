// Colour flood: whichever project is hovered in the reel or its labels owns the page colour.
{
  const set = s => { if (s) document.body.dataset.site = s; else delete document.body.dataset.site; };
  const labels = [...document.querySelectorAll('.cr__label a')];
  const mark = s => labels.forEach(a => a.classList.toggle('on', a.dataset.site === s));
  let off = 0;
  const show = s => { clearTimeout(off); if (s) { set(s); mark(s); } else { mark(''); off = setTimeout(set, 500); } };
  document.querySelector('.cr__band').addEventListener('reelhover', e => show(e.detail));
  labels.forEach(a => {
    for (const ev of ['pointerenter', 'focus']) a.addEventListener(ev, () => show(a.dataset.site));
    for (const ev of ['pointerleave', 'blur']) a.addEventListener(ev, () => show(''));
  });
}

// Catalogue: the pointer's position across a picture picks the page shown. Touch screens flip on their own.
{
  const auto = matchMedia('(hover: none)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const cell of document.querySelectorAll('.cell')) {
    const box = cell.querySelector('.shots'), imgs = [...box.children], ticks = [...cell.querySelector('.ticks').children];
    let at = -1;
    const go = i => { if (i === at) return; at = i; imgs.forEach((m, k) => m.classList.toggle('on', k === i && k > 0)); ticks.forEach((t, k) => t.classList.toggle('on', k === i)); };
    go(0);
    box.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = box.getBoundingClientRect();
      go(Math.max(0, Math.min(imgs.length - 1, Math.floor((e.clientX - r.left) / r.width * imgs.length))));
    });
    cell.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') go(0); });
    if (auto) {
      let timer = 0;
      new IntersectionObserver(([e]) => { clearInterval(timer); if (e.isIntersecting) timer = setInterval(() => go((at + 1) % imgs.length), 2400); }, { threshold: .6 }).observe(box);
    }
  }
}
