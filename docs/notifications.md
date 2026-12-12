# Gmail Notifications Setup (Shared Maps)

Article Constructor is a static site backed by Firebase Firestore. To send concise, anti-spam Gmail digests without running a paid server, it pairs with a free **Google Apps Script** that reads queued comment/resolution events and sends at most **one deduplicated summary email per digest window**.

## How spam is prevented
- **High-signal events only:** Routine card edits never trigger notifications. Only new comments/replies on threads you participated in (or sections you created) and thread resolutions are logged.
- **Debounced:** Typing a comment waits 4 seconds after the last keystroke before logging one event.
- **Deduplicated per thread:** If a thread gets 5 replies and is then resolved, your email shows **one line** (`✓ Resolved by Sam · 5 replies`), grouped by section, capped at 5 threads per section, with direct deep links (`#sec=...&claim=...`).
- **User-controlled cadence:** In **Settings**, each collaborator chooses **Daily digest**, **Hourly digest**, or **Off**.

## Setup (one-time, ~5 minutes)

### 1. Firestore Rules (Firebase Console)
In your `article-constructor` Firebase project → **Firestore Database → Rules**, ensure `notify_subs` and `notify_events` under `maps/{map}` are readable and writable:

```
match /maps/{map}/notify_subs/{sub} {
  allow read, write: if true;
}
match /maps/{map}/notify_events/{ev} {
  allow read, write: if true;
}
```

*(Optional, for one-click "Sign in with Google" in Settings:)* In **Authentication → Sign-in method**, enable **Google**, and under **Settings → Authorized domains**, add `optimist1938.github.io`. (Even without this, collaborators can type their Gmail address directly in Settings.)

### 2. Google Apps Script
1. Go to [script.google.com](https://script.google.com) and click **New project**.
2. Replace the editor contents with [`tools/google-apps-script/Code.gs`](../tools/google-apps-script/Code.gs).
3. Select `sendDigests` in the toolbar and click **Run** once to grant Gmail & external request permissions.
4. Open **Triggers** (clock icon on the left) → **Add Trigger**:
   - Function: `sendDigests`
   - Event source: `Time-driven`
   - Type: `Hour timer` → `Every hour`
