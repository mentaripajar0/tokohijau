/**
 * Externalized Google SSO login handler for /login page (strict CSP compatible).
 */
const btn = document.getElementById('google-signin-btn') as HTMLButtonElement | null;
const errBox = document.getElementById('login-error');

btn?.addEventListener('click', async () => {
  btn.disabled = true;
  errBox?.classList.add('hidden');
  const nextUrl = btn.getAttribute('data-next') || '/';
  try {
    const res = await fetch('/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ provider: 'google', callbackURL: nextUrl }),
    });
    const data = (await res.json()) as {
      url?: string;
      error?: { message?: string };
      message?: string;
    };
    if (data?.url) {
      window.location.href = data.url;
      return;
    }
    throw new Error(data?.error?.message || data?.message || 'Gagal memulai login Google.');
  } catch (err) {
    if (errBox) {
      errBox.textContent = err instanceof Error ? err.message : 'Gagal memulai login Google.';
      errBox.classList.remove('hidden');
    }
    btn.disabled = false;
  }
});
