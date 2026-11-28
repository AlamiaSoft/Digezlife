import { navigate } from '../state/router.js';
import { login, pushToast } from '../state/store.js';
import { api } from '../services/api.js';
import { readLocal } from '../services/storage.js';

export const loginScreen = {
  meta: { topbar: null, nav: null },
  render() {
    const rememberedUser = readLocal('auth.last_user', null) || readLocal('auth.user', null);
    const displayName = rememberedUser?.name ? rememberedUser.name.split(' ')[0] : '';
    const heading = displayName ? `Welcome back, ${displayName}` : 'Welcome back';
    const subtitle = displayName
      ? 'Sign in to manage your household groceries, hisab, and reminders.'
      : 'Sign in to manage groceries, hisab, and household reminders.';
    const defaultEmail = rememberedUser?.email || '';

    return `
      <div class="screen auth-screen">
        <div class="auth-screen__header">
          <div class="auth-screen__mark"><span class="app-brand-mark">G</span></div>
          <p class="auth-screen__eyebrow">EVERYDAY HOUSEHOLD OS</p>
          <h1>${heading}</h1>
          <p class="text-quiet">${subtitle}</p>
        </div>

        <form class="stack" data-login-form>
          <div id="auth-error-box" class="auth-error-alert" style="display:none;"></div>

          <wa-input type="email" label="Email Address" name="email" value="${defaultEmail}" placeholder="name@domain.com" required></wa-input>
          <wa-input type="password" label="Password" name="password" placeholder="Enter password" required password-toggle></wa-input>


          <wa-button type="submit" variant="brand" size="l" data-submit style="width:100%; margin-top:0.5rem;">
            Sign In
          </wa-button>
        </form>

        <div style="display: flex; align-items: center; gap: 0.75rem; margin: 1.25rem 0 0.75rem 0;">
          <div style="flex: 1; height: 1px; background: var(--wa-color-surface-border, #e2e8f0);"></div>
          <span class="text-quiet" style="font-size: 0.75rem; font-weight: 700; text-transform: uppercase;">or</span>
          <div style="flex: 1; height: 1px; background: var(--wa-color-surface-border, #e2e8f0);"></div>
        </div>

        <wa-button appearance="outlined" size="l" style="width:100%;" data-google-btn>
          <svg width="18" height="18" viewBox="0 0 24 24" style="vertical-align: middle; margin-right: 8px;">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"/>
            <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.97 0 12s.45 3.82 1.25 5.42l4.03-3.15z"/>
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
          </svg>
          Continue with Google
        </wa-button>

        <div class="auth-demo-banner card" style="margin-top:1.25rem;">
          <p class="text-quiet" style="font-size:0.85rem; margin:0 0 0.5rem 0;">
            <strong>Fast Evaluation:</strong> Click below to sign into the pre-seeded demo household.
          </p>
          <wa-button appearance="outlined" size="m" style="width:100%;" data-demo-btn>
            1-Click Demo Sign In
          </wa-button>
        </div>

        <p class="auth-screen__footer text-quiet" style="margin-top:1.5rem; text-align:center;">
          Don't have an account? <a href="#/signup" style="font-weight:600;">Create Household</a>
        </p>

        <div style="margin-top:1rem; text-align:center; font-size:0.75rem; display:flex; justify-content:center; gap:0.5rem;" class="text-quiet">
          <a href="#/privacy" style="color:inherit; text-decoration:underline;">Privacy</a> &bull;
          <a href="#/terms" style="color:inherit; text-decoration:underline;">Terms</a> &bull;
          <a href="#/security" style="color:inherit; text-decoration:underline;">Security</a>
        </div>
      </div>
    `;
  },
  afterRender() {
    const form = document.querySelector('[data-login-form]');
    const submitBtn = document.querySelector('[data-submit]');
    const demoBtn = document.querySelector('[data-demo-btn]');
    const googleBtn = document.querySelector('[data-google-btn]');
    const errorBox = document.getElementById('auth-error-box');

    // Check for error in URL query
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const urlParams = new URLSearchParams(hashQuery || window.location.search);
    const urlError = urlParams.get('error');
    if (urlError && errorBox) {
      errorBox.textContent = decodeURIComponent(urlError);
      errorBox.style.display = 'block';
    }

    googleBtn?.addEventListener('click', async () => {
      googleBtn.loading = true;
      try {
        await api.loginWithGoogle();
      } catch (err) {
        showError(err.message || 'Failed to initiate Google sign-in.');
        googleBtn.loading = false;
      }
    });

    const showError = (msg) => {
      if (errorBox) {
        errorBox.textContent = msg;
        errorBox.style.display = 'block';
      }
    };

    const hideError = () => {
      if (errorBox) {
        errorBox.textContent = '';
        errorBox.style.display = 'none';
      }
    };

    const handleLogin = async (email, password) => {
      hideError();
      if (submitBtn) submitBtn.loading = true;
      try {
        const res = await api.login({ email, password });
        if (res?.meta?.token) {
          const user = {
            name: res.data?.attributes?.name || 'Household User',
            email: res.data?.attributes?.email || email,
          };
          let household = res.meta?.household || { id: 'demo-household', name: 'My Household' };
          login(user, res.meta.token, household);

          // Extract invite code from URL hash or query if present
          const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
          const urlParams = new URLSearchParams(hashQuery || window.location.search);
          const inviteCode = urlParams.get('invite') || urlParams.get('code');

          if (inviteCode) {
            try {
              const joinRes = await api.joinHousehold(inviteCode);
              if (joinRes?.data?.household) {
                household = joinRes.data.household;
                login(user, res.meta.token, household);
                api.setHousehold(household.id);
                pushToast({ message: `Successfully joined ${household.name}!`, variant: 'success' });
              }
            } catch (inviteErr) {
              console.warn('Auto-join on login failed:', inviteErr);
              pushToast({ message: `Logged in, but invite could not be linked: ${inviteErr.message}`, variant: 'warning' });
            }
          } else {
            pushToast({ message: `Welcome back, ${user.name}`, variant: 'success' });
          }

          navigate('/home');
        } else {
          throw new Error('Invalid response from server');
        }
      } catch (err) {
        showError(err.message || 'Authentication failed. Please verify your credentials.');
      } finally {
        if (submitBtn) submitBtn.loading = false;
      }
    };

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = form.querySelector('[name="email"]')?.value?.trim();
      const password = form.querySelector('[name="password"]')?.value;
      if (!email || !password) return;
      handleLogin(email, password);
    });

    demoBtn?.addEventListener('click', () => {
      handleLogin('demo@digezlife.com', 'password123');
    });
  },
};
