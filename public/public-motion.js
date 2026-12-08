/* Marketing-only progressive enhancement. No API or business logic changes. */
(() => {
  'use strict';
  const body = document.body;
  if (!body.classList.contains('motion-public')) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches) return;
  const hero = document.querySelector('.motion-home .hero');
  if (hero) {
    const atmosphere = document.createElement('div');
    atmosphere.className = 'px-atmosphere';
    atmosphere.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) { const orbit = document.createElement('span'); orbit.className = 'px-orbit'; atmosphere.append(orbit); }
    hero.prepend(atmosphere);
  }
  // Only upcoming content gets a one-shot animation, never a hidden default state.
  if ('IntersectionObserver' in window) {
    const targets = document.querySelectorAll([
      '.section-heading h2','.it-narrative h2','.about-pillar-card','.leadership-card .leadership-grid > *',
      '.domain-icon-wrap','.it-exposure-card > :first-child','.internship-card > :first-child','.why-card > :first-child',
      '.workflow-step-num','.it-window-mockup','.code-line','.office-info-card','.contact-form-card',
      '.cctv-section h2','.digital-section h2','.realestate-section h2',
      '.cctv-learning-list li','.digital-learning-list li','.realestate-learning-list li',
      '.cctv-career-box','.digital-career-box','.realestate-career-box','.footer-col'
    ].join(','));
    const observer = new IntersectionObserver((entries) => {
      let stagger = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        if (reduced.matches || entry.target.matches(':focus-within')) continue;
        entry.target.style.setProperty('--px-delay', `${Math.min(stagger++ * 55, 330)}ms`);
        entry.target.classList.add('px-revealed');
      }
    }, { threshold: .12 });
    targets.forEach(el => { if (el.getBoundingClientRect().top >= innerHeight - 35) observer.observe(el); });
    reduced.addEventListener?.('change', () => { if (reduced.matches) observer.disconnect(); });
  }
  // Tilt and spotlight only while a fine pointer is over a card. One RAF per card at most.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.querySelectorAll('.hero-glass-card,.domain-card,.it-exposure-card,.internship-card,.why-card,.workflow-step-card').forEach(card => {
      let raf = 0, lastEvent;
      const reset = () => { cancelAnimationFrame(raf); raf = 0; card.style.removeProperty('--px-rx'); card.style.removeProperty('--px-ry'); card.style.removeProperty('--px-x'); card.style.removeProperty('--px-y'); };
      card.addEventListener('pointermove', event => {
        if (reduced.matches || event.pointerType !== 'mouse') return;
        lastEvent = event;
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const r = card.getBoundingClientRect();
          const x = Math.max(0, Math.min(1, (lastEvent.clientX - r.left) / Math.max(1,r.width)));
          const y = Math.max(0, Math.min(1, (lastEvent.clientY - r.top) / Math.max(1,r.height)));
          card.style.setProperty('--px-rx', `${(0.5-y)*5}deg`);
          card.style.setProperty('--px-ry', `${(x-0.5)*6}deg`);
          card.style.setProperty('--px-x', `${x*100}%`);
          card.style.setProperty('--px-y', `${y*100}%`);
        });
      }, { passive:true });
      card.addEventListener('pointerleave', reset);
      card.addEventListener('pointercancel', reset);
      reduced.addEventListener?.('change', reset);
    });
  }
})();
