/**
 * Admin Shell client controller:
 * - Theme toggle sync + dynamic tooltip label
 * - Sign-out button
 * - Realtime 1:1 left/right finger swipe for mobile Admin Drawer (< 1024px)
 */
const sun = document.getElementById('admin-icon-sun');
const moon = document.getElementById('admin-icon-moon');
const themeTip = document.getElementById('admin-theme-tip');

const syncIcons = () => {
  const isDark = document.documentElement.getAttribute('data-theme') === 'tokohijau-dark';
  sun?.classList.toggle('hidden', !isDark);
  moon?.classList.toggle('hidden', isDark);
  themeTip?.setAttribute('data-tip', isDark ? 'Tema Terang' : 'Tema Gelap');
};

syncIcons();

document.getElementById('admin-theme-toggle')?.addEventListener('click', () => {
  const isDark = document.documentElement.getAttribute('data-theme') === 'tokohijau-dark';
  const next = isDark ? 'tokohijau' : 'tokohijau-dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('tokohijau-theme', next);
  } catch {
    // ignore storage errors
  }
  syncIcons();
});

document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
  await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin' });
  window.location.href = '/';
});

const toggle = document.getElementById('admin-drawer') as HTMLInputElement | null;
const side = document.getElementById('admin-drawer-side');
const panel = document.getElementById('admin-drawer-panel');
const overlay = document.getElementById('admin-drawer-overlay');

if (toggle && side && panel && overlay) {
  let mode: 'opening' | 'closing' | null = null;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastTime = 0;
  let velocityX = 0;
  let currentX = 0;

  const clearInline = () => {
    panel.style.transition = '';
    panel.style.transform = '';
    overlay.style.transition = '';
    overlay.style.opacity = '';
    side.style.visibility = '';
    side.style.pointerEvents = '';
  };

  window.addEventListener(
    'touchstart',
    (e) => {
      if (window.innerWidth >= 1024 || e.touches.length !== 1) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      lastX = t.clientX;
      lastTime = performance.now();
      velocityX = 0;
      dragging = false;

      if (!toggle.checked && startX <= 28) {
        mode = 'opening';
      } else if (toggle.checked) {
        mode = 'closing';
      } else {
        mode = null;
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'touchmove',
    (e) => {
      if (!mode || window.innerWidth >= 1024 || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          mode = null;
          return;
        }
        if (Math.abs(dx) < 8) return;
        if (mode === 'opening' && dx <= 0) {
          mode = null;
          return;
        }
        if (mode === 'closing' && dx >= 0) {
          mode = null;
          return;
        }
        dragging = true;
        if (mode === 'opening') {
          side.style.visibility = 'visible';
          side.style.pointerEvents = 'auto';
        }
      }

      if (e.cancelable) e.preventDefault();
      const width = panel.offsetWidth || 240;
      const now = performance.now();
      const dt = now - lastTime;
      if (dt > 0) {
        velocityX = velocityX * 0.4 + ((t.clientX - lastX) / dt) * 0.6;
        lastX = t.clientX;
        lastTime = now;
      }

      if (mode === 'opening') {
        currentX = Math.max(-width, Math.min(0, -width + dx));
      } else {
        currentX = Math.max(-width, Math.min(0, dx));
      }
      const progress = 1 + currentX / width;
      panel.style.transition = 'none';
      panel.style.transform = `translate3d(${currentX}px, 0, 0)`;
      overlay.style.transition = 'none';
      overlay.style.opacity = String(Math.max(0, Math.min(1, progress)));
    },
    { passive: false },
  );

  const finish = () => {
    if (!mode) return;
    const wasMode = mode;
    mode = null;
    if (!dragging) return;
    dragging = false;

    const width = panel.offsetWidth || 240;
    const progress = 1 + currentX / width;
    const shouldOpen =
      wasMode === 'opening'
        ? progress > 0.32 || velocityX > 0.4
        : !(progress < 0.68 || velocityX < -0.4);

    panel.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
    panel.style.transform = shouldOpen ? 'translate3d(0, 0, 0)' : `translate3d(${-width}px, 0, 0)`;
    overlay.style.transition = 'opacity 200ms ease';
    overlay.style.opacity = shouldOpen ? '1' : '0';

    window.setTimeout(() => {
      toggle.checked = shouldOpen;
      clearInline();
    }, 220);
  };

  window.addEventListener('touchend', finish, { passive: true });
  window.addEventListener('touchcancel', finish, { passive: true });
}
