import * as api from '../api.js';
import { applyClientScore } from '../logic/rating.js';
import { getUser } from '../store.js';

// ДОПУЩЕНИЕ: запасной порог блокировки, основное значение лежит в tariffs.json.
const DEFAULT_THRESHOLD = 3.5;

export async function renderRate(container, params) {
  const user = getUser();
  const order = await api.getOrderById(params.id);

  if (!order || order.clientId !== user.id) {
    renderEmpty(container, 'Заказ не найден', 'Проверьте ссылку или вернитесь на главную.', { href: '#/', label: 'На главную' });
    return;
  }
  if (order.status !== 'completed' || !order.driverId) {
    renderEmpty(container, 'Оценка пока недоступна', 'Оценить водителя можно после выполнения заказа.', { href: `#/track/${order.id}`, label: 'К заказу' });
    return;
  }
  const driver = (await api.getDrivers()).find((item) => item.id === order.driverId) || null;
  if (!driver) {
    renderEmpty(container, 'Водитель не найден', 'Данные машины недоступны, обратитесь в поддержку.');
    return;
  }
  if (order.score !== null) {
    renderEmpty(container, `Вы уже оценили заказ на ${order.score} из 5`, 'Повторная оценка не предусмотрена.', { href: '#/', label: 'На главную' });
    return;
  }

  let selected = 0;
  let busy = false;

  container.innerHTML = `
    <section class="section">
      <h1>Оцените водителя</h1>
      <p class="order-id" id="rate-order"></p>
      <div class="card" id="rate-card">
        <p class="label" id="rate-driver"></p>
        <div class="stars" id="rate-stars" role="group" aria-label="Оценка от 1 до 5"></div>
        <p class="form-error" id="rate-error" role="alert"></p>
        <button class="btn btn--primary btn--block" id="rate-submit" type="button" disabled>Отправить оценку</button>
        <p class="hint">Оценка пересчитает средний рейтинг водителя.</p>
      </div>
      <div class="success" id="rate-success" role="status" tabindex="-1" hidden>
        <h2>Спасибо за оценку!</h2>
        <p id="rate-result"></p>
        <a class="btn btn--ghost" href="#/">На главную</a>
      </div>
    </section>
  `;

  document.getElementById('rate-order').textContent = `Заказ ${order.id} · ${order.address}`;
  document.getElementById('rate-driver').textContent = `${driver.name} · ${driver.plate}`;

  const stars = document.getElementById('rate-stars');
  const errorBox = document.getElementById('rate-error');
  const submitButton = document.getElementById('rate-submit');
  const successBox = document.getElementById('rate-success');

  for (let score = 1; score <= 5; score += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'star';
    button.dataset.score = String(score);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', `Оценка ${score} из 5`);
    button.textContent = `${score} ★`;
    stars.append(button);
  }

  stars.addEventListener('click', (event) => {
    const button = event.target.closest('.star');
    if (!button) return;
    selected = Number(button.dataset.score);
    stars.querySelectorAll('.star').forEach((item) => {
      item.setAttribute('aria-pressed', String(Number(item.dataset.score) === selected));
    });
    submitButton.disabled = false;
    errorBox.textContent = '';
  });

  submitButton.addEventListener('click', async () => {
    if (busy || selected === 0) return;
    busy = true;
    submitButton.disabled = true;
    submitButton.textContent = 'Сохраняем…';
    try {
      const tariffs = await api.getTariffs();
      const threshold = Number(tariffs && tariffs.blockThreshold) || DEFAULT_THRESHOLD;
      // Берём свежий рейтинг: водитель мог получить оценки в другой вкладке.
      const freshDriver = (await api.getDrivers()).find((item) => item.id === driver.id) || driver;
      const result = applyClientScore(freshDriver, selected, threshold);
      await api.updateDriver(driver.id, {
        rating: result.rating,
        ratingsCount: result.ratingsCount,
        blocked: result.blocked,
      });
      await api.updateOrder(order.id, { score: selected });

      document.getElementById('rate-result').textContent =
        `Ваша оценка: ${selected} из 5. Новый рейтинг водителя: ${result.rating.toFixed(1)}.`;
      document.getElementById('rate-card').hidden = true;
      successBox.hidden = false;
      successBox.focus({ preventScroll: true });
    } catch (error) {
      console.error('Не удалось сохранить оценку', error);
      errorBox.textContent = 'Не удалось сохранить оценку. Попробуйте ещё раз.';
      submitButton.disabled = false;
    } finally {
      busy = false;
      submitButton.textContent = 'Отправить оценку';
    }
  });
}

function renderEmpty(container, title, text, link) {
  container.innerHTML = `
    <section class="empty">
      <h2></h2>
      <p></p>
      ${link ? '<p><a class="btn btn--ghost"></a></p>' : ''}
    </section>
  `;
  container.querySelector('h2').textContent = title;
  container.querySelector('p').textContent = text;
  if (link) {
    const anchor = container.querySelector('.empty a');
    anchor.href = link.href;
    anchor.textContent = link.label;
  }
}
