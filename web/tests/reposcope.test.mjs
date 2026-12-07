import assert from 'node:assert/strict';
import test from 'node:test';
import { activityBuckets, averageHours, defaultSettings, demoReport, inspectTree, parseInput, safeUrl, scoreReport, settingsFromStorage, weeklyToDays } from '../dist/model.mjs';
import { createClient, GitHubError } from '../dist/github.mjs';

const now = Date.parse('2026-12-01T10:00:00Z');
const day = 86_400_000;
const date = value => new Date(value).toISOString();
const reportFor = () => demoReport(now);

test('repository and public profile inputs', () => {
  assert.deepEqual(parseInput('https://github.com/octocat/Hello-World.git?foo=bar'), { user: 'octocat', repo: 'Hello-World' });
  assert.deepEqual(parseInput('Octo/.github'), { user: 'Octo', repo: '.github' });
  assert.deepEqual(parseInput('HTTPS://github.com/octocat/?tab=repositories'), { user: 'octocat' });
});

test('rejects empty, misleading and out-of-scope URLs', () => {
  for (const input of ['', 'https://github.com.example.com/a/b', 'https://github.com/a/b/issues', 'owner/..', 'owner/%2F', 'https://github.com@elsewhere.com/a/b']) {
    assert.equal(parseInput(input), null, input);
  }
});

test('the demo has distinct periods and no window double counts', () => {
  const report = reportFor();
  const totals = [30, 90, 365].map(period => activityBuckets(report.activity, period, now).total);
  assert.ok(totals[0] > 0 && totals[0] < totals[1] && totals[1] < totals[2]);
  assert.equal(totals[2], report.activity.reduce((total, sample) => total + sample.count, 0));
  assert.equal(activityBuckets(report.activity, 15, now), null);
});

test('period windows exclude future samples and include the first day', () => {
  const start = Date.parse('2026-12-01T00:00:00Z');
  const data = activityBuckets([
    { time: start - 30 * day, count: 100 }, { time: start - 29 * day, count: 3 },
    { time: start, count: 7 }, { time: start + day, count: 500 }
  ], 30, now);
  assert.equal(data.total, 10);
  assert.equal(data.buckets.length, 5);
});

test('regression: year periods have like-sized intervals so the last point cannot be a one-day tail', () => {
  const end = Date.parse('2026-12-01T00:00:00Z');
  const result = activityBuckets(Array.from({ length: 365 }, (_, index) => ({ time: end - index * day, count: 1 })), 365, now);
  const lengths = result.buckets.map(bucket => bucket.count);
  assert.equal(result.total, 365);
  assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 1);
});

test('profiles recalculate the same report; missing security data stays unknown', () => {
  const report = reportFor();
  assert.equal(scoreReport(report, defaultSettings('open'), now).value, 90);
  assert.equal(scoreReport(report, defaultSettings('study'), now).value, 100);
  report.alerts = null;
  const score = scoreReport(report, defaultSettings(), now);
  assert.equal(score.value, 100);
  assert.equal(score.coverage, 90);
  assert.equal(score.available, score.rows.length - 1);
  assert.equal(score.rows.find(rule => rule.key === 'alerts').points, null);
});

test('a report without any measurable criteria has no score', () => {
  const settings = defaultSettings();
  for (const [key, rule] of Object.entries(settings.rules)) rule.enabled = key === 'alerts';
  const report = reportFor();
  report.alerts = null;
  assert.equal(scoreReport(report, settings, now).value, null);
});

test('an unfinished page cannot be used to fail a cardinality criterion', () => {
  const report = reportFor();
  report.people.next = '/repositories/1/contributors?page=2';
  const settings = defaultSettings();
  settings.rules.people.target = 9;
  assert.equal(scoreReport(report, settings, now).rows.find(rule => rule.key === 'people').actual, null);
  report.people.items.push({ login: 'ninth' });
  const people = scoreReport(report, settings, now).rows.find(rule => rule.key === 'people');
  assert.equal(people.points, 10);
  assert.equal(people.lowerBound, true);
});

test('invalid saved settings recover and valid settings survive reload', () => {
  assert.deepEqual(settingsFromStorage('{'), defaultSettings());
  assert.deepEqual(settingsFromStorage('{"profile":"toString"}'), defaultSettings());
  const custom = defaultSettings('work');
  custom.rules.commits.target = 70;
  assert.deepEqual(settingsFromStorage(JSON.stringify(custom)), custom);
  Object.values(custom.rules).forEach(rule => { rule.weight = 0; });
  assert.deepEqual(settingsFromStorage(JSON.stringify(custom)), defaultSettings('work'));
});

test('tree checks distinguish positive, absent and inaccessible files', () => {
  const tree = { truncated: true, tree: [{ path: 'src/panel.test.ts' }] };
  assert.equal(inspectTree(tree, null, null).tests, true);
  assert.equal(inspectTree(tree, null, null).actions, null);
  assert.equal(inspectTree({ tree: [] }, null, null).actions, false);
  assert.equal(inspectTree(null, null, { name: 'MIT' }).license, true);
  assert.equal(inspectTree({ tree: [{ path: 'docs/README.md' }] }, '', null).docs, true);
});

test('bad timestamps and bad week payloads are ignored', () => {
  assert.equal(averageHours([{ created_at: date(now), merged_at: date(now + day) }, null], 'merged_at'), 24);
  assert.equal(weeklyToDays([{}]), null);
  assert.equal(weeklyToDays([{ week: 0, days: [1, '3', 0] }]).length, 2);
});

test('markdown links accept HTTPS and deny active content schemes', () => {
  assert.equal(safeUrl('docs/guide.md', 'https://github.com/o/r/blob/main/'), 'https://github.com/o/r/blob/main/docs/guide.md');
  for (const invalid of ['javascript:alert(1)', 'data:text/plain,value', 'https://x@y.com/a', 'https://example.com/a' + String.fromCharCode(1) + 'b', '']) {
    assert.equal(safeUrl(invalid), null, invalid);
  }
});

const response = (data, status = 200, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: new Headers(headers),
  json: async () => data, text: async () => String(data)
});

test('GitHub API maps a real-shaped report without counting PRs as issues', async () => {
  const paths = [];
  let statisticsAttempts = 0;
  const prefix = 'https://api.github.com/repos/octocat/Hello-World';
  const fetcher = async (url, options) => {
    assert.equal(options.credentials, 'omit');
    paths.push(url);
    const path = url.replace(prefix, '');
    if (path === '') return response({ full_name: 'octocat/Hello-World', default_branch: 'main', html_url: 'https://github.com/octocat/Hello-World', stargazers_count: 7 });
    if (path.startsWith('/stats/')) return ++statisticsAttempts === 1 ? response(null, 202) : response([{ week: now / 1000, days: [3] }]);
    if (path === '/readme') return response('# Hello World');
    if (path.startsWith('/git/trees/')) return response({ tree: [{ path: 'test/setup.js' }] });
    if (path.startsWith('/branches/')) return response({ protected: false });
    if (path.startsWith('/languages')) return response({ JavaScript: 20 });
    if (path.startsWith('/commits?')) return response([{ commit: { committer: { date: date(now) } } }]);
    if (path.startsWith('/issues?state=open')) return response([null, { number: 1 }, { number: 2, pull_request: {} }]);
    if (path.startsWith('/pulls?state=closed')) return response([{ created_at: date(now - day), merged_at: date(now) }]);
    if (path.startsWith('/contributors')) return response([{ login: 'octocat' }], 200, { link: '<https://api.github.com/repositories/1/contributors?page=2>; rel="next"' });
    if (path.startsWith('/dependabot/')) return response({}, 403);
    return response(null, 404);
  };
  const report = await createClient(fetcher, 0).analyze({ user: 'octocat', repo: 'Hello-World' }, new AbortController().signal);
  assert.equal(report.demo, false);
  assert.equal(report.issues.items.length, 1);
  assert.equal(report.openIssues, 1);
  assert.equal(report.checks.tests, true);
  assert.equal(report.checks.branch, false);
  assert.equal(report.alerts, null);
  assert.equal(report.averagePull, 24);
  assert.equal(statisticsAttempts, 2);
  assert.ok(paths.some(path => path.includes('/search/issues?')));
  assert.equal(report.people.next, '/repositories/1/contributors?page=2');
});

test('profile pagination uses only the GitHub API origin', async () => {
  const fetcher = async () => response([{ full_name: 'octocat/Hello-World' }], 200, { link: '<https://other.invalid/repos?page=2>; rel="next"' });
  const result = await createClient(fetcher).repositories('octocat');
  assert.equal(result.items.length, 1);
  assert.equal(result.next, null);
});

test('404 and rate limiting remain visible for the main request', async () => {
  const target = { user: 'name', repo: 'repo' };
  const missing = createClient(async () => response({}, 404));
  const limited = createClient(async () => response({}, 403, { 'x-ratelimit-remaining': '0' }));
  await assert.rejects(missing.analyze(target), error => error instanceof GitHubError && error.status === 404);
  await assert.rejects(limited.analyze(target), error => error.status === 429);
});

test('an aborted request cannot return a successful partial result', async () => {
  const abort = new AbortController();
  const client = createClient(async () => {
    abort.abort();
    return response({ full_name: 'a/b' });
  });
  await assert.rejects(client.analyze({ user: 'a', repo: 'b' }, abort.signal), { name: 'AbortError' });
});

test('repeating a profile request reuses the response inside the cache window', async () => {
  let requests = 0;
  const client = createClient(async () => {
    requests++;
    return response([{ full_name: 'a/b' }]);
  });
  assert.deepEqual(await client.repositories('a'), await client.repositories('a'));
  assert.equal(requests, 1);
});

test('a limited optional endpoint keeps available metrics and marks the report incomplete', async () => {
  const prefix = 'https://api.github.com/repos/a/b';
  const client = createClient(async url => {
    if (url === prefix) return response({ full_name: 'a/b', stargazers_count: 5, default_branch: 'main' });
    if (url === prefix + '/languages') return response({ JavaScript: 10 });
    return response(null, 429);
  }, 0);
  const result = await client.analyze({ user: 'a', repo: 'b' });
  assert.equal(result.rateLimited, true);
  assert.equal(result.stars, 5);
  assert.equal(result.activity, null);
  assert.deepEqual(result.languages, { JavaScript: 10 });
});

test('regression: GitHub reports an empty README as an existing file', async () => {
  const client = createClient(async url => {
    if (url === 'https://api.github.com/repos/a/b') return response({ full_name: 'a/b', default_branch: 'main' });
    if (url.endsWith('/readme')) return response('');
    return response(null, 404);
  });
  const result = await client.analyze({ user: 'a', repo: 'b' });
  assert.equal(result.readmePresent, true);
  assert.equal(result.readme, '');
  assert.equal(scoreReport(result, defaultSettings()).rows.find(rule => rule.key === 'readme').actual, false);
});
