// A Google or Apple sign-in whose email has no NOHM account (the server's
// `needs_signup`). Where it goes next depends on what they were doing:
//
//   signing up   straight on to the phone number, as before: no extra tap.
//   signing in   told first ("There's no NOHM account with this Google
//                email yet…"), with both ways on. A landlord made a second
//                account this way without knowing it (owner, 2026-12-28).
//
// The words are the app's (role_picker_sheet.dart noAccountLine and
// existingAccountTitle): change both.

/** Said when a sign-in finds no account. `provider`: 'Google' or 'Apple'. */
export const noAccountLine = (provider) =>
  `There’s no NOHM account with this ${provider} email yet. If you signed up another way, go back and use that.`;

/** Keep who `provider` ('google' or 'apple') says they are, and set the account screen's next step. */
export function newToNohm(state, provider, who) {
  state[provider === 'google' ? 'pendingGoogle' : 'pendingApple'] = who;
  const signingIn = String(state.accountMode || '').startsWith('signin');
  state.accountMode = `${provider}-${signingIn ? 'none' : 'phone'}`;
}

/** ?signin=1: they were signing in when the page had to be opened in another browser (nohm/account.js googleRow). */
export const cameToSignIn = (search) => new URLSearchParams(search || '').get('signin') === '1';
