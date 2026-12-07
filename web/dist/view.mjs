import { activityBuckets, daysSince, safeUrl, scoreReport } from './model.mjs';

const glyphs = {
  pulse: 'M3 12h4l3-7 4 14 3-7h4',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  activity: 'M3 19V5m0 14h18M6 14l4-4 4 3 6-7',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8-7.5a4 4 0 0 1 0 7.5',
  shield: 'M12 22c5-2 8-5.5 8-10V5l-8-3-8 3v7c0 4.5 3 8 8 10Zm-3-10 2 2 4-4',
  book: 'M12 6v14m0-14c-3-2-6-3-9-2v14c3-1 6 0 9 2 3-2 6-3 9-2V4c-3-1-6 0-9 2Z',
  settings: 'M4 7h3m4 0h9M4 12h9m4 0h3M4 17h3m4 0h9M9 5v4m6 1v4m-6 1v4',
  github: 'M9 19c-4 1-4-2-6-2m12 4v-3.1a2.7 2.7 0 0 0-.75-2.1c2.5-.3 5.1-1.2 5.1-5.6A4.4 4.4 0 0 0 18.2 7a4 4 0 0 0-.1-3.1s-1-.3-3.3 1.2a11.5 11.5 0 0 0-5.6 0C6.9 3.6 5.9 4 5.9 4a4 4 0 0 0-.1 3.1 4.4 4.4 0 0 0-1.2 3.2c0 4.4 2.6 5.3 5.1 5.6A2.7 2.7 0 0 0 9 18v3',
  search: 'm21 21-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  spark: 'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4L12 2Z',
  repo: 'M5 4a2 2 0 0 1 2-2h12v17H7a2 2 0 0 0 0 4h12M5 21V4m4 2h6m-6 4h6',
  flask: 'M9 3h6m-5 0v7L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3M7 16h10',
  close: 'm6 6 12 12M18 6 6 18',
  star: 'm12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1 3-6Z',
  fork: 'M6 6v5a3 3 0 0 0 3 3h3m6-8v5a3 3 0 0 1-3 3h-3v4M8 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm-6 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  issue: 'M12 8v4m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
  clock: 'M12 7v5l3 2m7-2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z'
};

export const byId = id => document.getElementById(id);
export function el(tag, className = '', ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(child => child != null && child !== false));
  return node;
}

function svg(tag, attributes = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function icon(name) {
  const node = svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'icon', 'aria-hidden': 'true' });
  node.append(svg('path', { d: glyphs[name] }));
  return node;
}

const numeric = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
export const number = value => numeric.format(value);
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
function dateText(value) {
  const time = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(time) ? longDate.format(time) : 'Нет данных';
}
const hours = value => value == null ? 'Нет данных' : number(value) + ' ч';
const relativeDate = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' });
function relative(value) {
  const days = daysSince(value);
  return days == null ? 'Нет данных' : relativeDate.format(-days, 'day');
}

export function button(text, className, action) {
  const node = el('button', 'button ' + className, text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function external(text, value, base) {
  const url = value && safeUrl(value, base);
  if (!url) return el('span', '', text);
  const anchor = el('a', '', text);
  anchor.href = url;
  anchor.rel = 'noopener noreferrer';
  anchor.target = '_blank';
  return anchor;
}

const card = (title, ...children) => el('section', 'card', el('h3', '', title), ...children);
const section = (title, summary) => el('div', 'section-title', el('h2', '', title), summary && el('p', '', summary));
const empty = text => el('p', 'empty', text);

function metric(label, iconName, value, hint = '') {
  return el('div', 'card metric', el('div', 'metric-label', icon(iconName), label),
    el('strong', '', value == null ? '—' : typeof value === 'number' ? number(value) : value),
    hint && el('small', '', hint));
}

function scoreCard(report, settings, showDetails) {
  const score = scoreReport(report, settings);
  const graphic = svg('svg', { viewBox: '0 0 144 144', 'aria-hidden': 'true' });
  graphic.append(svg('circle', { cx: 72, cy: 72, r: 62, class: 'ring-track' }));
  if (score.value > 0) graphic.append(svg('circle', { cx: 72, cy: 72, r: 62, pathLength: 100,
    'stroke-dasharray': score.value + ' 100', class: 'ring-value' }));
  const scoreText = score.value === null ? 'Недостаточно данных' :
    score.available < score.rows.length ? 'Оценка по доступным данным' :
    score.value >= 80 ? 'Хорошее состояние' : score.value >= 60 ? 'Есть что улучшить' : 'Требует внимания';
  return el('section', 'card score-card',
    el('div', 'card-head', el('h2', '', 'Health Score'), el('span', 'badge', score.profile)),
    el('div', 'score-ring', graphic, el('div', 'score-center',
      el('strong', '', score.value == null ? '—' : String(score.value)), el('span', '', 'из 100'))),
    el('p', 'score-label', scoreText),
    el('p', 'score-note', 'Критерии: ' + score.available + ' из ' + score.rows.length + ' · учтено ' + score.coverage + '% веса'),
    button('Разбор оценки', 'quiet', showDetails));
}

function drawChart(data) {
  const { buckets } = data;
  const width = 620, top = 12, bottom = 132;
  const chart = svg('svg', { class: 'chart-plot', viewBox: '0 0 620 145', preserveAspectRatio: 'none',
    role: 'img', 'aria-label': 'Коммиты по интервалам. Всего ' + data.total });
  const maximum = Math.max(1, ...buckets.map(bucket => bucket.count));
  for (let i = 0; i <= 3; i++) {
    const row = top + (bottom - top) * i / 3;
    chart.append(svg('line', { x1: 0, x2: width, y1: row, y2: row, class: 'chart-grid' }));
  }
  const points = buckets.map((bucket, index) => {
    const x = index * (width - 10) / (buckets.length - 1) + 5;
    const y = bottom - (bottom - top - 8) * bucket.count / maximum;
    return x.toFixed(2) + ',' + y.toFixed(2);
  });
  const definitions = svg('defs');
  const gradient = svg('linearGradient', { id: 'chart-fill', x1: 0, x2: 0, y1: 0, y2: 1 });
  gradient.append(svg('stop', { 'stop-color': '#c8f477', 'stop-opacity': '.24' }),
    svg('stop', { offset: 1, 'stop-color': '#c8f477', 'stop-opacity': '.01' }));
  definitions.append(gradient);
  chart.append(definitions,
    svg('polygon', { points: '5,' + bottom + ' ' + points.join(' ') + ' ' + (width - 5) + ',' + bottom, fill: 'url(#chart-fill)' }),
    svg('polyline', { points: points.join(' '), class: 'chart-line' }));
  return chart;
}

function chartCard(report, period, change) {
  const controls = el('div', 'chart-tools');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', 'Период активности');
  for (const days of [30, 90, 365]) {
    const control = button(days + ' д', '', () => change(days));
    control.dataset.period = days;
    control.setAttribute('aria-label', days + ' дней');
    control.setAttribute('aria-pressed', String(days === period));
    controls.append(control);
  }
  const chart = el('section', 'card chart-card',
    el('div', 'card-head', el('div', '', el('h2', '', 'Активность коммитов'),
      el('p', '', 'Динамика за выбранный период')), controls));
  const data = activityBuckets(report.activity, period);
  if (!data) {
    chart.append(el('div', 'chart-empty', 'Статистика коммитов пока недоступна на GitHub. Повтори анализ позже.'));
    return chart;
  }
  const first = data.buckets[0];
  const last = data.buckets.at(-1);
  const table = el('details', 'chart-table', el('summary', '', 'Значения графика'));
  const pairs = el('dl');
  for (const { start, end, count } of data.buckets) {
    const label = shortDate.format(start) + (start === end ? '' : ' — ' + shortDate.format(end));
    pairs.append(el('dt', '', label), el('dd', '', number(count)));
  }
  table.append(pairs);
  chart.append(el('p', 'chart-total', el('strong', '', number(data.total)), el('span', '', 'коммитов')),
    drawChart(data), el('div', 'chart-date', el('span', '', shortDate.format(first.start)),
      el('span', '', shortDate.format(last.end))), table);
  return chart;
}

function languageCard(languages) {
  const pairs = Object.entries(languages ?? {}).filter(([, size]) => Number.isFinite(size) && size > 0)
    .sort((a, b) => b[1] - a[1]);
  if (!pairs.length) return card('Языки репозитория', empty('Данные о языках недоступны.'));
  const total = pairs.reduce((sum, [, size]) => sum + size, 0);
  const remaining = pairs.slice(5).reduce((sum, [, size]) => sum + size, 0);
  const known = pairs.length > 6 ? pairs.slice(0, 5).concat([['Остальные', remaining]]) : pairs;
  const colors = ['#9caaff', '#c8f477', '#65cbd2', '#f4bd87', '#e1a9f6', '#b5c3de'];
  const bar = el('div', 'language-bar');
  bar.setAttribute('aria-hidden', 'true');
  const legend = el('div', 'languages');
  known.forEach(([name, size], index) => {
    const segment = el('span');
    const share = size / total * 100;
    segment.style.width = share + '%';
    segment.style.background = colors[index];
    const dot = el('i', 'language-dot');
    dot.style.backgroundColor = colors[index];
    bar.append(segment);
    legend.append(el('span', '', dot, name, el('small', '', number(share) + '%')));
  });
  return card('Языки репозитория', bar, legend);
}

function check(label, state) {
  return el('li', '', el('span', '', label),
    el('span', state == null ? 'muted' : state ? 'success' : 'warning', state == null ? 'Нет данных' : state ? 'Есть' : 'Нет'));
}

function overview(report, state, actions) {
  const quick = [
    check('README', report.readmePresent),
    check('Автоматические тесты', report.checks.tests),
    check('GitHub Actions', report.checks.actions)
  ];
  return [section('Обзор репозитория'), el('div', 'grid metric-grid',
    metric('Звёзды', 'star', report.stars, 'Отметки на GitHub'),
    metric('Форки', 'fork', report.forks, 'Копии репозитория'),
    metric('Открытые issues', 'issue', report.openIssues, 'Задачи и обсуждения'),
    metric('Последний коммит', 'clock', relative(report.lastCommit), report.lastCommit ? dateText(report.lastCommit) : '')),
    el('div', 'grid overview-grid', scoreCard(report, state.settings, actions.details),
      chartCard(report, state.period, actions.period)),
    el('div', 'grid lower-grid', languageCard(report.languages), card('Инженерные практики', el('ul', 'check-list', ...quick)))];
}

function listCard(title, data, itemView, label, key, state, actions) {
  const list = data?.items ?? [];
  const content = list.length ? el('ul', 'item-list', ...list.map(itemView)) :
    empty(data == null ? 'GitHub пока не предоставил данные.' : data.next ? 'В этой части списка записей нет.' : label);
  const panel = card(title, content);
  if (data?.next) {
    const control = button(state.more === key ? 'Загрузка…' : 'Показать ещё', 'quiet repeat-button', () => actions.more(key));
    control.dataset.more = key;
    control.disabled = Boolean(state.more);
    panel.append(control);
  }
  return panel;
}

const issue = item => el('li', '', el('div', '', external('#' + item.number + ' ' + item.title, item.html_url),
  item.user?.login && el('small', '', item.user.login)), el('time', '', dateText(item.created_at)));

function activity(report, state, actions) {
  return [section('Активность', 'Открытые задачи и предложения изменений.'),
    el('div', 'grid dashboard-grid',
      listCard('Issues', report.issues, issue, 'Открытых issues нет.', 'issues', state, actions),
      listCard('Pull requests', report.pulls, issue, 'Открытых pull requests нет.', 'pulls', state, actions)),
    el('div', 'grid dashboard-grid',
      card('Время закрытия issues', empty(hours(report.averageIssue)), el('p', 'muted', 'Среднее по доступным записям из последних 100 закрытых.')),
      card('Время слияния pull requests', empty(hours(report.averagePull)), el('p', 'muted', 'Среднее по слитым PR из последних 100 закрытых.')))];
}

function community(report, state, actions) {
  return [section('Сообщество', 'Кто участвует в проекте и какие версии опубликованы.'),
    el('div', 'grid dashboard-grid',
      listCard('Участники', report.people, item => el('li', '', external(item.login, item.html_url),
        Number.isFinite(item.contributions) && el('small', '', number(item.contributions) + ' коммитов')),
      'Список участников пуст.', 'people', state, actions),
      listCard('Релизы', report.releases, item => el('li', '', external(item.name || item.tag_name, item.html_url),
        el('time', '', dateText(item.published_at))), 'Опубликованных релизов нет.', 'releases', state, actions))];
}

function quality(report) {
  const labels = {
    tests: 'Автоматические тесты', actions: 'GitHub Actions', license: 'Лицензия',
    docs: 'Документация', branch: 'Защита основной ветки', contribution: 'CONTRIBUTING',
    security: 'SECURITY.md', dependabot: 'Конфигурация Dependabot'
  };
  const qualityChecks = Object.entries(labels).map(([key, label]) => check(label, report.checks[key]));
  const dependencyRows = report.dependencies?.items.map(item => el('li', '', item.name || 'Пакет',
    el('small', '', item.versionInfo || 'Версия не указана'))) ?? [];
  const alerts = report.alerts?.map(alert => el('li', '', el('div', '', alert.dependency?.package?.name || 'Пакет',
    el('small', '', alert.security_advisory?.summary || 'Описание отсутствует')),
  el('span', 'warning', alert.security_advisory?.severity || 'Не указан'))) ?? [];
  return [section('Качество проекта', 'Настройки репозитория, признаки тестов и данные GitHub о зависимостях.'),
    el('div', 'grid dashboard-grid', card('Практики разработки', el('ul', 'check-list', ...qualityChecks)),
      card('GitHub Actions', report.workflow ?
        el('p', 'empty', 'Последний успешный запуск: ', external(report.workflow.name || 'Workflow', report.workflow.html_url),
          ' · ' + dateText(report.workflow.updated_at)) : empty('Сведения об успешных запусках недоступны.')),
      card('Зависимости', report.dependencies ?
        empty('Всего пакетов: ' + number(report.dependencies.total)) : empty('Данные о зависимостях недоступны через GitHub.'),
      dependencyRows.length ? el('ul', 'item-list', ...dependencyRows) : null,
      report.dependencies?.total > dependencyRows.length && empty('Показаны первые ' + dependencyRows.length + '.')),
      card('Предупреждения Dependabot', report.alerts == null ?
        empty('GitHub не предоставил предупреждения. Для доступа могут потребоваться разрешения.') :
        alerts.length ? el('ul', 'item-list', ...alerts) : empty('Открытых предупреждений нет.')))];
}

const tick = String.fromCharCode(96);
const inlinePattern = new RegExp('\\[([^\\]]+)\\]\\(([^ )]+)\\)|' + tick + '([^' + tick + ']+)' +
  tick + '|\\*\\*([^*]+)\\*\\*', 'g');

function inline(parent, text, base) {
  let index = 0;
  for (const match of text.matchAll(inlinePattern)) {
    parent.append(text.slice(index, match.index));
    if (match[1]) parent.append(external(match[1], match[2], base));
    if (match[3]) parent.append(el('code', '', match[3]));
    if (match[4]) parent.append(el('strong', '', match[4]));
    index = match.index + match[0].length;
  }
  parent.append(text.slice(index));
}

function readmePage(report) {
  const panel = card('Файл README');
  const body = el('article', 'markdown');
  if (!report.readme?.trim()) {
    body.append(empty(report.readmePresent === false ? 'В репозитории нет README.' :
      report.readme === null ? 'README недоступен через GitHub.' : 'Файл README пуст.'));
  } else {
    const repoUrl = safeUrl(report.url);
    if (repoUrl) panel.append(el('p', 'empty readme-source', 'Упрощённое отображение Markdown. ',
      external('Полная версия на GitHub', repoUrl + '#readme')));
    const base = repoUrl ? repoUrl.replace(/\/$/, '') + '/blob/' + encodeURIComponent(report.branchName || 'main') + '/' : undefined;
    let code = null;
    let list = null;
    for (const line of report.readme.slice(0, 60_000).split(/\r?\n/)) {
      if (line.startsWith(tick.repeat(3))) {
        if (code) body.append(el('pre', '', el('code', '', code.join('\n'))));
        code = code ? null : [];
        list = null;
      } else if (code) {
        code.push(line);
      } else {
        const heading = line.match(/^(#{1,6})\s+(.+)$/);
        const item = line.match(/^[-*]\s+(.+)$/);
        if (item) {
          if (!list) {
            list = el('ul');
            body.append(list);
          }
          const row = el('li');
          inline(row, item[1], base);
          list.append(row);
        } else {
          list = null;
          if (!line.trim()) continue;
          const row = el(heading ? (heading[1].length === 1 ? 'h3' : 'h4') : 'p');
          inline(row, heading ? heading[2] : line, base);
          body.append(row);
        }
      }
    }
    if (code) body.append(el('pre', '', el('code', '', code.join('\n'))));
    if (report.readme.length > 60_000) {
      body.append(el('p', 'muted', 'Показано начало файла. ', external('Открыть на GitHub', report.url)));
    }
  }
  panel.append(body);
  return [section('README', 'Описание проекта и инструкции из репозитория.'), panel];
}

const renderers = { overview, activity, community, quality, readme: readmePage };
export const renderReport = (report, state, actions) => renderers[state.page](report, state, actions);
