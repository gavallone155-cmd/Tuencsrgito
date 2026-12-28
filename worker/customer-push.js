const customerPushMessages = {
  reply: { title: 'Tu Encarguito', body: 'La tienda respondió a tu chat.', target: '/?chat=1' },
  activation: { title: 'Tu Encarguito', body: 'Activaste las notificaciones de Tu Encarguito.', target: '/' },
};

async function sendCustomerPush(env, visitorHash, kind, endpoint = '') {
  const { results } = await env.DB.prepare('SELECT endpoint,subscription FROM customer_push_devices WHERE visitor_hash=? AND (?=\'\' OR endpoint=?) ORDER BY updated DESC LIMIT 4').bind(visitorHash, endpoint, endpoint).all();
  return sendWebPushDevices(env, results, customerPushMessages[kind], 600, device =>
    env.DB.prepare('DELETE FROM customer_push_devices WHERE endpoint=? AND visitor_hash=?').bind(device.endpoint, visitorHash).run());
}

function queueCustomerReply(ctx, env, secret) {
  if (!ctx?.waitUntil || !secret) return;
  ctx.waitUntil(sha(secret).then(visitorHash => sendCustomerPush(env, visitorHash, 'reply'))
    .catch(() => console.warn('No se pudo completar un aviso de respuesta del chat.')));
}

async function customerPushRoute(request, env, url, visitor) {
  if (!/^[a-f0-9-]{72}$/.test(visitor)) return fail('Abre el chat desde la app de Tu Encarguito.', 403);
  if (request.method === 'GET' && url.pathname === '/api/customer-push/key') {
    return json({ publicKey: (await pushKeys(env, true)).public_key });
  }
  if (request.method !== 'POST' || request.headers.get('origin') !== url.origin
    || request.headers.get('content-type') !== 'application/json') {
    return fail('Acceso restringido.', 403);
  }
  const data = await request.json().catch(() => null);
  if (!validPushEndpoint(data?.endpoint)) return fail('Suscripción inválida.');

  const visitorHash = await sha(visitor);
  const db = env.DB;
  if (url.pathname === '/api/customer-push/subscribe') {
    if (!validSubscription(data)) return fail('Suscripción inválida.');
    const old = await db.prepare('SELECT visitor_hash,subscription FROM customer_push_devices WHERE endpoint=?').bind(data.endpoint).first();
    const subscription = JSON.stringify({ endpoint: data.endpoint, expirationTime: null, keys: { p256dh: data.keys.p256dh, auth: data.keys.auth } });
    if (old?.visitor_hash === visitorHash && old.subscription === subscription) return json({ ok: true });
    if (old && old.visitor_hash !== visitorHash && old.subscription !== subscription) {
      return fail('Esta suscripción pertenece a otro dispositivo.', 409);
    }
    const { n } = await db.prepare('SELECT count(*) AS n FROM customer_push_devices WHERE visitor_hash=? AND endpoint<>?').bind(visitorHash, data.endpoint).first();
    if (n >= 4) return fail('Ya hay cuatro dispositivos conectados a este chat.', 409);
    await db.prepare('INSERT INTO customer_push_devices VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET visitor_hash=excluded.visitor_hash,subscription=excluded.subscription,updated=excluded.updated').bind(data.endpoint, visitorHash, subscription, Date.now()).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/customer-push/unsubscribe') {
    await db.prepare('DELETE FROM customer_push_devices WHERE endpoint=? AND visitor_hash=?').bind(data.endpoint, visitorHash).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/customer-push/test') {
    if (!await rateLimit(request, env, 'customer-push-test', visitorHash)) return fail('Espera antes de enviar otra prueba.', 429);
    const sent = await sendCustomerPush(env, visitorHash, 'activation', data.endpoint);
    return sent ? json({ sent }) : fail('No se pudo confirmar la entrega del aviso en este dispositivo.', 502);
  }
  return fail('No encontrado.', 404);
}
