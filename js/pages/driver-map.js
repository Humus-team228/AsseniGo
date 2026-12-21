// Карта водителя: машина, адрес активного заказа и линия маршрута.
import { createMap } from '../map.js';

const ACTIVE_STATUSES = ['assigned', 'accepted', 'en_route', 'on_site'];

export function createDriverMap(driver, orders) {
  const active = findActiveOrder(driver, orders);
  const api = createMap('drv-map', {
    drivers: [driver],
    center: mapCenter(driver, active),
    zoom: 12,
  });
  if (api) updateDriverMap(api, driver, orders);
  return api;
}

export function updateDriverMap(api, driver, orders) {
  if (!api) return;
  const active = findActiveOrder(driver, orders);
  api.setDrivers([driver]);
  if (active) {
    api.setPoint(active.lat, active.lng);
    api.setRoute(driver, active);
  } else {
    api.clearPoint();
    api.setRoute(null, null);
  }
  const note = document.getElementById('drv-route-note');
  if (note) {
    note.textContent = active
      ? `Маршрут до адреса: ${active.address}.`
      : 'Активного заказа нет — маршрут появится после назначения.';
  }
}

function findActiveOrder(driver, orders) {
  return (orders || []).find((order) => order.driverId === driver.id
    && ACTIVE_STATUSES.includes(order.status)
    && isCoord(order.lat) && isCoord(order.lng)) || null;
}

function mapCenter(driver, active) {
  if (active && isCoord(driver.lat) && isCoord(driver.lng)) {
    return [
      (Number(driver.lat) + Number(active.lat)) / 2,
      (Number(driver.lng) + Number(active.lng)) / 2,
    ];
  }
  if (active) return [Number(active.lat), Number(active.lng)];
  if (isCoord(driver.lat) && isCoord(driver.lng)) {
    return [Number(driver.lat), Number(driver.lng)];
  }
  return undefined;
}

function isCoord(value) {
  if (value === null || value === undefined || value === '') return false;
  return Number.isFinite(Number(value));
}
