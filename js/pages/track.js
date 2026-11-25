import * as api from '../api.js';
import { createMap } from '../map.js';
import { getUser, subscribeData } from '../store.js';

const SUPPORT_PHONE = '8 800 000-00-00';
const SUPPORT_TEL = '88000000000';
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
const ACTIVE_STATUSES = new Set(['new', 'assigned', 'accepted', 'en_route', 'on_site']);
const priceFormatter = new Intl.NumberFormat('ru-RU');

export async function renderTrack(container, params) {
  const user = getUser();
  let order = await api.getOrderById(params.id);
  if (!order || order.clientId !== user.id) {
    container.innerHTML = `
      <section class="empty">
        <h2>Заказ не найден</h2>
        <p>Проверьте ссылку или вернитесь на главную.</p>
        <p><a class="btn btn--ghost" href="#/">На главную</a></p>
      </section>
    `;
    return;
  }

  let driver = await loadDriver(order.driverId);
  let stopped = false;

  container.innerHTML = `
    <section class="section">
      <h1>Где машина</h1>
      <p class="order-id" id="track-id"></p>
      <div class="card">
        <dl class="summary">
          <div class="summary__row"><dt>Статус</dt><dd><span class="status-pill" id="track-status"></span></dd></div>
          <div class="summary__row"><dt>Адрес</dt><dd id="track-address"></dd></div>
          <div class="summary__row"><dt>Объём</dt><dd id="track-volume"></dd></div>
          <div class="summary__row"><dt>Стоимость</dt><dd id="track-price"></dd></div>
          <div class="summary__row"><dt>Оплата</dt><dd>Наличными водителю</dd></div>
        </dl>
      </div>
      <div class="map-wrap section">
        <div id="track-map" class="map"><div class="map-loading">Загружаем карту…</div></div>
      </div>
      <div class="map-legend">
        <span class="legend-item"><span class="legend-dot legend-dot--busy"></span>Ваша машина</span>
        <span class="demo-badge">Демо: данные датчика — эмуляция</span>
      </div>
      <p class="hint" id="track-driver-note"></p>
      <div class="card section" id="track-driver" hidden>
        <div class="section__head">
          <h2>Водитель</h2>
          <span class="demo-badge">Демо: данные датчика — эмуляция</span>
        </div>
        <dl class="summary">
          <div class="summary__row"><dt>Машина</dt><dd id="track-driver-name"></dd></div>
          <div class="summary__row"><dt>Рейтинг</dt><dd id="track-rating"></dd></div>
          <div class="summary__row"><dt>Бак</dt><dd id="track-tank-value"></dd></div>
        </dl>
        <div class="meter" aria-hidden="true"><span class="meter__fill" id="track-tank-fill"></span></div>
        <p class="hint" id="track-tank-note"></p>
      </div>
      <section class="section">
        <h2>История статусов</h2>
        <ol class="timeline" id="track-timeline"></ol>
      </section>
      <div class="track-actions" id="track-cta"></div>
      <div class="support-note">
        Отмена и споры — только по телефону поддержки: ${SUPPORT_PHONE}.
      </div>
      <p class="section"><a class="btn btn--primary btn--block" href="tel:${SUPPORT_TEL}">Позвонить в поддержку</a></p>
    </section>
  `;

  setText('track-id', `Заказ ${order.id}`);
  setText('track-address', order.address);
  setText('track-volume', `${order.volumeM3} м³`);

  // Number(null) === 0, поэтому отсутствие точки проверяем явно.
  const hasPoint = isCoord(order.lat) && isCoord(order.lng);
  const mapApi = createMap('track-map', {
    drivers: driver ? [driver] : [],
    point: hasPoint ? { lat: order.lat, lng: order.lng } : null,
    center: hasPoint ? [Number(order.lat), Number(order.lng)] : undefined,
    zoom: 13,
  });

  updateStatus();
  updateDriver();

  // Маркер двигается сам: sim.js обновляет координаты, экран подписан на данные.
  const unsubscribe = subscribeData(onData);
  return () => {
    stopped = true;
    unsubscribe();
    if (mapApi) mapApi.destroy();
  };

  async function loadDriver(driverId) {
    if (!driverId) return null;
    return (await api.getDrivers()).find((item) => item.id === driverId) || null;
  }

  function updateStatus() {
    const pill = document.getElementById('track-status');
    pill.textContent = STATUS_LABELS[order.status] || order.status;
    pill.classList.toggle('status-pill--busy', !ACTIVE_STATUSES.has(order.status));
    setText('track-price', order.price !== null
      ? `${priceFormatter.format(order.price)} ₽`
      : 'уточнит оператор');
    renderTimeline();
    renderCta();
  }

  function renderTimeline() {
    const list = document.getElementById('track-timeline');
    const history = Array.isArray(order.history) ? order.history : [];
    list.innerHTML = '';
    history.forEach((step, index) => {
      const item = document.createElement('li');
      if (index === history.length - 1) item.className = 'timeline__current';
      const label = document.createElement('span');
      label.className = 'timeline__label';
      label.textContent = STATUS_LABELS[step.status] || step.status;
      const time = document.createElement('span');
      time.className = 'timeline__time';
      time.textContent = formatTime(step.at);
      item.append(label, document.createElement('br'), time);
      list.append(item);
    });
  }

  function renderCta() {
    const box = document.getElementById('track-cta');
    box.innerHTML = '';
    if (order.status === 'completed' && order.score === null) {
      const link = document.createElement('a');
      link.className = 'btn btn--accent btn--block';
      link.href = `#/rate/${order.id}`;
      link.textContent = 'Оценить водителя';
      box.append(link);
      return;
    }
    if (order.score !== null) {
      const text = document.createElement('p');
      text.className = 'hint';
      text.textContent = `Ваша оценка: ${order.score} из 5. Спасибо!`;
      box.append(text);
    }
  }

  function updateDriver() {
    const card = document.getElementById('track-driver');
    const note = document.getElementById('track-driver-note');
    if (!driver) {
      card.hidden = true;
      note.textContent = order.driverId
        ? 'Данные машины временно недоступны.'
        : 'Система подбирает машину: как только она назначится, маркер появится на карте.';
      if (mapApi) mapApi.setDrivers([]);
      return;
    }
    card.hidden = false;
    note.textContent = '';
    setText('track-driver-name', `${driver.name} · ${driver.plate}`);
    setText('track-rating', `${Number(driver.rating || 0).toFixed(1)} из 5`);
    const tank = Math.round(Number(driver.tankPct) || 0);
    setText('track-tank-value', `${tank} %`);
    const fill = document.getElementById('track-tank-fill');
    fill.style.width = `${Math.min(100, tank)}%`;
    fill.classList.toggle('meter__fill--full', tank >= 100);
    // Правило: машина с баком 100 % скрыта с карты, пока не сольёт.
    setText('track-tank-note', tank >= 100 || driver.blocked
      ? 'Машина на сливе — временно скрыта с карты, скоро вернётся.'
      : '');
    if (mapApi) mapApi.setDrivers([driver]);
  }

  async function onData(event) {
    if (stopped) return;
    if (event && event.key === 'assenigo:drivers') {
      if (!order.driverId) return;
      driver = await loadDriver(order.driverId);
      if (!stopped) updateDriver();
      return;
    }
    if (event && event.key === 'assenigo:orders') {
      const fresh = await api.getOrderById(order.id);
      if (!fresh || stopped) return;
      order = fresh;
      driver = await loadDriver(order.driverId);
      if (stopped) return;
      updateStatus();
      updateDriver();
    }
  }
}

function setText(id, value) {
  const node = document.getElementById(id);
  if (node) node.textContent = value;
}

function isCoord(value) {
  if (value === null || value === undefined || value === '') return false;
  return Number.isFinite(Number(value));
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
