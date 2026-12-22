// Разметка вкладок админки. Данные из localStorage экранируются перед выводом.
import { SUPPORT_TYPES } from '../api.js';

const STATUS_LABELS = {
  new: 'Ожидает назначения',
  assigned: 'Машина назначена',
  accepted: 'Водитель принял',
  en_route: 'В пути',
  on_site: 'На объекте',
  completed: 'Выполнен',
  rejected: 'Отказ водителя',
  cancelled: 'Отменён',
  rescheduled: 'Перенесён',
  refunded: 'Возврат',
};
const CHANNEL_LABELS = { sms: 'СМС', telegram: 'Telegram', support: 'Обращение' };
const COMPLAINT_STATUS = { open: 'Открыта', resolved: 'Решена' };
const FAILURE_STATUS = { open: 'Открыта', resolved: 'Устранена' };
const CALL_STATUS = { registered: 'Зарегистрировано' };
const WEATHER_LABELS = { clear: 'Ясно', rain: 'Дождь', snow: 'Снег', frost: 'Мороз' };
const TYPE_LABELS = Object.fromEntries(SUPPORT_TYPES.map((type) => [type.id, type.label]));
const priceFormatter = new Intl.NumberFormat('ru-RU');
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const ADMIN_TABS = [
  { id: 'orders', label: 'Заказы', render: renderOrders },
  { id: 'drivers', label: 'Водители', render: renderDrivers },
  { id: 'clients', label: 'Клиенты', render: renderClients },
  { id: 'complaints', label: 'Жалобы', render: renderComplaints },
  { id: 'failures', label: 'Сбои', render: renderFailures },
  { id: 'messages', label: 'Сообщения', render: renderMessages },
  { id: 'tariffs', label: 'Тарифы', render: renderTariffs },
  { id: 'support', label: 'Обращения', render: renderSupport },
];

export function buildOrderOptions(orders, clientId) {
  const own = (orders || [])
    .filter((order) => order.clientId === clientId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (own.length === 0) return '<option value="">У клиента нет заказов</option>';
  return own.map((order) => {
    const status = STATUS_LABELS[order.status] || order.status;
    const label = `${order.id} · ${order.address} · ${order.volumeM3} м³ · ${status}`;
    return `<option value="${esc(order.id)}">${esc(label)}</option>`;
  }).join('');
}

export function renderSupportCalls(data) {
  const calls = sortedDesc(data.supportCalls);
  const clients = byId(data.clients);
  const rows = calls.map((call) => [
    esc(formatDate(call.createdAt)),
    esc(clients.get(call.clientId)?.name || call.clientId || '—'),
    esc(call.orderId || '—'),
    esc(TYPE_LABELS[call.type] || call.type),
    esc(call.comment),
    esc(CALL_STATUS[call.status] || call.status || '—'),
  ]);
  return table('Журнал обращений', ['Дата', 'Клиент', 'Заказ', 'Тип', 'Комментарий', 'Статус'], rows);
}

function renderOrders(data) {
  const clients = byId(data.clients);
  const drivers = byId(data.drivers);
  const rows = sortedDesc(data.orders).map((order) => [
    esc(order.id),
    esc(formatDate(order.createdAt)),
    esc(clients.get(order.clientId)?.name || order.clientId || '—'),
    esc(order.address),
    esc(`${order.volumeM3} м³`),
    esc(STATUS_LABELS[order.status] || order.status),
    esc(drivers.get(order.driverId)?.name || '—'),
    esc(order.price === null || order.price === undefined ? '—' : money(order.price)),
    esc(order.supportNote || '—'),
  ]);
  return table('Заказы', [
    'Заказ', 'Дата', 'Клиент', 'Адрес', 'Объём', 'Статус', 'Водитель', 'Стоимость', 'Заметка',
  ], rows);
}

function renderDrivers(data) {
  const rows = (data.drivers || []).map((driver) => {
    const tank = Math.round(Number(driver.tankPct) || 0);
    const blockedLabel = driver.blocked ? 'Заблокирован' : 'Активен';
    const actionLabel = driver.blocked ? 'Разблокировать' : 'Заблокировать';
    const actionClass = driver.blocked ? 'btn--ghost' : 'btn--danger'; const actionName = driver.blocked ? 'unblock-driver' : 'block-driver';
    const action = `<button type="button" class="btn ${actionClass} btn--sm"
      data-driver-action="${actionName}" data-driver-id="${esc(driver.id)}">${esc(actionLabel)}</button>`;
    return [
      esc(driver.name),
      esc(driver.phone),
      esc(driver.plate),
      esc(Number(driver.rating || 0).toFixed(1)),
      esc(String(Number(driver.refusals) || 0)),
      esc(tank >= 100 ? `${tank} % · слив` : `${tank} %`),
      esc(driver.status === 'busy' ? 'На заказе' : 'Свободен'),
      esc(blockedLabel),
      action,
    ];
  });
  return table('Водители', [
    'Водитель', 'Телефон', 'Машина', 'Рейтинг', 'Отказы', 'Бак', 'Статус', 'Доступ', 'Действие',
  ], rows);
}

function renderClients(data) {
  const counts = new Map();
  (data.orders || []).forEach((order) => {
    counts.set(order.clientId, (counts.get(order.clientId) || 0) + 1);
  });
  const rows = (data.clients || []).map((client) => [
    esc(client.name),
    esc(client.phone),
    esc(String(Number(client.completedOrders) || 0)),
    esc(String(counts.get(client.id) || 0)),
    esc(client.id),
  ]);
  return table('Клиенты', ['Имя', 'Телефон', 'Завершено заказов', 'Всего заказов', 'ID'], rows);
}

function renderComplaints(data) {
  const clients = byId(data.clients);
  const rows = sortedDesc(data.complaints).map((item) => [
    esc(formatDate(item.createdAt)),
    esc(clients.get(item.clientId)?.name || item.clientId || '—'),
    esc(item.orderId || '—'),
    esc(item.text),
    esc(COMPLAINT_STATUS[item.status] || item.status || '—'),
  ]);
  return table('Жалобы', ['Дата', 'Клиент', 'Заказ', 'Текст', 'Статус'], rows);
}

function renderFailures(data) {
  const rows = sortedDesc(data.failures).map((item) => [
    esc(formatDate(item.createdAt)),
    esc(item.type || '—'),
    esc(item.orderId || '—'),
    esc(item.description || '—'),
    esc(FAILURE_STATUS[item.status] || item.status || '—'),
  ]);
  return table('Сбои', ['Дата', 'Тип', 'Заказ', 'Описание', 'Статус'], rows);
}

function renderMessages(data) {
  const rows = sortedDesc(data.messages).map((item) => [
    esc(formatDate(item.at)),
    esc(CHANNEL_LABELS[item.channel] || item.channel || '—'),
    esc(item.to || '—'),
    esc(item.text || '—'),
    esc(item.orderId || '—'),
    esc(item.state === 'logged' ? 'Запись в журнал' : item.state || '—'),
  ]);
  return `
    <div class="section__head">
      <h2>Журнал сообщений</h2>
      <span class="demo-badge">СМС/Telegram: запись в журнал</span>
    </div>
    <p class="hint">Реальных отправок нет — здесь видны все записи журнала.</p>
    ${table('Сообщения', ['Время', 'Канал', 'Кому', 'Текст', 'Заказ', 'Состояние'], rows)}
  `;
}

function renderTariffs(data, options = {}) {
  const tariffs = data.tariffs;
  if (!tariffs) {
    return '<div class="empty"><h2>Тарифы недоступны</h2><p>Проверьте seed-файл data/tariffs.json.</p></div>';
  }
  const canEdit = Boolean(options.canEditCoefficients);
  const weatherOptions = Object.entries(WEATHER_LABELS).map(([value, label]) =>
    `<option value="${esc(value)}"${tariffs.weather === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const tierRows = (tariffs.kmTiers || []).map((tier, index) => [
    esc(String(index + 1)),
    esc(tier.upToKm === null || tier.upToKm === undefined ? 'свыше' : `до ${tier.upToKm} км`),
    esc(`${tier.pricePerKm} ₽/км`),
  ]);
  const summary = [
    ['База', `${tariffs.baseFee} ₽`],
    ['За м³', `${tariffs.perM3} ₽`],
    ['Погода', coefList(tariffs.weatherCoef, WEATHER_LABELS)],
    ['Рейтинг', `высокий ≥ 4.5: ×${tariffs.ratingCoef?.high} · средний: ×${tariffs.ratingCoef?.mid} · низкий: ×${tariffs.ratingCoef?.low}`],
    ['Загруженность', `низкая: ×${tariffs.loadCoef?.low} · средняя: ×${tariffs.loadCoef?.mid} · высокая: ×${tariffs.loadCoef?.high}`],
    ['Порог блокировки', String(tariffs.blockThreshold)],
    ['Скидка', `${tariffs.discountPct} % на каждый ${tariffs.discountEvery}-й заказ`],
  ].map(([label, value]) =>
    `<div class="summary__row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');

  return `
    <div class="card">
      <div class="section__head">
        <h2>Тарифы</h2>
        <span class="status-pill">Только просмотр</span>
      </div>
      <p class="hint">Коэффициенты не редактируются: FEATURES.editCoefficients = ${esc(String(canEdit))}.</p>
      <dl class="summary">${summary}</dl>
    </div>
    <div class="card section">
      <h2>Километровая шкала</h2>
      ${table('Километровая шкала', ['Шаг', 'Дальность', 'Цена'], tierRows)}
    </div>
    <div class="card section">
      <div class="field">
        <label class="label" for="admin-weather">Погода для расчёта цены</label>
        <select class="input" id="admin-weather">${weatherOptions}</select>
        <p class="hint">Общий переключатель: влияет на цену в форме заказа клиента.</p>
      </div>
    </div>
  `;
}

function renderSupport(data) {
  const clients = data.clients || [];
  const clientOptions = clients.length
    ? clients.map((client) =>
      `<option value="${esc(client.id)}">${esc(`${client.name} · ${client.phone}`)}</option>`).join('')
    : '<option value="">Нет клиентов</option>';
  const typeOptions = SUPPORT_TYPES.map((type) =>
    `<option value="${esc(type.id)}">${esc(type.label)}</option>`).join('');
  const firstClientId = clients[0] ? clients[0].id : '';
  const orders = data.orders || [];

  return `
    <section class="card">
      <h2>Новое обращение</h2>
      <p class="hint">Отмена, перенос и возврат меняют статус заказа; спор сохраняет статус и комментарий.</p>
      <form id="support-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="support-client">Клиент</label>
            <select class="input" id="support-client" name="clientId" required>${clientOptions}</select>
          </div>
          <div class="field">
            <label class="label" for="support-order">Заказ</label>
            <select class="input" id="support-order" name="orderId" required>
              ${buildOrderOptions(orders, firstClientId)}
            </select>
          </div>
          <div class="field">
            <label class="label" for="support-type">Тип обращения</label>
            <select class="input" id="support-type" name="type" required>${typeOptions}</select>
          </div>
          <div class="field field--wide">
            <label class="label" for="support-comment">Комментарий</label>
            <textarea class="input" id="support-comment" name="comment" rows="3"
              placeholder="Что случилось и что нужно сделать" required></textarea>
          </div>
        </div>
        <p class="form-error" id="support-error" role="alert"></p>
        <button class="btn btn--primary" id="support-submit" type="submit">Зарегистрировать обращение</button>
      </form>
    </section>
    <section class="section">
      <div class="section__head"><h2>Журнал обращений</h2></div>
      <div id="support-calls-wrap">${renderSupportCalls(data)}</div>
    </section>
  `;
}

function table(label, headers, rows) {
  const head = headers.map((header) => `<th scope="col">${esc(header)}</th>`).join('');
  const body = rows.length
    ? rows.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')
    : `<tr><td class="data-table__empty" colspan="${headers.length}">Записей пока нет</td></tr>`;
  return `
    <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}">
      <table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    </div>
  `;
}

function coefList(map, labels) {
  return Object.entries(map || {}).map(([key, value]) =>
    `${labels[key] || key} ×${value}`).join(' · ');
}

function sortedDesc(list) {
  return [...(Array.isArray(list) ? list : [])]
    .sort((a, b) => new Date(b.createdAt || b.at) - new Date(a.createdAt || a.at));
}

function byId(list) {
  return new Map((Array.isArray(list) ? list : []).map((item) => [item.id, item]));
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function money(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${priceFormatter.format(number)} ₽` : '—';
}

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[&<>"']/g, (char) => ESCAPES[char]);
}
