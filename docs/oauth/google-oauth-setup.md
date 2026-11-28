# Google OAuth 2.0 Setup Guide for GharlyApp

This document provides step-by-step instructions to configure Google OAuth 2.0 authentication for GharlyApp consumer PWA and backend API.

---

## 1. Google Cloud Console Configuration

Navigate to [Google Cloud Console Credentials](https://console.cloud.google.com/apis/credentials) and create or edit your **OAuth 2.0 Client ID** (Application type: **Web application**).

### A. Authorized JavaScript Origins
Add the following origins (include protocol `https://` or `http://`, with NO trailing slash):

| Environment | Authorized JavaScript Origin |
|---|---|
| **Production PWA** | `https://gharlyapp.alamiaconnect.com` |
| **Alternative Domain** | `https://gharly.alamiaconnect.com` |
| **Local Dev PWA** | `http://localhost:3000` |
| **Local Dev (127.0.0.1)** | `http://127.0.0.1:3000` |

### B. Authorized Redirect URIs
These are the URIs where Google redirects users after approving account access:

| Environment | Authorized Redirect URI | Purpose |
|---|---|---|
| **Production (Primary)** | `https://gharlyapp.alamiaconnect.com/api/v1/auth/oauth/google/callback` | Live PWA & API callback on primary domain |
| **API Domain (Alternative)**| `https://gharlapi.alamiaconnect.com/api/v1/auth/oauth/google/callback` | Direct API sub-domain callback |
| **Local Dev API** | `http://127.0.0.1:8000/api/v1/auth/oauth/google/callback` | Local test callback |
| **Local Dev API (localhost)**| `http://localhost:8000/api/v1/auth/oauth/google/callback` | Local test callback |

> **IMPORTANT:** In Google Cloud Console, make sure you enter `https://gharlyapp.alamiaconnect.com/api/v1/auth/oauth/google/callback` under **Authorized redirect URIs**. (You can also add `https://gharlapi.alamiaconnect.com/api/v1/auth/oauth/google/callback` as an additional authorized URI).

---

### C. OAuth Consent Screen (Crucial: User Type & Test Users)
If you see **`Error 403: org_internal`** (*"GharlyApp can only be used within its organisation"*), your OAuth consent screen is configured as **Internal** instead of **External**.

To fix this:
1. In Google Cloud Console, go to **APIs & Services** &rarr; **OAuth consent screen** (or [Direct Link](https://console.cloud.google.com/apis/credentials/consent)).
2. Under **User Type**, change from **Internal** to **External**:
   - If you cannot change it in-place, click **MAKE EXTERNAL** or re-select **External** and save.
3. **Publishing Status**:
   - **Option A (Testing mode - Recommended for quick testing):** Keep Publishing Status as **Testing**, scroll down to **Test users**, click **+ ADD USERS**, and add:
     - `aliairesearcher@gmail.com`
     - `amr.shah@gmail.com`
     - Any other tester emails.
   - **Option B (Production mode - For all public users):** Click **PUBLISH APP** &rarr; confirm. Anyone with a personal Google account will be able to log in without needing to be added as a test user.
4. **Scopes:** Ensure basic scopes are selected:
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
   - `openid`

---

## 2. Portainer Stack Environment Variables

In your Portainer Web UI:
1. Go to **Stacks** &rarr; select **gharlyapp** (or the stack running `docker-compose.portainer.yml`).
2. Click **Editor** / **Environment variables**.
3. Add or update the following variables for the `gharly-backend` service:

```bash
# -----------------------------------------------------------------
# Google OAuth 2.0 Client Secrets
# -----------------------------------------------------------------
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-your-google-client-secret
GOOGLE_REDIRECT_URI=https://gharlyapp.alamiaconnect.com/api/v1/auth/oauth/google/callback
FRONTEND_URL=https://gharlyapp.alamiaconnect.com
```

4. Click **Update the stack** (with *Re-pull image and redeploy* checked).

---

## 3. Architecture & Authentication Flow

```
[Mobile PWA / Browser]
       |
       | 1. User taps "Continue with Google"
       v
[Backend: GET /api/v1/auth/oauth/google]
       |
       | 2. Redirects user to Google OAuth Consent Screen
       v
[Google Accounts Service]
       |
       | 3. User approves account on mobile device
       v
[Backend: GET /api/v1/auth/oauth/google/callback?code=...&state=...]
       |
       | 4. Socialite exchanges code with Google for profile & email
       | 5. Finds or creates User in DB
       | 6. Auto-links or creates Household (Tenant) & Grocery Essentials
       | 7. Generates Sanctum Bearer token
       v
[Redirect 302 to PWA: https://gharlyapp.alamiaconnect.com/#/auth/callback?token=...&email=...]
       |
       | 8. PWA receives Bearer token, stores session in localStorage & authStore
       v
[PWA Dashboard: #/home]
```

---

## 4. Automatic Household Provisioning
When a user logs in via Google for the first time:
- An account is created in `users` with their verified Google email and display name.
- If the user does not have an existing household, the system automatically creates **"[User's Name]'s Household"** with `is_owner = true` and generates initial starter lists.
- If the user was invited via an invite link (`?invite=CODE`), the invite code is redeemed and attaches them directly to the inviting family's household.

---

## 5. Verification Checklist

1. **Google Console:**
   - [ ] Web Client ID created.
   - [ ] JavaScript Origin `https://gharlyapp.alamiaconnect.com` added.
   - [ ] Redirect URI `https://gharlapi.alamiaconnect.com/api/v1/auth/oauth/google/callback` added.
2. **Portainer:**
   - [ ] `GOOGLE_CLIENT_ID` set.
   - [ ] `GOOGLE_CLIENT_SECRET` set.
   - [ ] `GOOGLE_REDIRECT_URI` set.
   - [ ] `FRONTEND_URL` set to `https://gharlyapp.alamiaconnect.com`.
3. **PWA Mobile Test:**
   - [ ] Open `https://gharlyapp.alamiaconnect.com/#/login` on Android/iOS mobile browser or installed PWA.
   - [ ] Tap **Continue with Google**.
   - [ ] Select Google account.
   - [ ] Verify automatic redirect back into PWA `/home` dashboard with active user session.
