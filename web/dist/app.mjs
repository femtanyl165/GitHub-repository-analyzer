import { criteria, defaultSettings, demoReport, parseInput, profiles, safeUrl, scoreReport, settingsFromStorage, validPeriod } from './model.mjs';
import { createClient } from './github.mjs';
import { byId as $, button, el, icon, number, renderReport } from './view.mjs';

const pages = ['overview', 'activity', 'community', 'quality', 'readme'];
const storageKey = 'reposcope-settings-v1';
function readSettings() {
  try {
    return settingsFromStorage(localStorage.getItem(storageKey));
  } catch {
    return defaultSettings();
  }
}

const state = {
  page: 'overview',
  period: 30,
  report: demoReport(),
  settings: readSettings(),
  active: null,
  more: null
};
const client = createClient();
let chooser = null;

const input = $('repo-input');
const report = $('report');
const cancel = $('cancel');
const settingsDialog = $('settings-dialog');
const choiceDialog = $('repositories-dialog');

document.querySelectorAll('[data-icon]').forEach(node => node.append(icon(node.dataset.icon)));
document.querySelectorAll('[data-close]').forEach(node =>
  node.addEventListener('click', () => $(node.dataset.close).close()));

function status(message = '', tone = 'info') {
  const box = $('status');
  box.dataset.tone = tone;
  box.hidden = !message;
  box.textContent = message;
}

function render() {
  report.replaceChildren(...renderReport(state.report, state, {
    details: openDetails,
    period: changePeriod,
    more: loadMore
  }));
}

function navigate() {
  const page = location.hash.slice(1);
  if (page !== 'main') state.page = pages.includes(page) ? page : 'overview';
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === state.page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  render();
}

function loadReport(next, focus = false) {
  state.report = next;
  state.period = 30;
  const [owner, repository] = next.fullName.split('/');
  $('repo-title').replaceChildren(el('span', '', owner + ' / '), repository || '');
  const badge = $('data-badge');
  badge.textContent = next.demo ? 'Демо-данные' : 'Данные GitHub';
  badge.classList.toggle('live', !next.demo);
  $('repo-meta').textContent = next.branchName ? 'Ветка ' + next.branchName : '';
  $('repo-description').textContent = next.description || 'У репозитория нет описания.';
  const link = $('open-repository');
  const repoUrl = !next.demo && safeUrl(next.url);
  link.hidden = !repoUrl;
  if (repoUrl) link.href = repoUrl;
  else link.removeAttribute('href');
  if (focus && location.hash !== '#overview') {
    history.pushState(null, '', '#overview');
  }
  navigate();
  if (focus) {
    $('repo-title').tabIndex = -1;
    $('repo-title').focus();
  }
}

function changePeriod(period) {
  if (!validPeriod(period) || state.period === period) return;
  const showData = report.querySelector('.chart-table')?.open;
  state.period = period;
  render();
  if (showData && report.querySelector('.chart-table')) report.querySelector('.chart-table').open = true;
  report.querySelector('[data-period="' + period + '"]').focus({ preventScroll: true });
}

function setBusy(value) {
  $('analyze').disabled = value;
  cancel.hidden = !value;
  report.setAttribute('aria-busy', String(value));
}

function abortActive() {
  state.active?.abort();
  state.active = null;
  state.more = null;
  setBusy(false);
}

async function run(task, {
  error = message => status(message, 'error'),
  finish = () => {}
} = {}) {
  abortActive();
  const controller = new AbortController();
  state.active = controller;
  setBusy(true);
  try {
    await task(controller.signal);
  } catch (problem) {
    if (!controller.signal.aborted && state.active === controller) error(problem.message);
  } finally {
    if (state.active === controller) {
      state.active = null;
      state.more = null;
      setBusy(false);
      finish();
    }
  }
}

function analyze(raw) {
  if (state.active) return;
  const target = parseInput(raw);
  if (!target) {
    status('Введи owner/repo, ссылку на репозиторий или профиль GitHub.', 'error');
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  if (target.repo) {
    run(async signal => {
      const result = await client.analyze(target, signal, message => status(message));
      signal.throwIfAborted();
      loadReport(result, true);
      status(result.rateLimited ? 'Часть показателей недоступна из-за лимита запросов GitHub.' : '');
    });
    return;
  }
  status('Загружаем публичные репозитории ' + target.user + '…');
  run(async signal => {
    const data = await client.repositories(target.user, signal);
    signal.throwIfAborted();
    chooser = { user: target.user, ...data, message: '' };
    status();
    renderChooser();
    choiceDialog.showModal();
  });
}

function renderChooser() {
  const list = $('repositories-list');
  $('repositories-summary').textContent = 'Публичные репозитории ' + chooser.user;
  list.replaceChildren(...chooser.items.map(repo => {
    const control = button(repo.full_name, 'quiet repo-choice', () => {
      abortActive();
      chooser = null;
      choiceDialog.close();
      input.value = repo.full_name;
      analyze(repo.full_name);
    });
    if (repo.description) control.append(el('span', '', repo.description));
    return control;
  }));
  if (!chooser.items.length) list.append(el('p', 'empty', 'Публичные репозитории не найдены.'));
  if (chooser.message) {
    const message = el('p', 'form-error', chooser.message);
    message.setAttribute('role', 'alert');
    list.append(message);
  }
  if (chooser.next) {
    const control = button('Показать ещё репозитории', 'quiet', () => {
      control.disabled = true;
      const firstAdded = chooser.items.length;
      run(async signal => {
        const next = await client.repositories(chooser.user, signal, chooser.next);
        signal.throwIfAborted();
        chooser.items.push(...next.items);
        chooser.next = next.next;
        chooser.message = '';
      }, {
        error: message => { chooser.message = message; },
        finish: () => {
          renderChooser();
          (list.querySelectorAll('.repo-choice')[firstAdded] || list.querySelector('.button:last-child'))?.focus();
        }
      });
    });
    list.append(control);
  }
}

function loadMore(key) {
  const data = state.report[key];
  if (!data?.next || state.active) return;
  status('Загружаем следующую страницу…');
  run(async signal => {
    state.more = key;
    render();
    const next = await client.page(data.next, signal, key);
    signal.throwIfAborted();
    data.items.push(...next.items);
    data.next = next.next;
    status('Добавлено записей: ' + next.items.length + '.', 'success');
  }, {
    finish: () => {
      const restoreFocus = document.activeElement === document.body;
      render();
      if (restoreFocus) report.querySelector('[data-more="' + key + '"]')?.focus({ preventScroll: true });
    }
  });
}

function openDetails() {
  const score = scoreReport(state.report, state.settings);
  $('details-summary').textContent = score.profile + ' · ' + score.coverage + '% суммарного веса учтено.';
  const contents = score.rows.map(row => {
    let details = 'Данных недостаточно. Вес исключён из расчёта.';
    if (row.actual != null) {
      const actual = row.mode === 'bool' ? row.actual ? 'есть' : 'нет' :
        (row.lowerBound ? 'не менее ' : '') + number(row.actual) + ' ' + row.unit;
      const goal = row.mode === 'bool' ? 'наличие' : (row.mode === 'min' ? 'от ' : 'до ') + row.target + ' ' + row.unit;
      details = 'Факт: ' + actual + ' · цель: ' + goal + ' · ' + number(row.points) + ' из ' + row.weight + ' баллов.';
    }
    return el('div', 'detail-row', el('h3', '', row.label), el('p', '', details));
  });
  $('score-details').replaceChildren(...contents, el('p', 'muted', 'Оценка отражает формальные признаки. Наличие тестовых файлов не подтверждает прохождение тестов.'));
  $('details-dialog').showModal();
}

function renderSettings(settings) {
  $('settings-profile').value = settings.profile;
  const list = $('criteria-list');
  list.replaceChildren(...criteria.map(rule => {
    const item = settings.rules[rule.key];
    const enabled = el('input');
    enabled.type = 'checkbox';
    enabled.name = rule.key + '-enabled';
    enabled.checked = item.enabled;
    const label = el('label', '', enabled, rule.label);
    function numeric(field, title, max) {
      const control = el('input');
      control.type = 'number';
      control.min = 0;
      control.max = max;
      control.step = 1;
      control.required = true;
      control.name = rule.key + '-' + field;
      control.value = item[field];
      control.setAttribute('aria-label', title + ' для критерия «' + rule.label + '»');
      return el('label', 'field-label', title, control);
    }
    const target = rule.mode === 'bool'
      ? el('span', 'muted', 'Есть / нет')
      : numeric('target', rule.mode === 'min' ? 'Минимум' : 'Максимум', 10000);
    return el('div', 'criterion', label, target, numeric('weight', 'Вес', 100));
  }));
  $('settings-error').hidden = true;
}

function openSettings() {
  renderSettings(state.settings);
  settingsDialog.showModal();
}

function applySettings(event) {
  event.preventDefault();
  const form = event.target.elements;
  const settings = defaultSettings($('settings-profile').value);
  for (const rule of criteria) {
    settings.rules[rule.key] = {
      enabled: form.namedItem(rule.key + '-enabled').checked,
      target: rule.mode === 'bool' ? 1 : form.namedItem(rule.key + '-target').valueAsNumber,
      weight: form.namedItem(rule.key + '-weight').valueAsNumber
    };
  }
  if (!Object.values(settings.rules).some(rule => rule.enabled && rule.weight > 0)) {
    const error = $('settings-error');
    error.textContent = 'Включи хотя бы один критерий с весом больше нуля.';
    error.hidden = false;
    return;
  }
  state.settings = settings;
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    status('Профиль применён. Браузер не смог сохранить его для следующего открытия.');
  }
  settingsDialog.close();
  render();
}

for (const [key, profile] of Object.entries(profiles)) {
  const option = el('option', '', profile.label);
  option.value = key;
  $('settings-profile').append(option);
}
$('settings-profile').addEventListener('change', event => renderSettings(defaultSettings(event.target.value)));
$('reset-profile').addEventListener('click', () => renderSettings(defaultSettings($('settings-profile').value)));
$('settings-form').addEventListener('submit', applySettings);
$('open-settings').addEventListener('click', openSettings);
$('mobile-settings').addEventListener('click', openSettings);
$('search-form').addEventListener('submit', event => {
  event.preventDefault();
  analyze(input.value);
});
input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
cancel.addEventListener('click', () => {
  abortActive();
  render();
  status('Операция отменена.');
  input.focus();
});
$('load-demo').addEventListener('click', () => {
  abortActive();
  input.value = '';
  input.removeAttribute('aria-invalid');
  status();
  loadReport(demoReport(), true);
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    input.focus();
  }
});
window.addEventListener('hashchange', navigate);
choiceDialog.addEventListener('close', () => {
  if (!chooser || choiceDialog.open) return;
  abortActive();
  chooser = null;
});
loadReport(state.report);
