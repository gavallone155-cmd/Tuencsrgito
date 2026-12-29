import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!token || !/^[0-9a-f]{32}$/i.test(account ?? '')) {
  throw new Error('Configura CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID para publicar.');
}

const host = 'www.tuencargito.com';
const worker = '/workers/scripts/tu-encarguito';
const api = `https://api.cloudflare.com/client/v4/accounts/${account}`;
const assetsDirectory = 'dist/assets';
const mimeTypes = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.js': 'text/javascript' };

async function request(path, options = {}, bearer = token) {
  const response = await fetch(`${api}${path}`, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${bearer}` },
    signal: AbortSignal.timeout(120_000),
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    const message = data.errors?.map(error => error.message).join(', ') || response.statusText;
    throw new Error(`Cloudflare ${options.method ?? 'GET'} ${path} (${response.status}): ${message}`);
  }
  return data.result;
}

const domains = await request('/workers/domains');
if (!domains.some(domain => domain.hostname === host && domain.service === 'tu-encarguito' && domain.environment === 'production')) {
  throw new Error(`El Worker tu-encarguito de esta cuenta no atiende ${host}.`);
}

const settings = await request(`${worker}/settings`);
const database = settings.bindings.find(binding => binding.type === 'd1' && binding.name === 'DB');
const retainedTypes = ['plain_text', 'secret_text', 'json'];
if (!database?.id || settings.bindings.some(binding => ![...retainedTypes, 'assets', 'd1'].includes(binding.type))) {
  throw new Error('La configuración de producción tiene bindings que este despliegue no puede conservar.');
}

const schema = await request(`/d1/database/${database.id}/query`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sql: 'SELECT p.barcode FROM products p CROSS JOIN shop_settings CROSS JOIN shop_orders CROSS JOIN shop_customers CROSS JOIN shop_sessions CROSS JOIN admin_push_keys CROSS JOIN admin_push_devices LIMIT 0' }),
});
if (!schema.every(statement => statement.success)) {
  throw new Error('Aplica las migraciones 0007 y 0008 de la tienda antes de publicar.');
}

await request(`/d1/database/${database.id}/query`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sql: [await readFile('drizzle/0009_access_recovery.sql', 'utf8'), await readFile('drizzle/0010_customer_chat_push.sql', 'utf8'), await readFile('drizzle/0011_inventory_tools.sql', 'utf8'), await readFile('drizzle/0012_catalog_version.sql', 'utf8'), await readFile('drizzle/0013_employee_payments.sql', 'utf8')].join('\n') }),
});

const d1 = `/d1/database/${database.id}/query`;
const runD1 = body => request(d1, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const [migration] = await runD1({ sql: "SELECT name FROM sqlite_master WHERE name='sale_payment_allocations'" });
async function applyMigration(filename) {
  const sql = await readFile(filename, 'utf8');
  const batch = [];
  let lines = [];
  let trigger = false;
  for (const line of sql.trim().split('\n')) {
    if (line.startsWith('CREATE TRIGGER')) trigger = true;
    lines.push(line);
    if (trigger ? line === 'END;' : line.endsWith(';')) {
      batch.push({ sql: lines.join('\n').trim() });
      lines = [];
      trigger = false;
    }
  }
  if (lines.length) throw new Error('Sentencia incompleta en ' + filename);
  const applied = await runD1({ batch });
  if (applied.length !== batch.length || applied.some(statement => !statement.success)) {
    throw new Error('Cloudflare no completó ' + filename);
  }
}
if (!migration.results.length) await applyMigration('drizzle/0014_promotions_wallet_ops.sql');
await runD1({ sql: 'SELECT must_change, o.wallet_cents FROM auth_accounts CROSS JOIN shop_orders o CROSS JOIN sale_payment_allocations LIMIT 0' });

const [policy] = await runD1({sql:"SELECT name FROM sqlite_master WHERE type='table' AND name='reward_policy'"});
if (!policy.results.length) {
  await applyMigration('drizzle/0015_loyalty.sql');
  await applyMigration('drizzle/0016_reward_settings.sql');
}
await runD1({sql:"SELECT enabled,goal,per_usd,reward,revision FROM reward_policy WHERE id=1"});
await runD1({ sql: 'SELECT points, earned_cents FROM loyalty_progress LIMIT 0' });

await applyMigration('drizzle/0017_product_reviews.sql');
await applyMigration('drizzle/0018_customer_profiles.sql');
const manifest = {};
const filesByHash = new Map();
for (const entry of await readdir(assetsDirectory, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const bytes = await readFile(path);
  const extension = extname(entry.name);
  const hash = createHash('sha256').update(bytes.toString('base64') + extension.slice(1)).digest('hex').slice(0, 32);
  manifest[path.slice(assetsDirectory.length)] = { hash, size: bytes.length };
  filesByHash.set(hash, { path, type: mimeTypes[extension] ?? 'application/octet-stream' });
}
if (!filesByHash.size) throw new Error('Ejecuta npm run build antes de publicar.');
const script = await readFile('dist/server/index.js');

const session = await request(`${worker}/assets-upload-session`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ manifest }),
});
let completionToken = session.buckets.length ? null : session.jwt;
console.log(`Recursos de la tienda: ${Object.keys(manifest).length}. Lotes nuevos: ${session.buckets.length}.`);
for (const bucket of session.buckets) {
  const form = new FormData();
  for (const hash of bucket) {
    const file = filesByHash.get(hash);
    const bytes = await readFile(file.path);
    form.append(hash, new Blob([bytes.toString('base64')], { type: file.type }), hash);
  }
  const uploaded = await request('/workers/assets/upload?base64=true', { method: 'POST', body: form }, session.jwt);
  completionToken = uploaded?.jwt ?? completionToken;
}
if (!completionToken) throw new Error('Cloudflare no confirmó la carga de los archivos.');

const form = new FormData();
form.append('metadata', new Blob([JSON.stringify({
  main_module: 'index.js',
  compatibility_date: settings.compatibility_date,
  compatibility_flags: settings.compatibility_flags,
  placement: settings.placement ?? undefined,
  logpush: settings.logpush ?? undefined,
  tail_consumers: settings.tail_consumers ?? undefined,
  tags: settings.tags ?? undefined,
  bindings: settings.bindings
    .filter(binding => binding.type === 'd1' || binding.type === 'assets')
    .map(({ type, name, id }) => ({ type, name, id })),
  keep_bindings: retainedTypes,
  assets: { jwt: completionToken, config: { run_worker_first: true } },
  annotations: { 'workers/message': `GitHub ${process.env.GITHUB_SHA ?? 'main'}` },
})], { type: 'application/json' }), 'metadata.json');
form.append('index.js', new Blob([script], { type: 'application/javascript+module' }), 'index.js');
await request(worker, { method: 'PUT', body: form });
console.log(`Worker publicado en https://${host} con ${Object.keys(manifest).length} recursos.`);
