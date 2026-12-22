// Синхронизация кабинета водителя с localStorage: storage-события,
// возврат на вкладку и запасная проверка, если вкладка была заморожена.
const STALE_MS = 3000;
const CHECK_MS = 500;

export function startDriverSync({ loadState, onChange, onError }) {
  let stopped = false;
  let busy = false;
  let queued = false;
  let lastSyncAt = Date.now();

  async function refresh() {
    if (stopped) return;
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    try {
      do {
        queued = false;
        const state = await loadState();
        if (stopped || !state) return;
        onChange(state);
      } while (queued && !stopped);
    } catch (error) {
      if (onError) onError(error);
    } finally {
      busy = false;
      lastSyncAt = Date.now();
    }
  }

  function onVisible() {
    if (stopped || document.hidden) return;
    lastSyncAt = Date.now();
    refresh();
  }

  function onData(event) {
    if (stopped) return;
    if (!event || (event.key !== 'assenigo:drivers' && event.key !== 'assenigo:orders')) return;
    lastSyncAt = Date.now();
    refresh();
  }

  window.addEventListener('focus', onVisible);
  window.addEventListener('pageshow', onVisible);
  document.addEventListener('visibilitychange', onVisible);
  const staleTimer = window.setInterval(() => {
    if (stopped || document.hidden || Date.now() - lastSyncAt < STALE_MS) return;
    lastSyncAt = Date.now();
    refresh();
  }, CHECK_MS);

  return {
    onData,
    stop() {
      stopped = true;
      window.clearInterval(staleTimer);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
