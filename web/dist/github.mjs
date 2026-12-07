import { averageHours, inspectTree, weeklyToDays } from './model.mjs';

const API = 'https://api.github.com';
const acceptJSON = 'application/vnd.github+json';
const endpoints = {
  issues: '/issues?state=open&per_page=30',
  pulls: '/pulls?state=open&per_page=30',
  people: '/contributors?per_page=30',
  releases: '/releases?per_page=30'
};

export class GitHubError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

function githubError(response) {
  const { status, headers } = response;
  if (status === 429 || (status === 403 && (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')))) {
    return new GitHubError('GitHub ограничил число запросов. Попробуй чуть позже или открой демо.', 429);
  }
  if (status === 404) return new GitHubError('Репозиторий или профиль не найден. Проверь ссылку и публичный доступ.', status);
  if (status === 403 || status === 401) return new GitHubError('GitHub ограничил доступ к этим данным.', status);
  if (status >= 500) return new GitHubError('GitHub временно недоступен. Повтори попытку позже.', status);
  return new GitHubError('GitHub не смог обработать запрос. Код ответа: ' + status + '.', status);
}

function nextPage(link) {
  const match = link?.match(/<([^>]+)>;\s*rel="next"/);
  if (!match) return null;
  try {
    const url = new URL(match[1]);
    return url.origin === API && !url.username && !url.password ? url.pathname + url.search : null;
  } catch {
    return null;
  }
}

export function createClient(fetcher = fetch, retryPause = 700) {
  const cache = new Map();
  async function get(path, signal, { raw = false, optional = false, retryPending = false, onLimit } = {}) {
    signal?.throwIfAborted();
    const key = (raw ? 'raw:' : 'json:') + path;
    const cached = cache.get(key);
    if (cached?.expires > Date.now()) return cached.result;
    const timeout = AbortSignal.timeout(11_000);
    const requestSignal = AbortSignal.any(signal ? [signal, timeout] : [timeout]);
    const options = { signal: requestSignal, credentials: 'omit',
      headers: { Accept: raw ? 'application/vnd.github.raw+json' : acceptJSON } };
    try {
      let response = await fetcher(API + path, options);
      if (response.status === 202 && retryPending) {
        await new Promise(resolve => setTimeout(resolve, retryPause));
        requestSignal.throwIfAborted();
        response = await fetcher(API + path, options);
      }
      if (response.status === 202) return null;
      if (!response.ok) {
        const error = githubError(response);
        if (error.status === 429) onLimit?.();
        if (optional && [401, 403, 404, 409, 422, 429, 500, 502, 503, 504].includes(error.status)) return null;
        throw error;
      }
      const data = response.status === 204 ? [] : await (raw ? response.text() : response.json());
      requestSignal.throwIfAborted();
      const result = { data, next: nextPage(response.headers.get('link')) };
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(key, { result, expires: Date.now() + 60_000 });
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof GitHubError) throw error;
      if (optional) return null;
      if (timeout.aborted) throw new GitHubError('GitHub отвечал слишком долго. Попробуй ещё раз.');
      throw new GitHubError('Связь с GitHub прервалась. Проверь интернет и повтори запрос.');
    }
  }

  async function fetchList(path, signal, type = '', options) {
    const result = await get(path, signal, options);
    if (!Array.isArray(result?.data)) {
      if (options?.optional) return null;
      throw new GitHubError('GitHub вернул неполный список. Попробуй ещё раз.');
    }
    return { items: result.data.filter(item => item && (type !== 'issues' || !item.pull_request)), next: result.next };
  }

  async function analyze(input, signal, progress = () => {}) {
    const prefix = '/repos/' + encodeURIComponent(input.user) + '/' + encodeURIComponent(input.repo);
    progress('Загружаем сведения о репозитории…');
    const repo = (await get(prefix, signal))?.data;
    if (typeof repo?.full_name !== 'string') throw new GitHubError('GitHub вернул неполные сведения о репозитории.');
    const branchName = repo.default_branch;
    const branch = encodeURIComponent(branchName || 'main');
    let rateLimited = false;
    const options = { optional: true, onLimit: () => { rateLimited = true; } };
    const metric = async (path, added) => (await get(prefix + path, signal, { ...options, ...added }))?.data ?? null;
    progress('Собираем активность, файлы и инженерные метрики…');
    const [langs, readmeContent, tree, branchInfo, stats, latest, closedIssues, closedPulls, workflowData,
      sbomData, alerts, issuesCount, issues, pulls, people, releases] = await Promise.all([
      metric('/languages'), metric('/readme', { raw: true }), metric('/git/trees/' + branch + '?recursive=1'),
      metric('/branches/' + branch), metric('/stats/commit_activity', { retryPending: true }),
      metric('/commits?per_page=1'), metric('/issues?state=closed&per_page=100&sort=updated'),
      metric('/pulls?state=closed&per_page=100&sort=updated'), metric('/actions/runs?status=success&per_page=1'),
      metric('/dependency-graph/sbom'), metric('/dependabot/alerts?state=open&per_page=100'),
      get('/search/issues?q=' + encodeURIComponent('repo:' + repo.full_name + ' is:issue is:open'), signal, options),
      ...Object.entries(endpoints).map(([type, path]) => fetchList(prefix + path, signal, type, options))
    ]);
    signal?.throwIfAborted();
    const recognizedReadme = Array.isArray(tree?.tree) && tree.tree.some(entry => /^(?:\.github\/|docs\/)?readme(?:\.|$)/i.test(entry?.path));
    const missingReadme = Array.isArray(tree?.tree) && !tree.truncated && !recognizedReadme;
    const readme = typeof readmeContent === 'string' ? readmeContent : missingReadme ? '' : null;
    const readmePresent = typeof readmeContent === 'string' || recognizedReadme ? true : missingReadme ? false : null;
    const files = inspectTree(tree, readme, repo.license);
    const packages = sbomData?.sbom?.packages;
    const dependencies = Array.isArray(packages) ? packages.filter(item => item && item.SPDXID !== 'SPDXRef-Repository') : null;
    const lastCommit = Array.isArray(latest) ? latest[0]?.commit?.committer?.date ?? latest[0]?.commit?.author?.date ?? null : null;
    return {
      demo: false, fullName: repo.full_name, description: repo.description, url: repo.html_url, branchName,
      stars: repo.stargazers_count, forks: repo.forks_count, lastCommit, rateLimited,
      openIssues: !issuesCount?.data?.incomplete_results && issuesCount?.data?.total_count != null
        ? issuesCount.data.total_count : issues && !issues.next ? issues.items.length : null,
      languages: langs, readme, readmePresent, activity: weeklyToDays(stats), issues, pulls, people, releases,
      checks: { ...files, branch: typeof branchInfo?.protected === 'boolean' ? branchInfo.protected : null },
      averageIssue: averageHours(Array.isArray(closedIssues) ? closedIssues.filter(issue => !issue?.pull_request) : [], 'closed_at'),
      averagePull: averageHours(Array.isArray(closedPulls) ? closedPulls : [], 'merged_at'),
      workflow: workflowData?.workflow_runs?.[0] ?? null,
      dependencies: dependencies ? { total: dependencies.length, items: dependencies.slice(0, 25) } : null,
      alerts: Array.isArray(alerts) ? alerts.filter(Boolean) : null
    };
  }

  async function repositories(user, signal, next = null) {
    const result = await fetchList(next ?? '/users/' + encodeURIComponent(user) + '/repos?type=owner&sort=updated&per_page=30', signal);
    return { ...result, items: result.items.filter(item => typeof item.full_name === 'string') };
  }

  return { analyze, repositories, page: fetchList };
}
