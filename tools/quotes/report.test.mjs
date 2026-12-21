// node --test tools/quotes
// tools/ads/report.py counts /quotes/start's steps from the site's access
// logs (a HEAD to the page per step): how many, never who.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('report.py: the steps of Three Quotes on the web, counted and worded', () => {
  const py = `
import importlib.util
spec = importlib.util.spec_from_file_location('report', 'tools/ads/report.py')
r = importlib.util.module_from_spec(spec); spec.loader.exec_module(r)
n = 0
def row(stem, q='', m='GET', ip='1.2.3.4'):
    global n
    n += 1
    return {'cs-uri-stem': stem, 'cs-uri-query': q, 'cs-method': m, 'c-ip': ip, 'date': '2026-12-21', 'time': '16:%02d:%02d' % (n // 60, n % 60),
            r.UA_KEY: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari', r.REF_KEY: '-', 'sc-status': '200'}
rows = [row('/quotes/start/', 'utm_source\\\\=facebook')]
for step in ['job_set', 'account_done', 'address_set', 'no_coverage']:
    rows.append(row('/quotes/start/', 'step\\\\=%s&src\\\\=fb-quotes' % step, 'HEAD'))
rows.append(row('/quotes/start/', '', 'GET', '5.6.7.8'))
for step in ['job_set', 'account_done', 'address_set', 'request_sent']:
    rows.append(row('/quotes/start/', 'step\\\\=%s&src\\\\=web' % step, 'HEAD', '5.6.7.8'))
rows.append(row('/quotes/start/', 'step\\\\=job_set&src\\\\=web', 'HEAD', '9.9.9.9'))
rows.append(row('/quotes/start/', 'step\\\\=made_up&src\\\\=web', 'HEAD', '9.9.9.9'))
# A step of the landlord setup is not one of these.
rows.append(row('/join/landlord/', 'step\\\\=done&src\\\\=web', 'HEAD', '9.9.9.9'))
rep = r.build(rows)
assert dict(rep['quotes']) == {'job_set': 3, 'account_done': 2, 'address_set': 2, 'no_coverage': 1, 'request_sent': 1}, dict(rep['quotes'])
text = r.summarize(rep, 'test')
assert 'Three Quotes on the web: job and answers 3, account 2, home 2, request saved (a pro can quote it) 1, no pro in their area yet 1' in text, text
assert r.as_json(rep, 'test')['quotes'] == {'job_set': 3, 'account_done': 2, 'address_set': 2, 'request_sent': 1, 'no_coverage': 1}
# Counts only: no address, phone or name can be in a step's line.
assert '1.2.3.4' not in text and '5.6.7.8' not in text
print('ok')
`;
  assert.equal(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim(), 'ok');
});
