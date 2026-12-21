// Карточка заказа в ленте водителя: статус и кнопки действий.
const STATUS_LABELS = { assigned: 'Назначен', accepted: 'Принят', en_route: 'В пути', on_site: 'На объекте' };
const NEXT_STEP = {
  accepted: { action: 'en_route', label: 'В пути' },
  en_route: { action: 'on_site', label: 'На объекте' },
  on_site: { action: 'complete', label: 'Завершить' },
};

export function buildOrderCard(order, confirmOrderId) {
  const item = document.createElement('li');
  item.className = 'card order-card';
  const head = document.createElement('div');
  head.className = 'order-card__head';
  const title = document.createElement('h3');
  title.textContent = order.address;
  const chip = document.createElement('span');
  chip.className = 'status-pill';
  chip.textContent = STATUS_LABELS[order.status] || order.status;
  head.append(title, chip);
  const meta = document.createElement('p');
  meta.className = 'order-card__meta';
  meta.textContent = `Заказ ${order.id} · ${order.volumeM3} м³ · оплата наличными водителю`;

  item.append(head, meta, buildActions(order, confirmOrderId));
  return item;
}

function buildActions(order, confirmOrderId) {
  const box = document.createElement('div');
  box.className = 'order-actions';

  if (order.status === 'assigned' && confirmOrderId === order.id) {
    const text = document.createElement('p');
    text.className = 'order-confirm__text';
    text.textContent = 'Отказаться от заказа? Рейтинг снизится на 0.3, заказ уйдёт другой машине.';
    box.append(text,
      makeButton('Да, отказаться', 'refuse-confirm', order.id, 'btn btn--danger'),
      makeButton('Оставить', 'refuse-cancel', order.id, 'btn btn--ghost'));
    return box;
  }
  if (order.status === 'assigned') {
    box.append(
      makeButton('Принять', 'accept', order.id, 'btn btn--primary'),
      makeButton('Отказаться', 'refuse', order.id, 'btn btn--danger'),
    );
    return box;
  }
  const step = NEXT_STEP[order.status];
  if (step) {
    box.classList.add('order-actions--single');
    box.append(makeButton(step.label, step.action, order.id, 'btn btn--primary'));
  }
  return box;
}

function makeButton(label, action, orderId, className) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  Object.assign(button.dataset, { action, order: orderId });
  button.textContent = label;
  return button;
}
