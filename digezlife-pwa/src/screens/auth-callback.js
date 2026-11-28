import { navigate } from '../state/router.js';
import { login, pushToast } from '../state/store.js';
import { api } from '../services/api.js';

export const authCallbackScreen = {
  meta: { topbar: null, nav: null },
  render() {
    return `
      <div class="screen auth-screen" style="display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:80vh; text-align:center;">
        <wa-spinner style="font-size: 2.5rem; color: var(--wa-color-brand-fill, #0d6b68);"></wa-spinner>
        <h2 style="margin-top: 1.5rem; font-size: 1.25rem;">Completing Google Sign In...</h2>
        <p class="text-quiet" style="font-size: 0.9rem; max-width: 320px; margin-top: 0.5rem;">
          Linking your Google account to your household workspace.
        </p>
      </div>
    `;
  },
  async afterRender() {
    try {
      // Parse parameters from hash or query string
      const hashStr = window.location.hash || '';
      const queryIndex = hashStr.indexOf('?');
      const hashQuery = queryIndex !== -1 ? hashStr.substring(queryIndex + 1) : '';
      const urlParams = new URLSearchParams(hashQuery || window.location.search);

      const token = urlParams.get('token');
      const email = urlParams.get('email');
      const name = urlParams.get('name') || 'Household Member';
      const householdId = urlParams.get('household_id');
      const householdName = urlParams.get('household_name') || 'My Household';
      const error = urlParams.get('error');
      const code = urlParams.get('code');
      const state = urlParams.get('state');

      if (error) {
        throw new Error(decodeURIComponent(error));
      }

      let authToken = token;
      let userName = name;
      let userEmail = email;
      let currentHouseholdId = householdId;
      let currentHouseholdName = householdName;

      // If token wasn't directly passed but authorization code was, exchange code with backend
      if (!authToken && code) {
        const res = await api.get('/api/v1/auth/oauth/google/callback', { code, state });
        const resData = res?.data || res;
        const meta = res?.meta || resData?.meta || {};
        authToken = meta.token;
        userName = resData?.attributes?.name || meta.user?.name || userName;
        userEmail = resData?.attributes?.email || meta.user?.email || userEmail;
        if (meta.household) {
          currentHouseholdId = meta.household.id;
          currentHouseholdName = meta.household.name;
        }
      }

      if (!authToken) {
        throw new Error('Authentication token was not received from Google.');
      }

      const user = { name: userName, email: userEmail };
      const household = { id: currentHouseholdId || 'demo-household', name: currentHouseholdName };

      api.setToken(authToken);
      if (currentHouseholdId) {
        api.setHousehold(currentHouseholdId);
      }

      login(user, authToken, household);

      pushToast({
        message: `Welcome to GharlyApp, ${userName}!`,
        variant: 'success',
      });

      // Clean ugly query and callback parameters from browser history
      try {
        window.history.replaceState(null, '', '#/home');
      } catch (_) {}

      // Small delay for smooth transition
      setTimeout(() => {
        navigate('/home');
      }, 300);
    } catch (err) {
      console.error('[Google Auth Error]:', err);
      pushToast({
        message: err.message || 'Google Sign-In failed. Please try again.',
        variant: 'danger',
      });
      setTimeout(() => {
        navigate('/login');
      }, 1000);
    }
  },
};
