// The pure parts of getting unstuck at sign-in (public/nohm/rescue.js), and
// what every form with the "I'm human" box must do.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { emailTypo, codeAsked, stillNoCode, HELP_MAIL } from '../../public/nohm/rescue.js';

const read = (p) => fs.readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8');

test('obvious misspellings of the big providers are caught', () => {
  const slips = {
    'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com',
    'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail': 'gmail.com', 'gmailcom': 'gmail.com', 'gmial.con': 'gmail.com', 'GMAIL.CON': 'gmail.com',
    'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yhaoo.com': 'yahoo.com', 'yahoo.cmo': 'yahoo.com',
    'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'outlok.com': 'outlook.com', 'outloook.com': 'outlook.com', 'iclod.com': 'icloud.com', 'icould.com': 'icloud.com',
    'aol.con': 'aol.com', 'msn.cm': 'msn.com',
  };
  for (const [typed, meant] of Object.entries(slips)) assert.equal(emailTypo(`Pat.Q@${typed}`), `Pat.Q@${meant}`, typed);
  assert.equal(emailTypo('  pat@gmial.com '), 'pat@gmail.com');
});

test('real addresses are left alone', () => {
  for (const d of ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'msn.com', 'mail.com', 'email.com', 'ymail.com', 'gmx.com', 'googlemail.com', 'rocketmail.com',
    'yahoo.co.uk', 'yahoo.ca', 'yahoo.fr', 'hotmail.fr', 'hotmail.co.uk', 'outlook.es', 'me.com', 'mac.com', 'live.com', 'sol.com', 'all.com', 'cloud.com', 'proton.me', 'comcast.net', 'att.net', 'smithrentals.com', 'company.co', 'mail.gmail.com', 'constructor.com', 'constructor.co']) {
    assert.equal(emailTypo(`pat@${d}`), null, d);
  }
  for (const s of ['', null, undefined, 'pat', 'pat@', '@gmial.com', 'pat@@gmial.com', 'a b@gmial.com']) assert.equal(emailTypo(s), null, String(s));
});

test('the other ways in come with the second code to the same place', () => {
  const state = {};
  assert.equal(stillNoCode(state, 'pat@example.com'), false);
  codeAsked(state, 'pat@example.com');
  assert.equal(stillNoCode(state, 'pat@example.com'), false);
  codeAsked(state, '+15015550123');
  assert.equal(stillNoCode(state, 'pat@example.com'), false);
  codeAsked(state, 'pat@example.com');
  assert.equal(stillNoCode(state, 'pat@example.com'), true);
  assert.equal(stillNoCode(state, '+15015550123'), false);
});

test('the address carried between the sign-in screens goes with the sign-in, never to the next person', async () => {
  const { clearPending } = await import('../../public/nohm/account.js');
  const state = { signinEmail: 'pat@example.com', user: 'kept' };
  codeAsked(state, 'pat@example.com');
  clearPending(state);
  assert.equal('signinEmail' in state, false);
  assert.equal('codeAsks' in state, false);
  assert.equal(state.user, 'kept');
});

test('too many codes asked for: plain words, not the server\'s own', async () => {
  const { ApiError, TOO_MANY } = await import('../../public/nohm/http.js');
  assert.equal(new ApiError(429, { statusCode: 429, message: 'ThrottlerException: Too Many Requests' }).message, TOO_MANY);
  assert.equal(new ApiError(429, null).message, TOO_MANY);
  assert.equal(new ApiError(429, { message: 'Too many codes today. Try again tomorrow.' }).message, 'Too many codes today. Try again tomorrow.');
  assert.equal(new ApiError(400, { message: 'ThrottlerException' }).message, 'ThrottlerException');
});

test('Get help writes to NOHM with its subject', () => {
  assert.equal(HELP_MAIL, "mailto:admin@nohm.app?subject=I%20can't%20sign%20in");
});

test('every form with the box asks it with ready(), and its message sits between the box and the button', () => {
  for (const p of ['nohm/account.js', 'pro/pro.js', 'go/landlords/email.js', 'rentals/ui/listing-view.js']) {
    const js = read(p);
    assert.doesNotMatch(js, /TICK_FIRST/, p);
    assert.match(js, /\.ready\((err|formErr)\)/, p);
    assert.doesNotMatch(js, /innerHTML/, p);
  }
  const account = read('nohm/account.js');
  assert.doesNotMatch(account, /hc\.el, btn/, 'the message goes between them');
  assert.equal((account.match(/(hc\.el|slot), err, btn/g) || []).length, 7);
  assert.doesNotMatch(read('nohm/rescue.js') + read('nohm/human.js'), /innerHTML/);
});
