// node --test tools/ads
// The landlord ad pages (nohm.app/go/landlords, the long page of 2026-11-13,
// and /go/landlords/old, the plain 2026-11-03 page it is tested against):
// the sign-up at the top (since 2026-12-22 the long page's top has ONE
// button, "Sign up free", and no store badges), the sign-up and the stores at
// the end, and the counts track.js sends (tools/ads/report.py reads them)
// with nothing personal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const page = readFileSync(new URL('../../public/go/landlords/index.html', import.meta.url), 'utf8');
const old = readFileSync(new URL('../../public/go/landlords/old/index.html', import.meta.url), 'utf8');
const track = readFileSync(new URL('../../public/go/landlords/track.js', import.meta.url), 'utf8');
const report = readFileSync(new URL('./report.py', import.meta.url), 'utf8');

test('Sign up free (owner, 2026-12-22) at the top and at the end, and the stores at the end, each marked where it was tapped', () => {
  for (const [p, froms] of [[page, ['lp-hero', 'lp-final', 'lp-ps']], [old, ['old-hero', 'old-final']]]) {
    for (const from of froms) {
      assert.match(p, new RegExp(`href="/join/landlord/\\?from=${from}">Sign up free<`), from);
    }
  }
  // The long page's top is one button: the stores are at the end only.
  for (const to of ['ios', 'android']) {
    assert.ok(!page.includes(`href="/get/?to=${to}&amp;from=lp-hero"`), `no ${to} badge at the top`);
    assert.ok(page.includes(`href="/get/?to=${to}&amp;from=lp-final"`), `${to} lp-final`);
  }
  for (const from of ['old-hero', 'old-final']) {
    assert.ok(old.includes(`href="/get/?to=ios&amp;from=${from}"`), `ios ${from}`);
    assert.ok(old.includes(`href="/get/?to=android&amp;from=${from}"`), `android ${from}`);
  }
});

// The report names each page's parts, top to bottom (PARTS_NEW for the long
// page, PARTS for the old one); each is a data-seen in its HTML.
test('every part the report names is marked on the page, in the same order', () => {
  const partsOf = (name) => [...report.slice(report.indexOf(`${name} = [`), report.indexOf(']', report.indexOf(`${name} = [`))).matchAll(/\('([a-z-]+)', '[^']+'\)/g)].map((m) => m[1]);
  const marked = (html) => [...html.matchAll(/data-seen="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(marked(page), partsOf('PARTS_NEW'));
  assert.deepEqual(marked(page), ['hero', 'compare', 'what', 'proof', 'catch', 'start', 'email', 'faq', 'ps']);
  assert.deepEqual(marked(old), partsOf('PARTS'));
  assert.deepEqual(marked(old), ['hero', 'email', 'facts', 'start']);
});

// Owner, 2026-11-03: "i need this page to be simple not difficult to
// understand loose the marketing vibe. no sales vibe just white page with
// nohm landlord logo and simple facts": that page is kept as /go/landlords/old.
test('the old page stays a plain page: the NOHM landlord logo, the facts, no photo, no headline test, no sales parts', () => {
  assert.match(old, /<header class="bar"><a href="\/">NOHM<\/a><span class="role">landlord<\/span><\/header>/);
  assert.match(old, /<h2>The facts<\/h2>/);
  assert.match(old, /<html lang="en" data-v="s">/, 'no headline test: the report counts no A or B');
  for (const gone of ['var WIN', '<picture', 'class="dock"', 'NOHMie', 'Cheap software', 'data-vent']) {
    assert.ok(!old.includes(gone), gone);
  }
  // The long page has no headline test either, and no Vent to us box.
  assert.match(page, /<html lang="en" data-v="s">/);
  for (const gone of ['var WIN', 'data-vent']) assert.ok(!page.includes(gone), gone);
  // The fees that come from the live price list; the plan from /pricing.js.
  // The application fee is gone from both (2026-11-19): applying is free, and
  // background checks are not live.
  for (const p of [page, old]) {
    for (const key of ['ACH_RENT_FEE', 'RENTAL_AUTOPILOT_PER_RENTAL_MONTHLY']) {
      assert.ok(p.includes(`data-price="${key}"`), key);
    }
    assert.ok(!p.includes('RENTAL_APPLICATION_FEE'), 'no application fee');
    assert.match(p, /<script src="\/for\/live\.js" defer><\/script>/);
    assert.match(p, /<script src="\/pricing\.js"><\/script>/);
    assert.match(p, /data-rental="plan">\$7\.99</);
  }
});

test('the counts are a HEAD to the page with no name, email or id', () => {
  assert.match(track, /fetch\(location\.pathname \+ '\?' \+ k \+ '&v=' \+ v, \{ method: 'HEAD'/);
  for (const bad of ['email', 'name', 'userAgent', 'cookie', 'localStorage']) assert.doesNotMatch(track, new RegExp(`\\b${bad}\\b.*fetch|fetch.*\\b${bad}\\b`), bad);
  assert.match(track, /if \(document\.hidden\) return;/, 'time in a background tab is not counted');
  assert.match(page, /<script src="\/go\/landlords\/track\.js" defer><\/script>/);
});

test('report.py: a visitor’s counts, the hero test rule, and the two sign-up questions as counts', () => {
  const py = `
import importlib.util, collections, datetime as dt
spec = importlib.util.spec_from_file_location('report', 'tools/ads/report.py')
r = importlib.util.module_from_spec(spec); spec.loader.exec_module(r)
def row(stem, q='', m='GET'):
    return {'cs-uri-stem': stem, 'cs-uri-query': q, 'cs-method': m}
seen, faq, stay, v, lead = r.beacons([row('/go/landlords/', 'seen=versus&v=b', 'HEAD'), row('/go/landlords/', 'stay=30&v=b', 'HEAD'),
    row('/go/landlords/', 'faq=card&v=b', 'HEAD'), row('/go/landlords/', 'lead=sent&src=fb-landlords', 'HEAD'), row('/go/landlords/', 'seen=final')], '/go/landlords')
assert seen == {'versus'} and faq == {'card'} and stay == 30 and v == 'b' and lead, (seen, faq, stay, v, lead)
assert not r.is_doc(row('/go/landlords/', 'seen=hero', 'HEAD')) and r.is_doc(row('/go/landlords/'))
# As the access logs write it: each '=' escaped with a backslash.
logged = r.beacons([row('/go/landlords/', 'seen\\\\=price&v\\\\=a', 'HEAD'), row('/go/landlords/', 'lead\\\\=sent&src\\\\=fb-landlords', 'HEAD')], '/go/landlords')
assert logged == ({'price'}, set(), 0, 'a', True), logged
assert r.query(row('/get/', 'to\\\\=android&from\\\\=lp-hero')) == {'to': 'android', 'from': 'lp-hero'}
def visit(v, act):
    return {'robot': False, 'v': v, 'signup_opened': act, 'taps': collections.Counter(), 'lead': False}
few = [visit('a', False)] * 50 + [visit('b', True)] * 50
assert r.hero_test(few)['winner'] is None, 'too few people'
close = [visit('a', True)] * 10 + [visit('a', False)] * 90 + [visit('b', True)] * 12 + [visit('b', False)] * 88
assert r.hero_test(close)['winner'] is None, 'too close'
clear = [visit('a', True)] * 5 + [visit('a', False)] * 95 + [visit('b', True)] * 12 + [visit('b', False)] * 88
t = r.hero_test(clear)
assert t['winner'] == 'b' and t['b'] == {'people': 100, 'acted': 12}, t
# The two tap questions before the landlord account (2026-12-22): what was tapped, and what the new accounts said.
def hit(q, m='HEAD', stem='/join/landlord/'):
    return {'cs-uri-stem': stem, 'cs-uri-query': q, 'cs-method': m, 'c-ip': '1.1.1.1', 'cs(User-Agent)': 'x', 'sc-status': '200', 'date': '2026-12-22', 'time': '15:00:00'}
rows = [hit('step\\=q_rentals&v\\=2-4&src\\=fb-landlords'), hit('step=q_rentals&v=2-4&src=web'), hit('step=q_rentals&v=1&src=web'), hit('step=q_pay&v=zelle&src=web'),
    hit('step=q_pay&v=bitcoin&src=web'), hit('step=q_rentals&v=2-4', 'GET'), hit('step=q_rentals&v=5-10', 'HEAD', '/go/landlords/'),
    hit('signup=done&src=web&qr=2-4&qp=zelle'), hit('signup=done&src=web'), hit('step=rental_added&src=web')]
rep = r.build(rows)
assert rep['answers'] == {'q_rentals': {'2-4': 2, '1': 1}, 'q_pay': {'zelle': 1}}, rep['answers']
assert rep['signup_answers'] == {'q_rentals': {'2-4': 1}, 'q_pay': {'zelle': 1}}, rep['signup_answers']
assert sum(rep['signups'].values()) == 2 and rep['setup']['rental_added'] == 1
assert r.answer_lines(rep['answers'], 'Web setup, asked first,') == ['  Web setup, asked first, how many rentals: 1 ×1, 2–4 ×2', '  Web setup, asked first, how tenants pay now: Zelle, Venmo or Cash App ×1']
j = r.as_json(rep, 'x')
assert j['answers']['q_rentals'] == {'2-4': 2, '1': 1} and j['signup_answers']['q_pay'] == {'zelle': 1}, j
print('ok')
`;
  assert.equal(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim(), 'ok');
});

test('report.py: the sign-up page ad by ad, as counts, and where each ad’s people stopped', () => {
  const py = `
import importlib.util, json, datetime as dt, threading
spec = importlib.util.spec_from_file_location('report', 'tools/ads/report.py')
r = importlib.util.module_from_spec(spec); spec.loader.exec_module(r)
J = '/join/landlord/'
def hit(who, t, q='', m='HEAD', stem=J, ua='iPhone', ref='-'):
    return {'cs-uri-stem': stem, 'cs-uri-query': q.replace('=', '\\\\='), 'cs-method': m, 'c-ip': who, r.UA_KEY: ua, r.REF_KEY: ref, 'sc-status': '200', 'date': '2026-12-26', 'time': t}
def visit(who, ad='', t='15:00:00', ref='-', **k):
    return [hit(who, t, 'utm_source=facebook&utm_content=' + ad if ad else '', 'GET', ref=ref, **k), hit(who, t[:-1] + '1', m='GET', stem='/join/join.css', **k)]
A, B = 'aaa-direct', 'bbb-direct'
rows = []
# aaa: four people. One goes all the way, one skips the setup, one stops at the account step, one answers nothing.
tag = '&src=fb-landlords&utm_content=' + A
start = ['step=q_rentals&v=1', 'step=q_pay&v=cash', 'step=account_seen']
for who, steps in {'a1': start + ['step=signup_started&v=phone', 'signup=done&qr=1&qp=cash', 'step=rental_added', 'step=setup_skipped', 'step=done'],
                   'a2': start + ['step=signup_started&v=google', 'step=signup_started&v=email', 'signup=done', 'step=setup_skipped'], 'a3': start, 'a4': []}.items():
    rows += visit(who, A) + [hit(who, '15:0%d:00' % (i + 1), s + tag) for i, s in enumerate(steps)]
# bbb: the page from before its counts carried the ad: known by the visit's own address, or the page before it.
rows += visit('b1', B) + [hit('b1', '15:01:00', 'step=q_rentals&v=2-4&src=fb-landlords'), hit('b1', '15:02:00', 'step=q_pay&v=zelle&src=fb-landlords')]
rows += visit('b2', ref='https://nohm.app/go/landlords/?utm_source=facebook&utm_content=' + B)
# A phone that changed networks: its account counts under the ad, without a person more.
rows += [hit('b9', '15:09:00', 'signup=done&src=fb-landlords&utm_content=' + B)]
# No tag, a tag that isn't a plain name, a robot, a visit that loaded nothing, an answer the tiles don't offer.
rows += visit('c1') + [hit('c1', '15:03:00', 'step=q_rentals&v=bob&src=web')] + visit('c2', 'x@example.com') + visit('d1', A, ua='facebookexternalhit/1.1') + [hit('d1', '15:01:00', start[0] + tag, ua='facebookexternalhit/1.1')] + visit('d2', A)[:1]
rep = r.build(rows)
got = {x['ad']: x for x in rep['signup_by_ad']}
assert [x['ad'] for x in rep['signup_by_ad']] == [A, B, ''], rep['signup_by_ad']
keys = ('people', 'answered_1', 'answered_2', 'account_step', 'started', 'accounts', 'skipped_setup', 'finished_setup')
assert [got[A][k] for k in keys] == [4, 3, 3, 3, 2, 2, 1, 1], got[A]
assert got[A]['started_by'] == {'phone': 1, 'google': 1, 'apple': 0, 'email': 1} and got[A]['before_start_counts'] == 0
assert [got[B][k] for k in keys] == [2, 1, 1, 1, 0, 1, 0, 0], got[B]
assert got[B]['before_start_counts'] == 1
assert [got[''][k] for k in keys] == [2, 0, 0, 0, 0, 0, 0, 0] and got['']['stopped'] == {'step': 'the first question (how many rentals)', 'lost': 2}, got['']
assert sum(x['people'] for x in rep['signup_by_ad']) == sum(1 for v in rep['/join/landlord'] if not v['robot'])
base = dict(answered_1=9, answered_2=9, account_step=9, started=2, accounts=2, finished_setup=2, people=10, before_start_counts=0)
assert r.where_stopped(base) == {'step': 'the account step, before starting a sign-up', 'lost': 7}
assert r.where_stopped({**base, 'before_start_counts': 7})['step'] == 'the account step, before an account was made'
text = r.summarize(rep, 'x')
assert '    aaa-direct: people 4, answered question 1 3, answered question 2 3, reached the account step 3, started a sign-up 2 (phone 1, Google 1, email 1), accounts created 2, skipped setup 1, finished setup 1' in text, text
assert '(no ad tag): people 2' in text and 'Where they stopped: the first question' in text and 'started a sign-up 0 [not counted yet for 1]' in text
out = json.dumps(r.as_json(rep, 'x'))
assert json.loads(out)['signup_by_ad'][0]['accounts'] == 2
# The one-screen start beside the questions first (2026-12-25): a row for each start an ad's people got, the same steps.
def named(who, ad, variant, steps):
    return visit(who, ad) + [hit(who, '15:%02d:00' % (i + 1), s + '&src=fb-landlords&utm_content=' + ad + '&variant=' + variant) for i, s in enumerate(steps)]
one = ['step=first_seen', 'step=account_seen']
go = one + ['step=signup_started&v=phone', 'signup=done']
rows2 = (named('e1', A, 'ad-start', go + ['step=q_rentals&v=2-4', 'step=q_pay&v=zelle', 'step=setup_skipped']) + named('e2', A, 'ad-start', go) + named('e3', A, 'ad-start', one)
    + named('e4', A, 'ad-start', one) + named('e5', A, 'ad-start', one) + named('f1', A, 'questions-first', ['step=first_seen']) + named('f2', A, 'questions-first', ['step=first_seen'] + start)
    + visit('g1', A) + named('g2', B, 'made-up', ['step=first_seen']))
rep2 = r.build(rows2)
two = {(x['ad'], x['variant']): x for x in rep2['signup_by_ad']}
assert list(two) == [(A, ''), (A, 'ad-start'), (A, 'questions-first'), (B, '')], list(two)
assert [two[A, 'ad-start'][k] for k in keys] == [5, 1, 1, 5, 2, 2, 1, 0], two[A, 'ad-start']
assert two[A, 'ad-start']['stopped'] == {'step': 'the first screen (phone number), before starting a sign-up', 'lost': 3}
assert [two[A, 'questions-first'][k] for k in keys] == [2, 1, 1, 1, 0, 0, 0, 0] and two[A, 'questions-first']['stopped']['step'].startswith('the first question')
assert two[A, '']['people'] == 1 and two[B, '']['people'] == 1
# Asked after the account there, so its answers are the new accounts', not "asked first".
assert rep2['signup_answers']['q_rentals'] == {'2-4': 1} and rep2['answers']['q_rentals'] == {'1': 1}
text2 = r.summarize(rep2, 'x')
assert '    aaa-direct [ad-start: one screen, phone first]: people 5, answered question 1 1, answered question 2 1, reached the account step 5, started a sign-up 2 (phone 2), accounts created 2' in text2, text2
assert '    aaa-direct [questions-first]: people 2' in text2 and '    aaa-direct: people 1' in text2 and 'No start named: ' in text2 and 'No start named' not in text
# The one first screen for everybody (2026-12-28): Apple counted too, "See the app first", the phone asked later; a robot's taps are nobody's answers.
rows3 = (named('h1', A, 'first-screen', one + ['step=look_seen', 'step=signup_started&v=apple', 'signup=done', 'step=rental_added', 'step=verify_seen', 'step=verify_done', 'step=done', 'step=q_rentals&v=1'])
    + named('h2', A, 'first-screen', one + ['step=signup_started&v=email', 'signup=done', 'step=verify_seen', 'step=setup_skipped']) + named('h3', A, 'first-screen', one + ['step=link_sent']) + named('h4', A, 'first-screen', one) + named('h5', A, 'first-screen', one)
    + [hit('z', '15:08:00', 'step=q_rentals&v=5-10&variant=first-screen', ua='HeadlessChrome')])
rep3 = r.build(rows3)
new = rep3['signup_by_ad'][0]
assert (new['ad'], new['variant']) == (A, 'first-screen') and [new[k] for k in keys] == [5, 1, 0, 5, 2, 2, 1, 1], new
assert new['started_by'] == {'phone': 0, 'google': 0, 'apple': 1, 'email': 1} and (new['looked'], new['link'], new['asked_phone'], new['proved']) == (1, 1, 2, 1), new
assert new['stopped'] == {'step': 'the first screen, before starting a sign-up', 'lost': 3}, new
assert rep3['signup_answers']['q_rentals'] == {'1': 1} and rep3['answers']['q_rentals'] == {} and (rep3['setup']['verify_seen'], rep3['setup']['verify_done']) == (2, 1)
text3 = r.summarize(rep3, 'x')
assert 'aaa-direct [first-screen: what NOHM is, Google, Apple or a name and email]: people 5' in text3 and 'started a sign-up 2 (Apple 1, email 1)' in text3 and 'Saw the app first 1, asked for the link by email 1, asked for their phone later 2, confirmed it 1' in text3, text3
out2 = json.dumps(r.as_json(rep2, 'x'))
assert '"variant": "ad-start"' in out2 and 'e1' not in out2 and 'iPhone' not in out2
for private in ('a1', 'b9', 'example.com', 'iPhone'):
    assert private not in out and (private == 'iPhone' or private not in text), private

# Several days at once: each file's own rows, the shared hour once, and two files with one name asked for again.
D = dt.datetime(2026, 12, 1, tzinfo=dt.timezone.utc)
r.START_GAP = 0
asked, lock = [], threading.Lock()
def log_url(a, b):
    with lock:
        asked.append(a)
        same = len(asked) <= 3 and a.day in (1, 2)
    return 'https://x/' + ('same' if same else str(a.day)) + '?day=' + str(a.day)
def read_log(u):
    assert '/same' not in u, 'a shared file is never read'
    d = D.replace(day=int(u.split('=')[1]))
    return [{'date': str(x.date()), 'time': str(x.time())} for x in (d + dt.timedelta(hours=h) for h in range(25))]
r.log_url, r.read_log = log_url, read_log
rows = r.fetch_rows(D, D + dt.timedelta(days=2, hours=12))
assert [r.when(x) for x in rows] == [D + dt.timedelta(hours=h) for h in range(60)], len(rows)
print('ok')
`;
  assert.equal(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim(), 'ok');
});

test('nohm.app/start, the handout card’s page: four sign-ups, all marked as from the card, kept out of search', () => {
  const start = readFileSync(new URL('../../public/start/index.html', import.meta.url), 'utf8');
  for (const href of ['/join/landlord/?from=card', '/get/?from=card-home', '/pro/?from=card', '/join/renter/?from=card', '/get/?to=ios&amp;from=card', '/get/?to=android&amp;from=card']) {
    assert.ok(start.includes(`href="${href}"`), href);
  }
  assert.match(start, /<meta name="robots" content="noindex, follow" \/>/);
  assert.doesNotMatch(start, /rel="canonical"/);
  assert.match(start, /<script src="\/menu\.js" defer><\/script>/);
  assert.doesNotMatch(readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8'), /\/start\//);
  assert.match(report, /'\/start': 'Handout card page'/);
});

test('each Facebook ad the page knows has its picture, and its link name is plain', async () => {
  const { readFile, access } = await import('node:fs/promises');
  const page = await readFile(new URL('../../public/go/landlords/index.html', import.meta.url), 'utf8');
  const names = [...page.matchAll(/^\s{12}'([a-z0-9-]+)': \['Tired of /gm)].map((m) => m[1]);
  assert.ok(names.length >= 10, 'the ten ads');
  for (const n of names) await access(new URL(`../../public/go/landlords/img/ad/${n}.jpg`, import.meta.url));
  assert.match(page, /Save time\. Save money\. Keep every record in one place\./);
});
