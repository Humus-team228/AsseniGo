// Расчёт цены: чистая функция без DOM и localStorage.
// Итог = округление((база + км) × погода × рейтинг × загруженность) − скидка.
// Разбивка хранит надбавки в рублях, чтобы сумма строк всегда равнялась итогу.
import { distanceKm } from './dispatch.js';
import { calcDiscountPct } from './rating.js';

// ДОПУЩЕНИЕ: убывающая километровая шкала (PLAN.md §8), если в тарифах её нет.
const DEFAULT_KM_TIERS = [
  { upToKm: 10, pricePerKm: 40 },
  { upToKm: 30, pricePerKm: 30 },
  { upToKm: null, pricePerKm: 22 },
];

// order — заказ или черновик { lat, lng, volumeM3 }; driver может быть null.
// context = { drivers, completedOrders } — для загруженности и скидки.
export function calcPrice(order, driver, tariffs, context = {}) {
  if (!tariffs) return null;

  const volume = readNumber(order && order.volumeM3);
  const base = Math.round(readNumber(tariffs.baseFee) + readNumber(tariffs.perM3) * volume);
  const distance = measureDistance(order, driver);
  const km = Math.round(calcKmCost(distance, tariffs.kmTiers));
  const subtotal = base + km;

  const coefficients = {
    weather: pickWeatherCoef(tariffs),
    rating: pickRatingCoef(driver, tariffs),
    load: pickLoadCoef(context.drivers, tariffs),
  };

  // Коэффициенты применяем по шагам с округлением, последняя строка
  // доводит сумму до точного итога по формуле — расшифровка сходится.
  const afterWeather = Math.round(subtotal * coefficients.weather);
  const afterRating = Math.round(afterWeather * coefficients.rating);
  const beforeDiscount = Math.round(
    subtotal * coefficients.weather * coefficients.rating * coefficients.load,
  );

  const discountPct = calcDiscountPct(context.completedOrders, tariffs);
  const discount = Math.round((beforeDiscount * discountPct) / 100);

  return {
    price: beforeDiscount - discount,
    breakdown: {
      base,
      km,
      weather: afterWeather - subtotal,
      rating: afterRating - afterWeather,
      load: beforeDiscount - afterRating,
      discount,
    },
    discountPct,
    distanceKm: distance === null ? null : Math.round(distance * 10) / 10,
    coefficients,
  };
}

// Расстояние считаем, только когда есть и точка заказа, и координаты машины.
function measureDistance(order, driver) {
  if (!order || !driver) return null;
  if (!isPoint(order) || !isPoint(driver)) return null;
  return distanceKm(order, driver);
}

// Километры по убывающей шкале: первые 10 км дороже, дальше дешевле.
function calcKmCost(distance, tiers) {
  if (distance === null || distance <= 0) return 0;
  const list = Array.isArray(tiers) && tiers.length > 0 ? tiers : DEFAULT_KM_TIERS;
  let cost = 0;
  let lower = 0;

  for (const tier of list) {
    const upper = tier.upToKm === null || tier.upToKm === undefined ? Infinity : Number(tier.upToKm);
    const portion = Math.min(distance, upper) - lower;
    if (portion > 0) cost += portion * readNumber(tier.pricePerKm);
    if (distance <= upper) break;
    lower = upper;
  }
  return cost;
}

function pickWeatherCoef(tariffs) {
  const table = tariffs.weatherCoef || {};
  const value = Number(table[tariffs.weather]);
  return Number.isFinite(value) ? value : 1;
}

// Рейтинг ≥ 4.5 — повышающий, 4.0–4.49 — нейтральный, ниже — понижающий.
function pickRatingCoef(driver, tariffs) {
  const table = tariffs.ratingCoef || {};
  if (!driver) return readNumber(table.mid, 1);
  const rating = readNumber(driver.rating);
  if (rating >= 4.5) return readNumber(table.high, 1.05);
  if (rating >= 4) return readNumber(table.mid, 1);
  return readNumber(table.low, 0.95);
}

// ДОПУЩЕНИЕ: занятая машина — со status 'busy'; доля считается по всем машинам.
function pickLoadCoef(drivers, tariffs) {
  const table = tariffs.loadCoef || {};
  const list = Array.isArray(drivers) ? drivers : [];
  if (list.length === 0) return readNumber(table.low, 1);
  const busy = list.filter((driver) => driver && driver.status === 'busy').length;
  const share = busy / list.length;
  if (share < 0.3) return readNumber(table.low, 1);
  if (share <= 0.6) return readNumber(table.mid, 1.1);
  return readNumber(table.high, 1.2);
}

function isPoint(value) {
  return isCoord(value.lat) && isCoord(value.lng);
}

// Number(null) === 0, поэтому null/undefined/'' отсекаем до проверки на число.
function isCoord(value) {
  if (value === null || value === undefined || value === '') return false;
  return Number.isFinite(Number(value));
}

function readNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
