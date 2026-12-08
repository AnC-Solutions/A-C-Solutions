/* Shared, decorative enhancements only. Does not intercept navigation or requests. */
(() => {
  'use strict';
  if (!document.body.classList.contains('motion-public')) return;
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const service = document.body.classList.contains('motion-service');
  const bar = document.createElement('div');
  bar.className = 'ac-scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.append(bar);
  let frame = 0;
  const update = () => {
    frame = 0;
    if (preference.matches) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.max(0, Math.min(1, window.scrollY / max)) : 0;
    bar.style.transform = `scaleX(${ratio})`;
  };
  const schedule = () => { if (!frame && !preference.matches) frame = requestAnimationFrame(update); };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  preference.addEventListener?.('change', schedule);
  schedule();
  if (service && 'IntersectionObserver' in window && !preference.matches) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('ac-in-view');
        observer.unobserve(entry.target);
      }
    }, { threshold: .06 });
    document.querySelectorAll('.cctv-section,.digital-section,.realestate-section').forEach(el => {
      // Initial viewport content stays readable; animate only upcoming sections.
      if (el.getBoundingClientRect().top > window.innerHeight) observer.observe(el);
    });
  }
})();
