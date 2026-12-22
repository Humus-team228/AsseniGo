import * as api from '../api.js';
import { unblockDriver } from '../logic/rating.js';
import { FEATURES } from '../features.js';
import { subscribeData } from '../store.js';
import { ADMIN_TABS, buildOrderOptions, renderSupportCalls } from './admin-tables.js';

const TAB_KEYS = {
  orders: ['assenigo:orders'],
  drivers: ['assenigo:drivers'],
  clients: ['assenigo:clients', 'assenigo:orders'],
  complaints: ['assenigo:complaints'],
  failures: ['assenigo:failures'],
  messages: ['assenigo:messages'],
  tariffs: ['assenigo:tariffs'],
  support: ['assenigo:supportCalls', 'assenigo:orders', 'assenigo:clients', 'assenigo:messages'],
};

export async function renderAdmin(container) {
  let activeTab = 'orders';
  let data = null;
  let stopped = false;
  let busy = false;
  let refreshTimer = null;
  let pendingRender = false;

  container.innerHTML = `
    <section class="section admin">
      <h1>Админ-панель</h1>
      <p class="hint">Заказы, водители, обращения и журнал. Данные обновляются автоматически.</p>
      <p class="notice" id="admin-notice" role="status" hidden></p>
      <div class="admin-tabs" id="admin-tabs" role="tablist" aria-label="Разделы админки">
        ${ADMIN_TABS.map((tab, index) => `
          <button type="button" class="admin-tab" role="tab" id="admin-tab-${tab.id}"
            data-tab="${tab.id}" aria-controls="admin-panel"
            aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${tab.label}</button>
        `).join('')}
      </div>
      <div class="admin-panel" id="admin-panel" role="tabpanel"
        aria-labelledby="admin-tab-orders">
        <div class="skeleton">Загружаем данные…</div>
      </div>
    </section>
  `;

  const tabsBox = document.getElementById('admin-tabs');
  const panel = document.getElementById('admin-panel');
  const notice = document.getElementById('admin-notice');

  tabsBox.addEventListener('click', onTabClick);
  tabsBox.addEventListener('keydown', onTabKeydown);
  panel.addEventListener('click', onPanelClick);
  panel.addEventListener('change', onPanelChange);
  panel.addEventListener('submit', onSupportSubmit);
  const unsubscribe = subscribeData(onData);

  await loadData();
  renderPanel();

  return () => {
    stopped = true;
    unsubscribe();
    if (refreshTimer) window.clearTimeout(refreshTimer);
    tabsBox.removeEventListener('click', onTabClick);
    tabsBox.removeEventListener('keydown', onTabKeydown);
    panel.removeEventListener('click', onPanelClick);
    panel.removeEventListener('change', onPanelChange);
    panel.removeEventListener('submit', onSupportSubmit);
  };

  async function loadData() {
    const [orders, drivers, clients, complaints, failures, messages, tariffs, supportCalls] =
      await Promise.all([
        api.getOrders(), api.getDrivers(), api.getClients(), api.getComplaints(),
        api.getFailures(), api.getMessages(), api.getTariffs(), api.getSupportCalls(),
      ]);
    data = { orders, drivers, clients, complaints, failures, messages, tariffs, supportCalls };
  }

  function renderPanel() {
    const tab = ADMIN_TABS.find((item) => item.id === activeTab);
    if (!tab || !data) return;
    panel.setAttribute('aria-labelledby', `admin-tab-${tab.id}`);
    panel.innerHTML = tab.render(data, { canEditCoefficients: FEATURES.editCoefficients });
  }

  function renderActiveData() {
    if (stopped) return;
    if (activeTab === 'support' && panel.querySelector('#support-form')) {
      const wrap = document.getElementById('support-calls-wrap');
      if (wrap) wrap.innerHTML = renderSupportCalls(data);
      const clientSelect = panel.querySelector('#support-client');
      const orderSelect = panel.querySelector('#support-order');
      if (clientSelect && orderSelect) {
        const selected = orderSelect.value;
        orderSelect.innerHTML = buildOrderOptions(data.orders, clientSelect.value);
        if ([...orderSelect.options].some((option) => option.value === selected)) {
          orderSelect.value = selected;
        }
      }
      return;
    }
    renderPanel();
  }

  function setTab(tabId) {
    if (!ADMIN_TABS.some((tab) => tab.id === tabId)) return;
    activeTab = tabId;
    pendingRender = false;
    tabsBox.querySelectorAll('[role="tab"]').forEach((button) => {
      const selected = button.dataset.tab === tabId;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    renderPanel();
  }

  function onTabClick(event) {
    const button = event.target.closest('[data-tab]');
    if (!button || button.dataset.tab === activeTab) return;
    setTab(button.dataset.tab);
  }

  function onTabKeydown(event) {
    const ids = ADMIN_TABS.map((tab) => tab.id);
    const index = ids.indexOf(activeTab);
    let nextId = null;
    if (event.key === 'ArrowRight') nextId = ids[(index + 1) % ids.length];
    else if (event.key === 'ArrowLeft') nextId = ids[(index - 1 + ids.length) % ids.length];
    else if (event.key === 'Home') nextId = ids[0];
    else if (event.key === 'End') nextId = ids[ids.length - 1];
    if (!nextId) return;
    event.preventDefault();
    setTab(nextId);
    document.getElementById(`admin-tab-${nextId}`)?.focus();
  }

  function onData(event) {
    const key = event && event.key;
    if (!key || stopped) return;
    if ((TAB_KEYS[activeTab] || []).includes(key)) pendingRender = true;
    if (refreshTimer) return;
    refreshTimer = window.setTimeout(async () => {
      refreshTimer = null;
      const previousDrivers = driverTableSignature(data && data.drivers);
      try {
        await loadData();
        if (stopped) return;
        if (activeTab === 'drivers' && pendingRender) {
          pendingRender = false;
          // Координаты машин меняются каждые 2 с: перерисовываем таблицу,
          // только если изменились видимые в ней поля, чтобы не терять клики.
          if (driverTableSignature(data.drivers) !== previousDrivers) renderActiveData();
          return;
        }
        if (pendingRender) {
          pendingRender = false;
          renderActiveData();
        }
      } catch (error) {
        console.error('Не удалось обновить админку', error);
        pendingRender = false;
      }
    }, 0);
  }

  async function onPanelClick(event) {
    const button = event.target.closest('[data-driver-action]');
    if (!button || busy || !data) return;
    const driverId = button.dataset.driverId;
    const action = button.dataset.driverAction;
    const driver = data.drivers.find((item) => item.id === driverId);
    if (!driver) return;
    busy = true;
    button.disabled = true;
    try {
      let updated = null;
      if (action === 'unblock-driver') {
        updated = await api.updateDriver(driverId, unblockDriver());
        if (!updated) throw new Error('Водитель не найден.');
        setNotice(`${updated.name} разблокирован. Рейтинг установлен ${Number(updated.rating).toFixed(1)}.`);
      } else if (action === 'block-driver') {
        updated = await api.updateDriver(driverId, { blocked: true });
        if (!updated) throw new Error('Водитель не найден.');
        setNotice(`${updated.name} заблокирован.`);
      }
      await loadData();
      if (!stopped) {
        pendingRender = false;
        renderActiveData();
      }
    } catch (error) {
      console.error('Не удалось изменить блокировку', error);
      setNotice('Не удалось сохранить действие. Попробуйте ещё раз.', true);
      if (button.isConnected) button.disabled = false;
    } finally {
      busy = false;
    }
  }

  async function onPanelChange(event) {
    const target = event.target;
    if (target.id === 'support-client' && data) {
      const orderSelect = panel.querySelector('#support-order');
      if (orderSelect) orderSelect.innerHTML = buildOrderOptions(data.orders, target.value);
      return;
    }
    if (target.id === 'admin-weather') {
      const weather = target.value;
      const label = target.options[target.selectedIndex]?.text || weather;
      try {
        await api.updateTariffs({ weather });
        setNotice(`Погода переключена: ${label}. Цена в форме заказа пересчитается.`);
      } catch (error) {
        console.error('Не удалось сменить погоду', error);
        setNotice('Не удалось сохранить погоду. Попробуйте ещё раз.', true);
        renderPanel();
      }
    }
  }

  async function onSupportSubmit(event) {
    const form = event.target;
    if (!form || form.id !== 'support-form') return;
    event.preventDefault();
    if (busy) return;

    const errorBox = document.getElementById('support-error');
    const submit = document.getElementById('support-submit');
    const clientId = form.querySelector('#support-client')?.value || '';
    const orderId = form.querySelector('#support-order')?.value || '';
    const type = form.querySelector('#support-type')?.value || '';
    const commentField = form.querySelector('#support-comment');
    const comment = (commentField?.value || '').trim();
    errorBox.textContent = '';

    if (!clientId || !orderId) {
      errorBox.textContent = 'Выберите клиента и его заказ.';
      return;
    }
    if (!type) {
      errorBox.textContent = 'Выберите тип обращения.';
      return;
    }
    if (comment.length < 3) {
      errorBox.textContent = 'Опишите обращение (минимум 3 символа).';
      commentField?.focus();
      return;
    }

    busy = true;
    submit.disabled = true;
    submit.textContent = 'Сохраняем…';
    try {
      const call = await api.createSupportCall({ clientId, orderId, type, comment });
      const typeDef = api.SUPPORT_TYPES.find((item) => item.id === type);
      setNotice(
        `Обращение ${call.id} зарегистрировано. `
        + (typeDef && typeDef.status ? 'Статус заказа изменён' : 'Статус заказа не изменён (спор)')
        + ', запись добавлена в журнал.',
      );
      await loadData();
      if (!stopped) renderPanel();
    } catch (error) {
      console.error('Не удалось создать обращение', error);
      errorBox.textContent = error instanceof Error
        ? error.message
        : 'Не удалось сохранить обращение. Попробуйте ещё раз.';
    } finally {
      busy = false;
      if (submit.isConnected) {
        submit.disabled = false;
        submit.textContent = 'Зарегистрировать обращение';
      }
    }
  }

  function setNotice(message, isError = false) {
    notice.textContent = message;
    notice.hidden = false;
    notice.classList.toggle('notice--error', isError);
  }
}

// Подпись строки таблицы водителей без координат: движение машин каждые 2 с
// не должно перерисовывать таблицу и сбивать нажатия кнопок.
function driverTableSignature(drivers) {
  return (Array.isArray(drivers) ? drivers : []).map((driver) => [
    driver.id, driver.name, driver.phone, driver.plate, driver.rating,
    driver.refusals, driver.tankPct, driver.status, driver.blocked,
  ].join('|')).join(';');
}
