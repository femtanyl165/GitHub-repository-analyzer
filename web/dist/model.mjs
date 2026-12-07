export const criteria = [
  { key: 'recent', label: 'Свежесть последнего коммита', mode: 'max', target: 30, unit: 'дн.' },
  { key: 'commits', label: 'Активность за 90 дней', mode: 'min', target: 20, unit: 'коммитов' },
  { key: 'readme', label: 'README с текстом', mode: 'bool', target: 1 },
  { key: 'tests', label: 'Автоматические тесты', mode: 'bool', target: 1 },
  { key: 'actions', label: 'GitHub Actions', mode: 'bool', target: 1 },
  { key: 'license', label: 'Лицензия', mode: 'bool', target: 1 },
  { key: 'branch', label: 'Защита основной ветки', mode: 'bool', target: 1 },
  { key: 'pullSpeed', label: 'Слияние pull requests', mode: 'max', target: 72, unit: 'ч' },
  { key: 'alerts', label: 'Предупреждения Dependabot', mode: 'max', target: 0, unit: 'шт.' },
  { key: 'people', label: 'Участники', mode: 'min', target: 3, unit: 'чел.' },
  { key: 'releases', label: 'Релизы', mode: 'min', target: 1, unit: 'шт.' },
  { key: 'docs', label: 'Документация', mode: 'bool', target: 1 }
];

export const profiles = {
  open: { label: 'Open Source', weights: { recent: 15, commits: 10, readme: 10, docs: 5, tests: 10, actions: 10, license: 10, people: 10, releases: 10, alerts: 10 } },
  work: { label: 'Рабочий проект', weights: { recent: 15, commits: 10, readme: 5, tests: 15, actions: 15, branch: 15, pullSpeed: 10, alerts: 15 }, targets: { recent: 14, commits: 30 } },
  study: { label: 'Учебный проект', weights: { recent: 15, readme: 25, docs: 15, tests: 20, actions: 10, license: 5, releases: 10 }, targets: { recent: 90 } }
};

const dayMs = 86_400_000;
const dayStart = time => Math.floor(time / dayMs) * dayMs;
const bucketCounts = { 30: 5, 90: 9, 365: 25 };
export const validPeriod = period => [30, 90, 365].includes(period);

export function defaultSettings(profile = 'open') {
  const preset = profiles[profile];
  return {
    profile,
    rules: Object.fromEntries(criteria.map(rule => [
      rule.key,
      { enabled: Boolean(preset.weights[rule.key]), weight: preset.weights[rule.key] ?? 0, target: preset.targets?.[rule.key] ?? rule.target }
    ]))
  };
}

export function settingsFromStorage(raw) {
  try {
    const saved = JSON.parse(raw);
    if (!saved || typeof saved.profile !== 'string' || !Object.hasOwn(profiles, saved.profile)) return defaultSettings();
    const settings = defaultSettings(saved.profile);
    for (const rule of criteria) {
      const value = saved.rules?.[rule.key];
      if (value && typeof value.enabled === 'boolean' &&
          Number.isInteger(value.weight) && value.weight >= 0 && value.weight <= 100 &&
          Number.isInteger(value.target) && value.target >= 0 && value.target <= 10000) {
        settings.rules[rule.key] = { enabled: value.enabled, weight: value.weight, target: rule.mode === 'bool' ? 1 : value.target };
      }
    }
    return Object.values(settings.rules).some(rule => rule.enabled && rule.weight > 0) ?
      settings : defaultSettings(saved.profile);
  } catch {
    return defaultSettings();
  }
}

export function parseInput(value) {
  const text = value.trim().replace(/\/$/, '');
  const isSegment = (part, pattern) => pattern.test(part ?? '') && part !== '.' && part !== '..';
  const userPattern = /^[a-z\d][a-z\d-]{0,38}$/i;
  const repoPattern = /^[a-z\d_.-]{1,100}$/i;
  let parts;
  if (/^https?:/i.test(text)) {
    const match = text.match(/^https?:\/\/(?:www\.)?github\.com\/([^?#]+)(?:\?[^#]*)?(?:#.*)?$/i);
    if (!match) return null;
    parts = match[1].replace(/\/$/, '').split('/');
    if (parts.length === 1 && isSegment(parts[0], userPattern)) return { user: parts[0] };
  } else {
    parts = text.split('/');
  }
  const [user, rawRepo] = parts;
  const repo = rawRepo?.replace(/\.git$/i, '');
  return parts.length === 2 && isSegment(user, userPattern) && isSegment(repo, repoPattern) ? { user, repo } : null;
}

export function activityBuckets(days, period, now = Date.now()) {
  if (!days || !validPeriod(period)) return null;
  const today = dayStart(now);
  const first = today - (period - 1) * dayMs;
  const count = bucketCounts[period];
  const buckets = Array.from({ length: count }, (_, index) => ({
    start: first + Math.ceil(period * index / count) * dayMs,
    end: first + (Math.ceil(period * (index + 1) / count) - 1) * dayMs,
    count: 0
  }));
  for (const sample of days) {
    if (sample.time < first || sample.time > today) continue;
    const index = Math.floor((sample.time - first) / dayMs * count / period);
    buckets[index].count += sample.count;
  }
  return { buckets, total: buckets.reduce((total, bucket) => total + bucket.count, 0) };
}

export function weeklyToDays(weeks) {
  if (!Array.isArray(weeks) || !weeks.length) return null;
  const days = weeks.flatMap(week => {
    if (!Number.isFinite(week?.week) || !Array.isArray(week?.days)) return [];
    return week.days.slice(0, 7).flatMap((count, index) => Number.isInteger(count) && count >= 0
      ? [{ time: dayStart(week.week * 1000) + index * dayMs, count }]
      : []);
  });
  return days.length ? days : null;
}

export function daysSince(date, now = Date.now()) {
  const time = Date.parse(date);
  return Number.isFinite(time) ? Math.max(0, Math.floor((now - time) / dayMs)) : null;
}

export function scoreReport(report, settings, now = Date.now()) {
  const metrics = {
    recent: daysSince(report.lastCommit, now),
    commits: activityBuckets(report.activity, 90, now)?.total ?? null,
    readme: report.readme == null ? null : Boolean(report.readme.trim()),
    ...report.checks,
    pullSpeed: report.averagePull,
    people: report.people?.items.length ?? null,
    releases: report.releases?.items.length ?? null,
    alerts: report.alerts?.length ?? null
  };
  const rows = criteria.flatMap(definition => {
    const rule = settings.rules[definition.key];
    if (!rule.enabled || rule.weight <= 0) return [];
    const actual = metrics[definition.key];
    const incomplete = (definition.key === 'people' && report.people?.next) ||
      (definition.key === 'releases' && report.releases?.next);
    if (actual == null || (incomplete && actual < rule.target)) {
      return [{ ...definition, ...rule, actual: null, points: null }];
    }
    let ratio;
    if (definition.mode === 'bool') ratio = actual ? 1 : 0;
    if (definition.mode === 'min') ratio = rule.target === 0 ? 1 : Math.min(1, actual / rule.target);
    if (definition.mode === 'max') ratio = actual <= rule.target ? 1 : rule.target / actual;
    return [{ ...definition, ...rule, actual, lowerBound: Boolean(incomplete), points: ratio * rule.weight }];
  });
  const available = rows.filter(row => row.points !== null);
  const weight = available.reduce((sum, row) => sum + row.weight, 0);
  const earned = available.reduce((sum, row) => sum + row.points, 0);
  const totalWeight = rows.reduce((sum, row) => sum + row.weight, 0);
  return {
    value: weight ? Math.round(100 * earned / weight) : null,
    coverage: totalWeight ? Math.round(100 * weight / totalWeight) : 0,
    rows,
    available: available.length,
    profile: profiles[settings.profile].label
  };
}

export function inspectTree(tree, readme, license) {
  const paths = Array.isArray(tree?.tree) ? tree.tree.map(item => String(item?.path ?? '').toLowerCase()) : [];
  const complete = Array.isArray(tree?.tree) && !tree.truncated;
  const present = match => paths.some(match) ? true : complete ? false : null;
  const files = stem => present(path => path === stem || path.startsWith(stem + '.'));
  return {
    tests: present(path => /(^|\/)(tests?|spec|__tests__)(\/|$)/.test(path) || /(^|\/)(test_|spec_)[^/]+|\.(test|spec)\.[^/]+$|_test\.go$|tests?\.rs$/.test(path)),
    actions: present(path => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)),
    license: license ? true : files('license') || files('copying'),
    docs: readme ? true : present(path => /^(docs?|documentation)(\/|$)|^mkdocs\.ya?ml$/.test(path)),
    contribution: files('contributing'),
    security: files('security'),
    dependabot: present(path => /^\.github\/dependabot\.ya?ml$/.test(path))
  };
}

export function averageHours(items, field) {
  const durations = (items ?? []).flatMap(item => {
    const hours = (Date.parse(item?.[field]) - Date.parse(item?.created_at)) / 3_600_000;
    return Number.isFinite(hours) && hours >= 0 ? [hours] : [];
  });
  return durations.length ? durations.reduce((sum, hours) => sum + hours, 0) / durations.length : null;
}

export function safeUrl(value, base = 'https://github.com/') {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u0020\u007f\\]/.test(value.trim())) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function demoReport(now = Date.now()) {
  const date = days => new Date(now - days * dayMs).toISOString();
  const shape = [0, 2, 1, 0, 5, 1, 3, 0, 5, 3, 2, 4, 1, 3, 2, 0, 2, 4, 2, 5, 0, 4, 1, 2, 3, 5, 0, 3, 6, 4, 0, 0];
  const activity = Array.from({ length: 365 }, (_, index) => ({
    time: dayStart(now) - index * dayMs,
    count: shape[index % shape.length] + (index % 62 < 12 && index % 4 === 2 ? 3 : 0)
  }));
  const list = items => ({ items, next: null });
  const issues = list([
    { number: 87, title: 'Добавить вариант ProgressBar', created_at: date(1) },
    { number: 84, title: 'Проверить фокус в компоненте Dialog', created_at: date(3) },
    { number: 79, title: 'Добавить примеры для тем оформления', created_at: date(5) }
  ]);
  return {
    demo: true, fullName: 'acme-labs/nova-ui', description: 'Библиотека компонентов для быстрых и доступных веб-интерфейсов.',
    branchName: 'main', stars: 2481, forks: 186, openIssues: issues.items.length, lastCommit: date(2), updated: date(1),
    languages: { TypeScript: 724, CSS: 182, JavaScript: 94 }, activity, issues,
    pulls: list([
      { number: 92, title: 'Обновление компонентов формы', created_at: date(1), user: { login: 'mira-dev' } },
      { number: 89, title: 'Исправить состояние загрузки Button', created_at: date(3), user: { login: 'nina-oss' } }
    ]),
    people: list(['mira-dev', 'nina-oss', 'pavel-js', 'alex-qa', 'dasha-ui', 'roman-dev', 'sonya-web', 'tim-oss'].map((login, index) => ({
      login, contributions: 62 - index * 7
    }))),
    releases: list(['2.4.0', '2.3.2', '2.3.1', '2.3.0'].map((tag, index) => ({
      tag_name: 'v' + tag, name: 'Nova UI ' + tag, published_at: date(5 + index * 14)
    }))),
    readmePresent: true,
    readme: '# Nova UI\n\nНабор компонентов для веб-интерфейсов с поддержкой тем и клавиатурной навигации.\n\n## Что внутри\n\n- Кнопки, формы и диалоги\n- Базовые стили и токены оформления\n- Примеры использования компонентов\n\n## Быстрый старт\n\nЭто пример README для демонстрационного отчёта.',
    checks: { tests: true, actions: true, license: true, docs: true, contribution: true, security: true, dependabot: true, branch: true },
    averagePull: 29, averageIssue: 39, workflow: { name: 'Build & test', updated_at: date(2) },
    dependencies: { total: 2, items: [{ name: 'react', versionInfo: '19.0.0' }, { name: 'typescript', versionInfo: '5.8.2' }] },
    alerts: [{ dependency: { package: { name: 'demo-package' } }, security_advisory: { severity: 'moderate', summary: 'Пример предупреждения о зависимости' } }]
  };
}
