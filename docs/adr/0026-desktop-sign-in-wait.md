# 0026: The main process owns the wait for a browser sign-in

- Status: accepted
- Date: 2026-12-18

## Context

The desktop app signs in with Clerk's hosted pages in the system browser
(OAuth with PKCE). The browser hands the result back as an
`openmarch://auth/callback` link; on Windows and Linux that reaches the open
app through a second OpenMarch process and the single-instance lock.

`auth:login` used to return as soon as the browser opened, and nothing timed
the wait. It went wrong in two ways:

- The link never arrived (the browser's "Open OpenMarch?" prompt dismissed or
  blocked, the hand-off between the two processes stalled). The report drawer
  went blank until a restart; Mobile export went back to Sign In and said
  nothing.
- The link arrived but the code exchange failed. Main had announced "loading"
  and never took it back, so Mobile export showed "Checking sign-in" forever
  and the drawer stayed blank.

A user on Windows reported being stuck on "Checking sign-in".

## Decision

- Main owns each sign-in from start to end. `auth:login` stores the pending
  sign-in (PKCE verifier and state) before opening the browser, starts a timer
  until it expires (`AUTH_FLOW_TIMEOUT_MS`, 5 minutes), and returns
  `{ success: true, authUrl }` once it is waiting, even if the browser didn't
  open. `authUrl` is the sign-in page, for the renderer to offer as a link.
- A second `auth:login` while one is waiting reopens the same sign-in (same
  state), unless it has under a minute left, so every tab the user opened
  completes the same sign-in.
- A new channel, `auth:cancel-login` (`window.electron.auth.cancelLogin`),
  forgets the waiting sign-in. The web build answers it too
  (`web/renderer/auth.ts`), where it stops checking when the tab comes back.
- The wait ends only through main: a callback with the waiting sign-in's
  state, the timer (`SIGN_IN_TIMED_OUT` on `auth:error`), Cancel, or sign-out.
  A callback with another state, or with none, is ignored and the wait goes
  on: any web page can open an `openmarch://` link. One carrying the right
  state but no code (the user declined) ends it with `INVALID_CALLBACK`. A
  failed code exchange sends the signed-out state before the error, so no
  panel is left checking.
- The renderer listens to `auth:state-changed` and `auth:error` once per
  window (`AuthEvents` in `App`), not per panel, so a result that lands while
  no sign-in panel is open still counts. Waiting is its own store state
  (`isSigningIn`, apart from `isLoading`), and why the last sign-in failed is
  kept in `signInError` until the next one starts.

## Consequences

- No sign-in can leave a panel spinning: the user sees "Finish signing in in
  your browser" with Open sign-in page again, Copy link and Cancel, and after
  5 minutes a message to try again.
- A sign-in finished in the browser after Cancel or the timeout is ignored;
  the user signs in again.
- `LoginResult.authUrl` and `auth:cancel-login` are part of the auth IPC
  contract; the web build's handlers must keep answering them.
- This doesn't change how the link reaches the app. A loopback redirect
  (RFC 8252) would avoid the browser prompt and the second process, but needs
  `http://127.0.0.1/callback` registered with Clerk first.

## Verification

- `apps/desktop/electron/main/auth/__test__/signin.test.ts`: stored before
  the browser opens, reopening, timeout, Cancel, stale and declined callbacks,
  one code exchange, a failed exchange.
- `apps/desktop/src/auth/__test__/useAuth.test.tsx`: the renderer's waiting
  state, Cancel, the reason surviving a panel remount, no return to checking
  after a failed exchange.
- Tried on Windows 11 with Chrome against the production Clerk instance: the
  waiting view, Copy link, Cancel, a stale link, the timeout and a full
  sign-in through the "Open OpenMarch?" prompt.
