// Флаги функций прототипа (PLAN.md §3–4).
export const FEATURES = Object.freeze({
  // Заказ оформляется только «сейчас», выбор времени скрыт.
  scheduleOrder: false,
  // Админ смотрит тарифы, но не редактирует коэффициенты.
  editCoefficients: false,
});
