import * as api from '../api.js';
import { navigate } from '../router.js';
import { getUser, saveDraft, subscribeData } from '../store.js';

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

export async function renderHistory(container) {
  const user = getUser();
  const [initialOrders, drivers] = await Promise.all([
    api.getOrdersByClient(user.id), api.getDrivers(),
  ]);
  let orders = initialOrders;
  let stopped = false;

  container.innerHTML = `
    <section class="section">
      <div class="section__head">
        <h1>История заказов</h1>
        <a class="btn btn--accent" href="#/order">Новый заказ</a>
      </div>
      <p class="hint">Кнопка «Повторить» откроет форму с прежними адресом и объёмом — цену увидите до оформления.</p>
      <div class="empty" id="history-empty" hidden>
        <h2>Заказов пока нет</h2>
        <p>Оформите первый заказ — он появится в истории.</p>
        <p><a class="btn btn--primary" href="#/order">Вызвать машину</a></p>
      </div>
      <ul class="history-list" id="history-list"></ul>
    </section>
  `;

  const list = document.getElementById('history-list');
  const empty = document.getElementById('history-empty');
  list.addEventListener('click', onRepeat);
  const unsubscribe = subscribeData(async (event) => {
    if (!event || event.key !== 'assenigo:orders') return;
    orders = await api.getOrdersByClient(user.id);
    if (!stopped) render();
  });
  render();

  return () => {
    stopped = true;
    unsubscribe();
    list.removeEventListener('click', onRepeat);
  };

  function render() {
    empty.hidden = orders.length > 0;
    list.replaceChildren(...orders.map(buildCard));
  }

  function buildCard(order) {
    const item = document.createElement('li');
    item.className = 'card order-card';

    const head = document.createElement('div');
    head.className = 'order-card__head';
    const title = document.createElement('h3');
    title.textContent = order.address;
    const status = document.createElement('span');
    status.className = 'status-pill';
    if (!ACTIVE_STATUSES.has(order.status)) status.classList.add('status-pill--busy');
    status.textContent = STATUS_LABELS[order.status] || order.status;
    head.append(title, status);

    const driver = drivers.find((itemDriver) => itemDriver.id === order.driverId);
    const meta = document.createElement('p');
    meta.className = 'order-card__meta';
    meta.textContent = [
      `Заказ ${order.id}`,
      `${order.volumeM3} м³`,
      formatDate(order.createdAt),
      order.price === null || order.price === undefined
        ? 'цена уточняется'
        : `${priceFormatter.format(order.price)} ₽`,
      driver ? `Водитель: ${driver.name}` : '',
    ].filter(Boolean).join(' · ');

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const trackLink = document.createElement('a');
    trackLink.className = 'btn btn--ghost';
    trackLink.href = `#/track/${order.id}`;
    trackLink.textContent = 'Открыть заказ';

    const repeatButton = document.createElement('button');
    repeatButton.type = 'button';
    repeatButton.className = 'btn btn--primary';
    repeatButton.dataset.repeat = order.id;
    repeatButton.textContent = 'Повторить';

    actions.append(trackLink, repeatButton);
    if (order.status === 'completed' && order.score === null) {
      const rateLink = document.createElement('a');
      rateLink.className = 'btn btn--accent';
      rateLink.href = `#/rate/${order.id}`;
      rateLink.textContent = 'Оценить';
      actions.append(rateLink);
    }

    item.append(head, meta, actions);
    return item;
  }

  function onRepeat(event) {
    const button = event.target.closest('[data-repeat]');
    if (!button) return;
    const order = orders.find((item) => item.id === button.dataset.repeat);
    if (!order) return;
    saveDraft({
      clientId: user.id,
      address: order.address,
      volumeM3: order.volumeM3,
      lat: order.lat,
      lng: order.lng,
    });
    navigate('/order');
  }
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
