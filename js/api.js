// Слой данных. Сейчас это seed-JSON + localStorage,
// позже те же async-функции можно заменить на запросы к серверу.
const KEYS = {
  services: 'assenigo:services',
  drivers: 'assenigo:drivers',
  clients: 'assenigo:clients',
  orders: 'assenigo:orders',
  tariffs: 'assenigo:tariffs',
  messages: 'assenigo:messages',
  complaints: 'assenigo:complaints',
  failures: 'assenigo:failures',
  supportCalls: 'assenigo:supportCalls',
};

const SEED_FILES = {
  services: 'services.json',
  drivers: 'drivers.json',
  clients: 'clients.json',
  orders: 'orders.json',
  tariffs: 'tariffs.json',
  complaints: 'complaints.json',
  failures: 'failures.json',
  supportCalls: 'supportCalls.json',
};

// Типы обращений оператора: какому типу соответствует новый статус заказа.
export const SUPPORT_TYPES = [
  { id: 'cancel', label: 'Отмена', status: 'cancelled' },
  { id: 'reschedule', label: 'Перенос', status: 'rescheduled' },
  { id: 'refund', label: 'Возврат', status: 'refunded' },
  { id: 'dispute', label: 'Спор', status: null },
];

const ACTIVE_STATUSES = new Set(['assigned', 'accepted', 'en_route', 'on_site']);

// tankFilledOrderId — внутреннее поле эмулятора: за какой заказ бак уже пополнен.
const SENSOR_FIELDS = ['lat', 'lng', 'tankPct', 'drainingUntil', 'tankFilledOrderId'];

// ДОПУЩЕНИЕ: отдельного admin.json нет в структуре проекта,
// поэтому тестовый админ задан константой.
const ADMIN_PHONE = '+7 900 000-00-99';
const ADMIN_USER = {
  id: 'admin-1',
  role: 'admin',
  name: 'Администратор',
  phone: ADMIN_PHONE,
};

let initPromise = null;

export function initApi() {
  if (!initPromise) initPromise = seedIfNeeded();
  return initPromise;
}

async function seedIfNeeded() {
  // Журнал сообщений стартует пустым: seed-файла для него нет.
  if (read(KEYS.messages, null) === null) write(KEYS.messages, []);

  const missing = Object.entries(SEED_FILES).filter(([name]) => read(KEYS[name], null) === null);
  if (missing.length === 0) return;

  const loaded = await Promise.all(
    missing.map(async ([name, file]) => {
      const response = await fetch(new URL(`../data/${file}`, import.meta.url));
      if (!response.ok) throw new Error(`Не удалось загрузить ${file}`);
      return [KEYS[name], await response.json()];
    }),
  );

  loaded.forEach(([key, data]) => {
    if (!write(key, data)) {
      throw new Error('Браузер не разрешает сохранить данные в localStorage');
    }
  });
}

export async function getServices() {
  return read(KEYS.services, []);
}

export async function getDrivers() {
  return read(KEYS.drivers, []);
}

export async function getClients() {
  return read(KEYS.clients, []);
}

export async function getTariffs() {
  return read(KEYS.tariffs, null);
}

export async function updateTariffs(patch) {
  const tariffs = await getTariffs();
  if (!tariffs) return null;

  const next = { ...tariffs, ...patch };
  if (!write(KEYS.tariffs, next)) {
    throw new Error('Не удалось сохранить тарифы в localStorage');
  }
  return next;
}

export async function getOrders() {
  return read(KEYS.orders, []);
}

export async function getOrdersByClient(clientId) {
  const orders = await getOrders();
  return orders
    .filter((order) => order.clientId === clientId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function getLatestOrderByClient(clientId) {
  const orders = await getOrdersByClient(clientId);
  return orders[0] || null;
}

export async function getOrderById(orderId) {
  const orders = await getOrders();
  return orders.find((order) => order.id === orderId) || null;
}

export async function createOrder(input) {
  const orders = await getOrders();
  const now = new Date().toISOString();
  const assigned = Boolean(input.driverId) && input.status === 'assigned';
  const history = [{ status: 'new', at: now }];
  if (assigned) history.push({ status: 'assigned', at: now });

  const order = {
    id: makeOrderId(),
    clientId: input.clientId,
    driverId: assigned ? input.driverId : null,
    address: String(input.address || '').trim(),
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    volumeM3: Number(input.volumeM3),
    status: assigned ? 'assigned' : 'new',
    assignment: assigned ? input.assignment || null : null,
    price: input.price ?? null,
    priceBreakdown: input.priceBreakdown ?? null,
    discountPct: input.discountPct ?? 0,
    score: null,
    createdAt: now,
    history,
    supportNote: String(input.supportNote || ''),
  };

  orders.unshift(order);
  if (!write(KEYS.orders, orders)) {
    throw new Error('Не удалось сохранить заказ в localStorage');
  }
  await notifyStatus(order);
  return order;
}

export async function updateOrder(orderId, patch) {
  const orders = await getOrders();
  const index = orders.findIndex((order) => order.id === orderId);
  if (index === -1) return null;

  const next = { ...orders[index], ...patch };
  orders[index] = next;
  if (!write(KEYS.orders, orders)) {
    throw new Error('Не удалось обновить заказ в localStorage');
  }
  return next;
}

// Меняет статус, дописывает шаг в историю и пишет сообщение в журнал.
export async function setOrderStatus(orderId, status, patch = {}) {
  const orders = await getOrders();
  const order = orders.find((item) => item.id === orderId);
  if (!order) return null;

  const at = new Date().toISOString();
  const next = await updateOrder(orderId, {
    ...patch,
    status,
    history: [...(Array.isArray(order.history) ? order.history : []), { status, at }],
  });
  if (next) await notifyStatus(next);
  return next;
}

// Ставит машину на заказ, помечает её занятой и пишет шаг в историю.
export async function assignOrder(orderId, driverId, assignment) {
  const order = await setOrderStatus(orderId, 'assigned', {
    driverId,
    assignment: assignment || null,
  });
  if (order && driverId) await updateDriver(driverId, { status: 'busy' });
  return order;
}

export async function updateDriver(driverId, patch) {
  const drivers = await getDrivers();
  const index = drivers.findIndex((driver) => driver.id === driverId);
  if (index === -1) return null;

  const next = { ...drivers[index], ...patch };
  drivers[index] = next;
  if (!write(KEYS.drivers, drivers)) {
    throw new Error('Не удалось обновить водителя в localStorage');
  }
  return next;
}

export async function updateClient(clientId, patch) {
  const clients = await getClients();
  const index = clients.findIndex((client) => client.id === clientId);
  if (index === -1) return null;

  const next = { ...clients[index], ...patch };
  clients[index] = next;
  if (!write(KEYS.clients, clients)) {
    throw new Error('Не удалось обновить клиента в localStorage');
  }
  return next;
}

// Симулятор меняет только датчики, чтобы не затереть действия водителя.
export async function saveDriverSensors(patches) {
  if (!Array.isArray(patches) || patches.length === 0) return false;
  const byId = new Map(patches.map((patch) => [patch.id, patch]));
  const drivers = await getDrivers();
  let changed = false;

  const next = drivers.map((driver) => {
    const patch = byId.get(driver.id);
    if (!patch) return driver;

    const updated = { ...driver };
    SENSOR_FIELDS.forEach((field) => {
      if (patch[field] !== undefined && patch[field] !== driver[field]) {
        updated[field] = patch[field];
        changed = true;
      }
    });
    return updated;
  });

  if (!changed) return false;
  if (!write(KEYS.drivers, next)) {
    throw new Error('Не удалось сохранить данные датчиков');
  }
  return true;
}

// ---------- Журнал сообщений (СМС/Telegram — заглушки) ----------

export async function getMessages() {
  return read(KEYS.messages, []);
}

export async function getComplaints() {
  return read(KEYS.complaints, []);
}

export async function getFailures() {
  return read(KEYS.failures, []);
}

export async function getSupportCalls() {
  return read(KEYS.supportCalls, []);
}

// Обращение оператора: запись в supportCalls, смена статуса заказа
// (для спора статус не меняется) и запись в журнал сообщений.
export async function createSupportCall(input) {
  const clientId = String((input && input.clientId) || '');
  const orderId = String((input && input.orderId) || '');
  const typeId = String((input && input.type) || '');
  const comment = String((input && input.comment) || '').trim();
  const type = SUPPORT_TYPES.find((item) => item.id === typeId);
  if (!clientId || !orderId || !type || !comment) {
    throw new Error('Заполните все поля обращения.');
  }

  const [calls, order, clients] = await Promise.all([
    getSupportCalls(), getOrderById(orderId), getClients(),
  ]);
  if (!order) throw new Error('Заказ не найден.');

  const call = {
    id: makeSupportCallId(),
    clientId,
    orderId,
    type: type.id,
    comment,
    status: 'registered',
    createdAt: new Date().toISOString(),
  };
  calls.unshift(call);
  if (!write(KEYS.supportCalls, calls)) {
    throw new Error('Не удалось сохранить обращение в localStorage');
  }

  const note = [
    order.supportNote,
    `Обращение (${type.label.toLowerCase()}): ${comment}`,
  ].filter(Boolean).join('\n');

  if (type.status) {
    await setOrderStatus(orderId, type.status, { supportNote: note });
    // Отменённый/перенесённый заказ больше не держит машину занятой.
    if (ACTIVE_STATUSES.has(order.status) && order.driverId) {
      await updateDriver(order.driverId, { status: 'free' });
    }
  } else {
    await updateOrder(orderId, { supportNote: note });
  }

  const client = clients.find((item) => item.id === clientId);
  await writeMessage(
    'support',
    client ? client.phone : '',
    `Обращение (${type.label.toLowerCase()}): ${comment}`,
    orderId,
  );
  return call;
}

// Реальных отправок нет: только запись в журнал. state = 'logged'.
export async function writeMessage(channel, to, text, orderId) {
  const messages = await getMessages();
  const message = {
    id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    channel,
    to,
    text,
    orderId: orderId || null,
    at: new Date().toISOString(),
    state: 'logged',
  };
  messages.unshift(message);
  if (!write(KEYS.messages, messages)) {
    throw new Error('Не удалось записать сообщение в журнал');
  }
  return message;
}

// Тексты статусов для клиента. Telegram водителю — только о новом заказе.
const STATUS_TEXT = {
  new: 'Заказ принят, подбираем свободную машину.',
  assigned: 'Машина назначена, водитель скоро подтвердит.',
  accepted: 'Водитель принял заказ.',
  en_route: 'Машина выехала к вам.',
  on_site: 'Машина на объекте, идёт откачка.',
  completed: 'Заказ выполнен. Спасибо! Оцените водителя.',
  rejected: 'Водитель отказался, подбираем другую машину.',
  cancelled: 'Заказ отменён оператором.',
  rescheduled: 'Заказ перенесён оператором.',
  refunded: 'По заказу оформлен возврат.',
};

// Вызывается при каждой смене статуса: СМС клиенту, Telegram водителю.
async function notifyStatus(order) {
  const text = STATUS_TEXT[order.status];
  if (!text) return;

  const clients = await getClients();
  const client = clients.find((item) => item.id === order.clientId);
  if (client) {
    await writeMessage('sms', client.phone, `АссениGo: ${text}`, order.id);
  }

  if (order.status === 'assigned' && order.driverId) {
    const drivers = await getDrivers();
    const driver = drivers.find((item) => item.id === order.driverId);
    if (driver) {
      await writeMessage(
        'telegram',
        driver.phone,
        `Новый заказ ${order.id}: ${order.address}, ${order.volumeM3} м³.`,
        order.id,
      );
    }
  }
}

export async function findUserByPhone(phone) {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  if (digits === normalizePhone(ADMIN_PHONE)) return { ...ADMIN_USER };

  const clients = await getClients();
  const client = clients.find((item) => normalizePhone(item.phone) === digits);
  if (client) {
    return { id: client.id, role: 'client', name: client.name, phone: client.phone };
  }

  const drivers = await getDrivers();
  const driver = drivers.find((item) => normalizePhone(item.phone) === digits);
  if (driver) {
    return { id: driver.id, role: 'driver', name: driver.name, phone: driver.phone };
  }

  return null;
}

export function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) return `7${digits.slice(1)}`;
  if (digits.length === 10) return `7${digits}`;
  return digits;
}

function makeOrderId() {
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 6);
  return `ord-${stamp}-${random}`;
}

function makeSupportCallId() {
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 6);
  return `sup-${stamp}-${random}`;
}

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    // Сообщаем открытым экранам этой же вкладки; другие вкладки получат storage.
    window.dispatchEvent(new CustomEvent('assenigo:datachange', { detail: { key } }));
    return true;
  } catch {
    return false;
  }
}
