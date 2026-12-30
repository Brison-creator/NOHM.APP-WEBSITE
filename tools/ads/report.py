#!/usr/bin/env python3
"""Daily ad and campaign report from nohm.app's own access logs (Amplify).

    python3 tools/ads/report.py                 # yesterday, Central time
    python3 tools/ads/report.py --day 2026-10-26
    python3 tools/ads/report.py --hours 6       # the last 6 hours
    python3 tools/ads/report.py --since 2026-10-28   # every day since, added up
    python3 tools/ads/report.py --json          # the numbers, for a script

For each campaign page (the landlord ad page, the handyman page, /pro, /ig) it
counts real visitors, kept apart from Meta's link checkers and other robots,
and where they came from, their phones, how far they scrolled, which store
badge they tapped (the badges go through /get?to=...) and who reached the sign-up.
On the landlord page it also says how far down people got (each part of the
page, from public/go/landlords/track.js), which questions they opened, how long
they stayed, and how the hero test's two headlines are doing.
On the landlord sign-up page it says, for each ad (utm_content), how many people
came, how far they got (questions, account step, sign-up started, account made,
setup) and where most of them stopped, apart for each first screen that page has
had (`variant`).
No addresses or other identifiers are printed: visitors are counted, never named.

Needs the AWS CLI with amplify:GenerateAccessLogs on the NOHM.APP-WEBSITE app.
"""

import argparse
import collections
import csv
import datetime as dt
import io
import json
import re
import subprocess
import sys
import threading
import time
import urllib.parse as up
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

APP_ID = 'd2wr7hulekko6k'
DOMAIN = 'nohm.app'
REGION = 'us-east-1'
CT = ZoneInfo('America/Chicago')

# Campaign pages, by path (no trailing slash), and what to call them.
PAGES = {
    '/go/landlords': 'Landlord ad page',
    # The page that shows what a landlord gets when they sign up free, each
    # with the app's own screen (owner, 2026-12-23: "we need a hook"). It
    # counts itself with the landlord page's track.js.
    '/go/free': 'Landlord free page (what you get)',
    # The landlord demo (owner, 2026-11-20: "make it the screen for ads"): a
    # Flutter page, so its counts come from the page's own script
    # (tools/build-demo-web.sh in the app repo writes it): opened, tapped
    # something, seconds on screen, and the Get started hand-off to /get.
    '/demo': 'Landlord demo (See if you like it mode)',
    # The plain 2026-11-03 page, kept as the control in the 2026-11 page test
    # (owner, 2026-11-14): the same ads send half the people here.
    '/go/landlords/old': 'Landlord ad page, old version (page test control)',
    '/join/landlord': 'Landlord sign-up page',
    '/start': 'Handout card page',
    # The card pros hand homeowners (owner, 2026-11-10).
    '/home': 'Homeowner card page',
    '/pro/handyman': 'Handyman page',
    '/pro': 'Pro sign-up page',
    '/ig': 'Instagram link page',
}
# The landlord page's parts, top to bottom (data-seen in its HTML). Plain
# since 2026-11-03 (owner: "simple facts"): the top, the email form
# (back the same day: "how can we get the visitors info to follow up"),
# the facts, how to start. The old page's other parts (free, versus,
# screens, NOHMie, Autopilot, questions, Vent to us) are gone, and so is
# the headline test: the page sends v=s, which the test doesn't count.
PARTS = [
    ('hero', 'Top'), ('email', 'Email form'), ('facts', 'The facts'), ('start', 'How to start'),
]
# The long page (2026-11-13) has its own parts, top to bottom. Since
# 2026-12-22 (owner: lead with free, one button) the top is followed by a
# property manager beside NOHM and what is free / what rent collection adds.
PARTS_NEW = [
    ('hero', 'Top'), ('compare', 'Property manager or NOHM'), ('what', 'What you get'), ('proof', 'Proof'), ('catch', 'The catch'),
    ('start', 'How to start'), ('email', 'Email form'), ('faq', 'Questions'), ('ps', 'P.S.'),
]
# The landlord ad pages: the long page and the old one it is tested against.
# The free page's parts, top to bottom (data-seen in public/go/free/index.html).
PARTS_FREE = [
    ('hero', 'Top'), ('how', 'How is this free'), ('notices', 'Notices'), ('applications', 'Applications'), ('listings', 'Listings'),
    ('mid', 'Button after listings'), ('messages', 'Messages'), ('repairs', 'Repairs'), ('lease', 'Lease reader'),
    ('mid2', 'Button after lease reader'), ('laws', 'Landlord laws'), ('costs', 'What costs money'), ('end', 'Last button'),
]
LANDING = ('/go/landlords', '/go/landlords/old', '/demo', '/go/free')
PARTS_BY_PATH = {'/go/landlords': PARTS_NEW, '/go/landlords/old': PARTS, '/demo': [('hero', 'Opened'), ('played', 'Tapped something')], '/go/free': PARTS_FREE}
STAYS = (10, 30, 60, 120, 300)
# The hero test's rule (owner, 2026-10-27: "what you will change automatic"):
# a headline wins once each has been seen by this many people and it gets
# people to act (sign up, download, email) at least this many times as often.
TEST_MIN_PEOPLE = 100
TEST_MIN_LIFT = 1.5
TEST_MIN_ACTIONS = 8
BOT_WORDS = ('bot', 'crawler', 'spider', 'facebookexternalhit', 'meta-external', 'headless', 'curl', 'python', 'preview', 'scan')
UA_KEY = 'cs\\(User-Agent)'
REF_KEY = 'cs\\(Referer)'
FETCH_AT_ONCE = 8
START_GAP = 1.5  # seconds between two requests for a log file (fetch_rows)


def fetch_rows(start, end):
    # A day a request (Amplify refuses much longer ones). Each takes Amplify
    # 10 to 20 seconds to make, so a long range asks for several at once.
    spans, t = [], start
    while t < end:
        spans.append((t, min(t + dt.timedelta(days=1), end)))
        t += dt.timedelta(days=1)
    lock, last = threading.Lock(), [0.0]

    def ask(span):
        # Amplify names each file by the second it was asked for: two asked in
        # the same second are one file, with one day's rows for both. So they
        # are asked for START_GAP apart, and a shared name is asked for again.
        with lock:
            time.sleep(max(0, last[0] + START_GAP - time.monotonic()))
            last[0] = time.monotonic()
        return log_url(*span)

    with ThreadPoolExecutor(FETCH_AT_ONCE) as pool:
        urls = list(pool.map(ask, spans))
        names = collections.Counter(u.split('?')[0] for u in urls)
        for i, span in enumerate(spans):
            if names[urls[i].split('?')[0]] > 1:
                urls[i] = ask(span)
        days = list(pool.map(read_log, urls))
    # The files hold whole hours, past both ends of what was asked: only the
    # span's own rows, or the hour where two days meet is counted twice.
    return [r for (a, b), rows in zip(spans, days) for r in rows if a <= when(r) < b]


def log_url(start, end):
    out = subprocess.run(
        ['aws', 'amplify', 'generate-access-logs', '--app-id', APP_ID, '--domain-name', DOMAIN,
         '--start-time', str(int(start.timestamp())), '--end-time', str(int(end.timestamp())),
         '--region', REGION, '--output', 'json'],
        check=True, capture_output=True, text=True)
    return json.loads(out.stdout)['logUrl']


def read_log(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        text = r.read().decode('utf-8', 'replace')
    return list(csv.DictReader(io.StringIO(text)))


def when(r):
    return dt.datetime.fromisoformat(f"{r['date']}T{r['time']}").replace(tzinfo=dt.timezone.utc)


def agent(r):
    return up.unquote(up.unquote(r.get(UA_KEY, '')))


def query(r):
    # The logs escape '=' as '\=' (seen\=hero&v\=b): the backslashes go first.
    return parse_query(r.get('cs-uri-query', ''))


def parse_query(s):
    return dict(up.parse_qsl(up.unquote(s or '').replace('\\', '').replace('&amp;', '&')))


def page_of(stem):
    s = stem[:-len('index.html')] if stem.endswith('index.html') else stem
    s = s.rstrip('/') or '/'
    return s if s in PAGES else None


def is_doc(r):
    # A HEAD to a page is one of its counts (a beacon), not a visit.
    if r.get('cs-method') == 'HEAD':
        return False
    last = r['cs-uri-stem'].rsplit('/', 1)[-1]
    return '.' not in last or last.endswith('.html')


def beacons(reqs, path):
    """A visitor's counts on a page: parts seen, questions opened, longest stay, test version, email sent."""
    seen, faq, stay, v, lead = set(), set(), 0, '', False
    for r in reqs:
        if r.get('cs-method') != 'HEAD' or page_of(r['cs-uri-stem']) != path:
            continue
        q = query(r)
        if q.get('seen'):
            seen.add(q['seen'])
        if q.get('faq'):
            faq.add(q['faq'])
        if q.get('stay', '').isdigit():
            stay = max(stay, int(q['stay']))
        if q.get('v') in ('a', 'b'):
            v = q['v']
        if q.get('lead') == 'sent':
            lead = True
    return seen, faq, stay, v, lead


def device(ua):
    if 'iPhone' in ua or 'iPod' in ua:
        d = 'iPhone'
    elif 'iPad' in ua:
        d = 'iPad'
    elif 'Android' in ua:
        d = 'Android'
    else:
        d = 'Computer'
    return d


def app_of(ua):
    if 'Instagram' in ua:
        return 'Instagram app'
    if 'FBAN' in ua or 'FBAV' in ua or 'FB_IAB' in ua:
        return 'Facebook app'
    return 'browser'


def source(q, ua, ref):
    if q.get('utm_source'):
        s = q['utm_source'].lower()
        return {'fb': 'facebook', 'ig': 'instagram'}.get(s, s)
    if 'fbclid' in q:
        return 'instagram' if 'Instagram' in ua else 'facebook'
    if q.get('from'):
        return q['from']
    host = up.urlparse(up.unquote(ref)).netloc if ref and ref != '-' else ''
    for site in ('facebook', 'instagram', 'google', 'bing', 'reddit', 'nextdoor'):
        if site in host:
            return site
    if host and not host.endswith('nohm.app'):
        return host
    return 'direct'


def robot_agent(ua):
    return any(w in ua.lower() for w in BOT_WORDS)


def ad_tag(q):
    """The ad's name in a query (utm_content), only when it is a plain link name (public/join/lib/landlord.js adTag)."""
    ad = q.get('utm_content', '')
    return ad if re.fullmatch(r'[A-Za-z0-9_.-]{1,60}', ad) else ''


def ad_of(r):
    """The ad a request belongs to: its own tag, else the tag in the address of the page it came from."""
    return ad_tag(query(r)) or ad_tag(parse_query(up.unquote(r.get(REF_KEY, '') or '').partition('?')[2]))


def marks_of(r):
    """What one count (a HEAD to the sign-up page) says the visitor did."""
    q = query(r)
    step, v = q.get('step'), q.get('v')
    if step in QUESTION_STEPS:
        return {step} if v in QUESTION_STEPS[step][2] else set()
    if step == 'signup_started':
        return {'start_' + v} if v in SIGNUP_METHODS else set()
    if step in ('first_seen', 'account_seen', 'look_seen', 'verify_seen', 'verify_done', 'setup_skipped', 'done', 'link_sent'):
        return {step}
    return {'signup'} if q.get('signup') == 'done' else set()


def variant_of(q):
    """Which start of the sign-up page a count says its visitor got (public/join/lib/landlord.js startVariant), or ''."""
    return q.get('variant') if q.get('variant') in VARIANTS else ''


def signup_by_ad(by_visitor):
    """The sign-up page, ad by ad: how many people came and how far they got. Counts only.

    A count carries its ad's tag since the page's 2026-12-25 change; before it,
    the ad is the one in the address of the visitor's own visit. Someone who
    came from two ads is one person under each. A count whose visit isn't here
    (the phone changed networks, or the visit was before these hours) still
    counts under its ad, without adding a person.

    Each ad has a row for each start its people got (the counts' `variant`),
    so the first screens it has had are compared step by step.
    A visit whose counts name no start is a row of its own: from before the
    test, or gone before the page's first screen showed.
    """
    ads = collections.defaultdict(list)
    for (_, ua), reqs in by_visitor.items():
        if robot_agent(ua):
            continue
        mine = [r for r in reqs if page_of(r['cs-uri-stem']) == '/join/landlord']
        docs = [r for r in mine if is_doc(r) and r['sc-status'] in ('200', '304')]
        counts = [r for r in mine if r.get('cs-method') == 'HEAD']
        if not docs and not counts:
            continue
        person = False
        if docs:
            t0 = when(docs[0])
            person = any(not is_doc(r) and t0 <= when(r) <= t0 + dt.timedelta(seconds=60) for r in reqs)
        # No tag of its own: the ad last seen, else the first one seen after.
        ad = next((x for x in map(ad_of, mine) if x), '')
        people, marks = set(), collections.defaultdict(set)
        for r in mine:
            ad = ad_of(r) or ad
            if r.get('cs-method') == 'HEAD':
                marks[ad, variant_of(query(r))] |= marks_of(r)
            elif person and is_doc(r) and r['sc-status'] in ('200', '304'):
                people.add(ad)
        people = {(x, v) for x in people for v in ([v for y, v in marks if y == x and v] or [''])}
        for k in people | {k for k, m in marks.items() if m}:
            ads[k].append((k in people, marks[k]))

    out = []
    for (ad, variant), units in ads.items():
        n = lambda *names: sum(1 for _, m in units if m & set(names))
        starts = {k: n('start_' + k) for k in SIGNUP_METHODS}
        start_marks = {'start_' + k for k in SIGNUP_METHODS}
        # The second question's tap opens the account step, so visits from
        # before 'account_seen' was counted are known by it. A new account went
        # through both too, unless its earlier counts are under another visit.
        reached = lambda p, m: m & {'account_seen', 'q_pay'} or p and m & (start_marks | {'signup'})
        row = {
            'ad': ad, 'variant': variant, 'people': sum(1 for p, _ in units if p),
            'answered_1': n('q_rentals'), 'answered_2': n('q_pay'), 'account_step': sum(1 for p, m in units if reached(p, m)),
            'started': sum(1 for p, m in units if m & start_marks or p and 'signup' in m), 'started_by': starts,
            'accounts': n('signup'), 'looked': n('look_seen'), 'link': n('link_sent'), 'asked_phone': n('verify_seen'), 'proved': n('verify_done'),
            'skipped_setup': sum(1 for _, m in units if 'setup_skipped' in m and 'done' not in m),
            'finished_setup': n('done'),
            # Got to the account step on the page from before it counted
            # sign-ups started and "Skip for now".
            'before_start_counts': sum(1 for p, m in units if reached(p, m) and not m & (start_marks | {'account_seen'})),
        }
        row['stopped'] = where_stopped(row)
        out.append(row)
    total = collections.Counter()
    for x in out:
        total[x['ad']] += x['people']
    return sorted(out, key=lambda x: (not x['ad'], -total[x['ad']], x['ad'], x['variant']))


def where_stopped(row):
    """The step that lost the most people, {'step', 'lost'}, or None when none did."""
    steps = [('people', 'the first question (how many rentals)'), ('answered_1', 'the second question (how tenants pay)'),
             ('answered_2', 'getting to the account step'), ('account_step', 'the account step, before starting a sign-up'),
             ('started', 'the sign-up itself, started but not finished'), ('accounts', 'the setup after the account'), ('finished_setup', '')]
    if row.get('variant') == 'ad-start':  # the first screen is the sign-up; the questions come after the account, and can be skipped
        steps = [('people', 'before the first screen showed'), ('account_step', 'the first screen (phone number), before starting a sign-up'),
                 ('started', 'the sign-up itself, started but not finished'), ('accounts', 'the questions and setup after the account'), ('finished_setup', '')]
    elif row.get('variant') == 'first-screen':  # what NOHM is and the sign-up, one screen; the questions are on the last one
        steps = [('people', 'before the first screen showed'), ('account_step', 'the first screen, before starting a sign-up'),
                 ('started', 'the sign-up itself, started but not finished'), ('accounts', 'the setup after the account'), ('finished_setup', '')]
    elif row['before_start_counts']:  # starting wasn't counted for all of them: don't guess which side
        steps[3:5] = [('account_step', 'the account step, before an account was made')]
    drops = [(row[a] - row[b], words) for (a, words), (b, _) in zip(steps, steps[1:])]
    lost, words = max(drops, key=lambda d: d[0])
    return {'step': words, 'lost': lost} if lost > 0 else None


def by_ad_lines(rows):
    if not rows:
        return []
    lines = ['  By ad:']
    for x in rows:
        by = ', '.join(f'{SIGNUP_METHODS[k]} {n}' for k, n in x['started_by'].items() if n)
        old = x['before_start_counts']
        started = f"started a sign-up {x['started']}" + (f' ({by})' if by else '') + (f' [not counted yet for {old}]' if old else '')
        lines.append(f"    {x['ad'] or '(no ad tag)'}{VARIANTS.get(x['variant'], '')}: people {x['people']}, answered question 1 {x['answered_1']}, answered question 2 {x['answered_2']}, "
                     f"reached the account step {x['account_step']}, {started}, accounts created {x['accounts']}, "
                     f"skipped setup {x['skipped_setup']}, finished setup {x['finished_setup']}")
        if x['variant'] == 'first-screen':
            lines.append(f"      Saw the app first {x['looked']}, asked for the link by email {x['link']}, asked for their phone later {x['asked_phone']}, confirmed it {x['proved']}")
        s = x['stopped']
        lines.append('      Where they stopped: ' + (f"{s['step']} ({s['lost']} left there)" if s else 'no step lost anyone'))
    if any(x['variant'] for x in rows) and any(not x['variant'] for x in rows):
        lines.append('    No start named: visits from before the test, or gone before the first screen showed.')
    if any(x['before_start_counts'] for x in rows):
        lines.append('    "Not counted yet": visits from before the page counted sign-ups started and "Skip for now".')
    return lines


def build(rows):
    by_visitor = collections.defaultdict(list)
    for r in rows:
        by_visitor[(r['c-ip'], agent(r))].append(r)
    for reqs in by_visitor.values():
        reqs.sort(key=when)

    report = {'signup_by_ad': signup_by_ad(by_visitor)}
    for path, name in PAGES.items():
        visits = []
        for key, reqs in by_visitor.items():
            ua = key[1]
            docs = [r for r in reqs if is_doc(r) and page_of(r['cs-uri-stem']) == path and r['sc-status'] in ('200', '304')]
            if not docs:
                continue
            first = docs[0]
            t0 = when(first)
            after = [r for r in reqs if t0 <= when(r) <= t0 + dt.timedelta(minutes=45)]
            assets = [r for r in after if not is_doc(r) and when(r) <= t0 + dt.timedelta(seconds=60)]
            robot = robot_agent(ua) or not assets
            stems = ' '.join(r['cs-uri-stem'] for r in after)
            taps = collections.Counter()
            for r in after:
                if r['cs-uri-stem'].rstrip('/') == '/get':
                    q = query(r)
                    taps[q.get('to', 'phone picks')] += 1
            other = []
            for r in after:
                p = r['cs-uri-stem']
                if is_doc(r) and r['sc-status'] in ('200', '304') and page_of(p) != path and not p.startswith('/get'):
                    other.append(p.rstrip('/') or '/')
            q = query(first)
            seen, faq, stay, v, lead = beacons(after, path)
            visits.append({
                'robot': robot,
                'source': source(q, ua, first.get(REF_KEY, '')),
                'from': q.get('from', ''),
                'ad': q.get('utm_content', ''),
                'device': device(ua),
                'app': app_of(ua),
                'when': t0.astimezone(CT),
                'scrolled': 'lp-tenant-phone' in stems if path in LANDING else None,
                'taps': taps,
                'other': list(dict.fromkeys(other)),
                'applied': any(r['cs-uri-stem'].startswith('/join') and query(r).get('from') == 'pro' for r in after),
                'signup_opened': any(is_doc(r) and page_of(r['cs-uri-stem']) == '/join/landlord' for r in after) if path != '/join/landlord' else None,
                'seen': seen,
                'faq': faq,
                'stay': stay,
                'v': v,
                'lead': lead,
            })
        report[path] = visits
    # The landlord page's email form says "sent" with a HEAD to the page
    # (public/go/landlords/email.js): counted, never named.
    report['leads'] = collections.Counter(
        query(r).get('src', 'unknown') for r in rows
        if r.get('cs-method') == 'HEAD' and page_of(r['cs-uri-stem']) in LANDING and query(r).get('lead') == 'sent')
    # A new landlord account from /join/landlord (public/join/ui/landlord-screens.js).
    report['signups'] = collections.Counter(
        query(r).get('src', 'unknown') for r in rows
        if r.get('cs-method') == 'HEAD' and page_of(r['cs-uri-stem']) == '/join/landlord' and query(r).get('signup') == 'done')
    # How far new landlords get in the web setup after the account
    # (public/join/lib/landlord.js COUNTED_STEPS): a count per step, never who.
    report['setup'] = collections.Counter(
        query(r).get('step') for r in rows
        if r.get('cs-method') == 'HEAD' and page_of(r['cs-uri-stem']) == '/join/landlord' and query(r).get('step') in SETUP_STEPS)
    # The two tap questions (owner, 2026-12-22;
    # public/join/lib/landlord.js QUESTIONS): what was tapped (?step=q_rentals&v=2-4),
    # and again on each new account (?signup=done&qr=2-4&qp=zelle). Counts, never who.
    report['answers'] = {step: collections.Counter() for step in QUESTION_STEPS}
    report['signup_answers'] = {step: collections.Counter() for step in QUESTION_STEPS}
    for r in rows:
        if r.get('cs-method') != 'HEAD' or page_of(r['cs-uri-stem']) != '/join/landlord' or robot_agent(agent(r)):
            continue
        q = query(r)
        for step, (param, _, values) in QUESTION_STEPS.items():
            if q.get('step') == step and q.get('v') in values:
                # On these two only new accounts are asked, after the account.
                report['signup_answers' if variant_of(q) in ('ad-start', 'first-screen') else 'answers'][step][q['v']] += 1
            if q.get('signup') == 'done' and q.get(param) in values:
                report['signup_answers'][step][q[param]] += 1
    return report


def acted(v):
    """Did this landlord-page visitor do something: open the sign-up, tap a download, or leave their email."""
    return bool(v['signup_opened'] or v['taps'] or v['lead'])


def hero_test(visits):
    """Each headline: people, how many acted; and the winner by the rule above, or None."""
    people = [v for v in visits if not v['robot'] and v['v']]
    out = {}
    for k in ('a', 'b'):
        mine = [v for v in people if v['v'] == k]
        out[k] = {'people': len(mine), 'acted': sum(1 for v in mine if acted(v))}
    a, b = out['a'], out['b']
    winner = None
    if a['people'] >= TEST_MIN_PEOPLE and b['people'] >= TEST_MIN_PEOPLE:
        ra, rb = a['acted'] / a['people'], b['acted'] / b['people']
        for k, mine, other, n in (('a', ra, rb, a['acted']), ('b', rb, ra, b['acted'])):
            if n >= TEST_MIN_ACTIONS and mine >= other * TEST_MIN_LIFT and mine > other:
                winner = k
    out['winner'] = winner
    return out


# The web setup's steps, in order (public/join/lib/landlord.js COUNTED_STEPS).
SETUP_STEPS = ('cell_seen', 'cell_done', 'rental_added', 'rent_set', 'verify_seen', 'verify_done', 'details_set', 'offer_seen', 'offer_started', 'done')
SETUP_WORDS = {'cell_seen': 'asked for their cell', 'cell_done': 'gave it', 'rental_added': 'rental added', 'rent_set': 'rent set', 'verify_seen': 'asked to confirm their phone', 'verify_done': 'confirmed it', 'details_set': 'details', 'offer_seen': 'saw the free month', 'offer_started': 'started it', 'done': 'reached the end'}
# The two tap questions (before the account until 2026-12-28, on the last screen since), in order: the step's name in the
# logs, its name on a new account's count, what the line says, and the
# answers the tiles offer (public/join/lib/landlord.js QUESTIONS).
QUESTION_STEPS = {
    'q_rentals': ('qr', 'how many rentals', ('1', '2-4', '5-10', '10plus', 'none')),
    'q_pay': ('qp', 'how tenants pay now', ('cash', 'zelle', 'app', 'none')),
}
# The sign-up page's starts, as the by-ad lines name them: the one everybody gets (public/join/lib/landlord.js VARIANT) and the two before it.
VARIANTS = {'first-screen': ' [first-screen: what NOHM is, Google, Apple or a name and email]', 'ad-start': ' [ad-start: one screen, phone first]', 'questions-first': ' [questions-first]'}
# The ways to start a sign-up (public/join/lib/landlord.js SIGNUP_METHODS).
SIGNUP_METHODS = {'phone': 'phone', 'google': 'Google', 'apple': 'Apple', 'email': 'email'}
ANSWER_WORDS = {
    'q_rentals': {'1': '1', '2-4': '2–4', '5-10': '5–10', '10plus': 'more than 10', 'none': 'none yet'},
    'q_pay': {'cash': 'cash or check', 'zelle': 'Zelle, Venmo or Cash App', 'app': 'another app', 'none': 'no tenant yet'},
}


def answer_lines(counts, lead):
    """One line a question: "  Web setup, asked first: how many rentals: 1 ×3, 2–4 ×5"."""
    lines = []
    for step, (_, words, values) in QUESTION_STEPS.items():
        got = (counts or {}).get(step) or {}
        if sum(got.values()):
            lines.append(f'  {lead} {words}: ' + ', '.join(f'{ANSWER_WORDS[step][v]} ×{got[v]}' for v in values if got.get(v)))
    return lines


def summarize(report, label):
    lines = [f'NOHM ad report, {label}']
    leads = report.get('leads') or collections.Counter()
    signups = report.get('signups') or collections.Counter()
    for path, visits in report.items():
        if path not in PAGES:
            continue
        people = [v for v in visits if not v['robot']]
        robots = len(visits) - len(people)
        if not visits:
            continue
        name = PAGES[path]
        lines.append('')
        who = '1 person' if len(people) == 1 else f'{len(people)} people'
        lines.append(f'{name} (nohm.app{path}): {who}' + (f', {robots} robot checks left out' if robots else ''))
        if not people:
            continue
        src = collections.Counter(v['source'] for v in people)
        lines.append('  From: ' + ', '.join(f'{k} {n}' for k, n in src.most_common()))
        dev = collections.Counter(v['device'] for v in people)
        lines.append('  Phones: ' + ', '.join(f'{k} {n}' for k, n in dev.most_common()))
        # Scrolled: what track.js counts (a part past the top seen). Before it
        # ran, the lower phone picture loading stood in, but phones fetch it
        # without anyone scrolling, so it is only shown for those days.
        if path in LANDING and not any(v['seen'] for v in people):
            lines.append(f"  Lower pictures loaded (not a sure sign of scrolling): {sum(1 for v in people if v['scrolled'])} of {len(people)}")
        taps = collections.Counter()
        for v in people:
            taps.update(v['taps'])
        tappers = sum(1 for v in people if v['taps'])
        if path in LANDING:
            names = {'ios': 'App Store', 'android': 'Google Play', 'business': 'computer sign-in'}
            lines.append(f'  Tapped download: {tappers} of {len(people)}' + (' (' + ', '.join(f'{names.get(k, k)} {n}' for k, n in taps.items()) + ')' if taps else ''))
            if path != '/demo':
                lines.append(f"  Opened sign up: {sum(1 for v in people if v['signup_opened'])} of {len(people)}")
                # Which ad they tapped (the ad link's utm_content): people, and how many opened sign up.
                by_ad = collections.Counter(v['ad'] for v in people if v.get('ad'))
                if by_ad:
                    opened = collections.Counter(v['ad'] for v in people if v.get('ad') and v['signup_opened'])
                    lines.append('  By ad: ' + ', '.join(f'{k} {n} ({opened[k]} opened sign up)' for k, n in by_ad.most_common()))
                if path != '/go/free':  # no email form on the free page
                    lines.append(f"  Left their email: {sum(leads.values())}" + (' (' + ', '.join(f'{k} {n}' for k, n in leads.items()) + ')' if leads else '') + ' (each one is in the admin@nohm.app inbox)')
            counted = [v for v in people if v['seen']]
            if counted:
                got = [(name, sum(1 for v in counted if key in v['seen'])) for key, name in PARTS_BY_PATH[path]]
                lines.append(f"  Scrolled past the top: {sum(1 for v in counted if v['seen'] - {'hero'})} of {len(counted)} counted")
                lines.append(f"  Looked 10 seconds or more: {sum(1 for v in counted if v['stay'] >= 10)} of {len(counted)}")
                lines.append(f'  How far down: ' + ', '.join(f'{name} {n}' for name, n in got))
                drops = [(got[i][1] - got[i + 1][1], got[i][0], got[i + 1][0]) for i in range(len(got) - 1)]
                drop = max(drops)
                if drop[0] > 0:
                    lines.append(f'  Most people left between {drop[1]} and {drop[2]} ({drop[0]} of them)')
                lines.append('  Stayed: ' + ', '.join(f"{s // 60}m+ {sum(1 for v in counted if v['stay'] >= s)}" if s >= 60 else f"{s}s+ {sum(1 for v in counted if v['stay'] >= s)}" for s in STAYS))
                faq = collections.Counter(q for v in counted for q in v['faq'])
                if faq:
                    lines.append('  Questions opened: ' + ', '.join(f'{k} {n}' for k, n in faq.most_common()))
                # The headline test ended on 2026-11-03 (the plain page has
                # no A or B): shown only for visits from before then.
                t = hero_test(visits)
                if t['a']['people'] or t['b']['people']:
                    lines.append(f"  Headline test (ended 2026-11-03): A (finally in your area) {t['a']['acted']} of {t['a']['people']} acted, B (rent in, repairs handled) {t['b']['acted']} of {t['b']['people']}")
        if path == '/join/landlord':
            lines.append(f"  New landlord accounts: {sum(signups.values())}" + (' (' + ', '.join(f'{k} {n}' for k, n in signups.items()) + ')' if signups else ''))
            lines += answer_lines(report.get('answers'), 'Web setup, asked first,')
            lines += answer_lines(report.get('signup_answers'), 'Web setup, the new accounts said,')
            setup = report.get('setup') or collections.Counter()
            if setup:
                lines.append('  Web setup: ' + ', '.join(f'{SETUP_WORDS[k]} {setup[k]}' for k in SETUP_STEPS))
            lines += by_ad_lines(report.get('signup_by_ad'))
        if path.startswith('/pro'):
            lines.append(f"  Sent the pro form (went on to sign-up): {sum(1 for v in people if v['applied'])}")
        went = collections.Counter(p for v in people for p in v['other'] if not p.startswith('/join'))
        if went:
            lines.append('  Also opened: ' + ', '.join(f'{k} {n}' for k, n in went.most_common(5)))
        hours = collections.Counter(v['when'].strftime('%-I %p') for v in people)
        lines.append('  Busiest hour: ' + ', '.join(f'{k} ({n})' for k, n in hours.most_common(2)))
    if len(lines) == 1:
        lines.append('No visits to the campaign pages.')
    return '\n'.join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--day', help='a Central-time day, YYYY-MM-DD (default: yesterday)')
    ap.add_argument('--hours', type=int, help='the last N hours instead of a day')
    ap.add_argument('--since', help='every day from this Central-time day, YYYY-MM-DD, to now')
    ap.add_argument('--json', action='store_true', help='print the counts as JSON (no visitor detail)')
    a = ap.parse_args()
    now = dt.datetime.now(dt.timezone.utc)
    if a.since:
        start = dt.datetime.combine(dt.date.fromisoformat(a.since), dt.time(0), CT).astimezone(dt.timezone.utc)
        end = now
        label = f'since {dt.date.fromisoformat(a.since).strftime("%a %b %-d")}'
    elif a.hours:
        start, end = now - dt.timedelta(hours=a.hours), now
        label = f'the last {a.hours} hours'
    else:
        day = dt.date.fromisoformat(a.day) if a.day else (now.astimezone(CT) - dt.timedelta(days=1)).date()
        start = dt.datetime.combine(day, dt.time(0), CT).astimezone(dt.timezone.utc)
        end = min(start + dt.timedelta(days=1), now)
        label = day.strftime('%a %b %-d')
    rows = fetch_rows(start, end)
    report = build(rows)
    if a.json:
        print(json.dumps(as_json(report, label), indent=2))
    else:
        print(summarize(report, label))


def as_json(report, label):
    """The counts only: what the morning task reads to decide the hero test."""
    out = {'label': label, 'leads': dict(report['leads']), 'signups': dict(report['signups']), 'setup': {k: report.get('setup', collections.Counter())[k] for k in SETUP_STEPS},
           'answers': {step: dict(c) for step, c in (report.get('answers') or {}).items()},
           'signup_answers': {step: dict(c) for step, c in (report.get('signup_answers') or {}).items()},
           'signup_by_ad': report.get('signup_by_ad') or [], 'pages': {}}
    for path in PAGES:
        people = [v for v in report[path] if not v['robot']]
        out['pages'][path] = {'people': len(people), 'robots': len(report[path]) - len(people),
                              'acted': sum(1 for v in people if acted(v)) if path in LANDING else None}
    out['hero_test'] = hero_test(report['/go/landlords'])
    return out


if __name__ == '__main__':
    sys.exit(main())
