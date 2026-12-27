let customerPushSetup;
const customerKey = 'customerPushChoice';
const customerAppInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const customerAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const customerPushSupported = () => 'Notification' in window && 'PushManager' in window && Boolean(navigator.serviceWorker);

function getChatVisitor() {
  visitor ||= read('visitor', '') || crypto.randomUUID() + crypto.randomUUID();
  save('visitor', visitor);
  return visitor;
}

function prepareCustomerPush() {
  getChatVisitor();
  customerPushSetup ??= Promise.all([
    navigator.serviceWorker.register('/admin-sw.js').then(() => navigator.serviceWorker.ready),
    api('customer-push/key'),
  ]).then(async ([registration, settings]) => {
    const publicKey = Uint8Array.from(atob(settings.publicKey.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
    return { registration, publicKey, subscription: await registration.pushManager.getSubscription() };
  }).catch(error => {
    customerPushSetup = null;
    throw error;
  });
  return customerPushSetup;
}

function showCustomerPush() {
  if (admin) return;
  $('customerPushPrompt')?.remove();

  const panel = document.createElement('section');
  panel.id = 'customerPushPrompt';
  panel.className = 'customer-push-prompt';
  panel.setAttribute('aria-labelledby', 'customerPushTitle');
  panel.classList.toggle('inside-chat', dlg.open);
  panel.innerHTML = '<h3 id="customerPushTitle">¿Quieres activar las notificaciones de Tu Encarguito?</h3>'+
    '<p id="customerPushDetail">Te avisaremos cuando la tienda responda tu chat.</p>'+
    '<div class="row"><button id="customerPushYes" type="button" class="btn">Sí, activar</button>'+
    '<button id="customerPushLater" type="button" class="text">Ahora no</button>'+
    '<button id="customerPushOff" type="button" class="text" hidden>Desactivar avisos</button></div>'+
    '<small id="customerPushStatus" aria-live="polite"></small>';
  (dlg.open ? dlg.firstElementChild : document.body).append(panel);

  const yes = $('customerPushYes'), later = $('customerPushLater'), off = $('customerPushOff');
  const status = $('customerPushStatus');
  const selected = read(customerKey, '');
  const hide = () => panel.remove();
  const showActive = () => {
    yes.hidden = true;
    off.hidden = false;
    later.textContent = 'Cerrar';
  };
  later.onclick = () => {
    if (!read(customerKey, '')) save(customerKey, 'later');
    hide();
  };
  if (customerAppleMobile() && !customerAppInstalled()) {
    yes.hidden = true;
    status.textContent = 'En Safari toca Compartir → Agregar a pantalla de inicio y abre el ícono Tu Encarguito para activar los avisos.';
    return;
  }
  if (!customerPushSupported()) {
    yes.hidden = true;
    status.textContent = 'Este navegador no admite avisos con la tienda cerrada.';
    return;
  }

  let available;
  yes.disabled = true;
  prepareCustomerPush().then(result => {
    if (!panel.isConnected) return;
    available = result;
    yes.disabled = false;
    if (available.subscription && selected === 'enabled' && Notification.permission === 'granted') {
      showActive();
      status.textContent = 'Los avisos de las respuestas están activos en este dispositivo.';
    }
  }).catch(() => {
    if (panel.isConnected) status.textContent = 'No se pudieron preparar los avisos. Cierra y vuelve a abrir esta opción.';
  });

  yes.onclick = async () => {
    if (!available) return;
    yes.disabled = true;
    try {
      const subscription = available.subscription || await available.registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: available.publicKey,
      });
      await api('customer-push/subscribe', subscription.toJSON());
      available.subscription = subscription;
      save(customerKey, 'enabled');
      showActive();
      try {
        await api('customer-push/test', { endpoint: subscription.endpoint });
        status.textContent = 'Se envió «Activaste las notificaciones de Tu Encarguito».';
      } catch {
        status.textContent = 'Avisos registrados. El servicio todavía no confirmó el mensaje de prueba.';
      }
    } catch (error) {
      status.textContent = Notification.permission === 'denied'
        ? 'Permite las notificaciones de Tu Encarguito en los ajustes de tu dispositivo.'
        : (error.message || 'No se pudieron activar los avisos. Vuelve a intentarlo.');
    } finally {
      yes.disabled = false;
    }
  };

  off.onclick = async () => {
    if (!available?.subscription) return;
    off.disabled = true;
    try {
      await api('customer-push/unsubscribe', { endpoint: available.subscription.endpoint });
      save(customerKey, 'off');
      hide();
      toast('Avisos del chat desactivados');
    } catch (error) {
      status.textContent = error.message;
      off.disabled = false;
    }
  };
}

function initializeCustomerPush() {
  if (admin) return;
  const openFromNotification = new URLSearchParams(location.search).get('chat') === '1';
  if (openFromNotification) {
    const url = new URL(location.href);
    url.searchParams.delete('chat');
    history.replaceState(null, '', url.href);
    openChat().catch(() => toast('No se pudo abrir el chat. Vuelve a intentarlo.'));
  }
  const preference = read(customerKey, '');
  if (preference === 'enabled' && customerPushSupported() && Notification.permission === 'granted') {
    prepareCustomerPush().then(({ subscription }) => subscription && api('customer-push/subscribe', subscription.toJSON())).catch(() => {});
  } else if (!preference && customerAppInstalled() && !openFromNotification) {
    showCustomerPush();
  }
}
