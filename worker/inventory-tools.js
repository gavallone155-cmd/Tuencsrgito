function decodeProductPhoto(value) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof value !== 'string' || !value.startsWith(prefix) || value.length > 650000) return null;
  try {
    const bytes = Uint8Array.from(atob(value.slice(prefix.length)), char => char.charCodeAt(0));
    if (bytes.length < 64 || bytes.length > 480000 || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes[2] !== 255 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return null;
    return value.slice(prefix.length);
  } catch {
    return null;
  }
}

async function correctSale(db, input, email) {
  const { id, action, revision } = input;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!/^[a-f0-9-]{36}$/.test(id || '') || !['edit','void'].includes(action) ||
    !Number.isSafeInteger(revision) || revision < 0 || reason.length < 3 || reason.length > 240) {
    return fail('Indica un motivo para el cambio.');
  }
  const old = await db.prepare('SELECT id,method,items,customer_json,payment_json FROM active_sales WHERE id=?').bind(id).first();
  if (!old) return fail('La venta no existe o ya fue anulada.', 409);
  const changeId = crypto.randomUUID();
  const paid = await db.prepare("SELECT 1 AS paid FROM account_payments WHERE kind='sale' AND target=? LIMIT 1").bind(id).first();
  if (action === 'void' && paid) return fail('Esta venta tiene abonos. Resuelve la devolución antes de anular.', 409);

  const ledger = db.prepare("INSERT INTO sale_changes (id,sale_id,action,changed_at,changed_by,reason,previous_customer,previous_payment) SELECT ?,id,?,?,?,?,customer_json,payment_json FROM active_sales WHERE id=? AND (SELECT count(*) FROM sale_changes WHERE sale_id=?)=? AND (?<>'void' OR NOT EXISTS (SELECT 1 FROM account_payments WHERE kind='sale' AND target=?))")
    .bind(changeId,action,new Date().toISOString(),email,reason,id,id,revision,action,id);
  const statements = [ledger];
  if (action === 'edit') {
    const fields = ['name','document','reference'];
    if (fields.some(key => typeof input[key] !== 'string' || input[key].length > (key === 'reference' ? 100 : 120))) return fail('Revisa los datos.');
    const name = input.name.trim(), document = input.document.trim();
    const previous = JSON.parse(old.customer_json || '{}');
    const sameCustomer = previous.name === name && (previous.document || '') === document;
    if (document && !name || old.method === 'Crédito' && (!name || !document && !sameCustomer)) return fail('Identifica al cliente con nombre y cédula o RIF.');
    const customer = name ? (sameCustomer ? previous : {name,document}) : null;
    const payment = {...JSON.parse(old.payment_json || '{}'),reference:input.reference.trim()};
    statements.push(db.prepare('UPDATE sales SET customer_json=?,payment_json=? WHERE id=? AND EXISTS (SELECT 1 FROM sale_changes WHERE id=?)')
      .bind(customer ? JSON.stringify(customer) : null,JSON.stringify(payment),id,changeId));
  } else {
    for (const line of JSON.parse(old.items)) {
      if (line.stockDebited === true && Number.isSafeInteger(line.q) && line.q > 0) {
        statements.push(db.prepare('UPDATE products SET stock=stock+?,rev=rev+1 WHERE id=? AND stock IS NOT NULL AND EXISTS (SELECT 1 FROM sale_changes WHERE id=?)')
          .bind(line.q,line.id,changeId));
      }
    }
  }
  await db.batch(statements);
  const saved = await db.prepare('SELECT 1 AS ok FROM sale_changes WHERE id=?').bind(changeId).first();
  return saved ? json({ok:true}) : fail('La venta cambió. Abre de nuevo el comprobante para corregirla.',409);
}

const pickupMethods = ['Efectivo USD','Efectivo Bs','Pago móvil','Zelle','Transferencia','Transferencia Bs','Punto de venta'];
const paymentInBolivars = method => ['Efectivo Bs','Pago móvil','Transferencia Bs','Punto de venta'].includes(method);

async function confirmWebSale(db, input, seller) {
  const id = String(input.id || '');
  const order = await db.prepare('SELECT * FROM shop_orders WHERE id=?').bind(id).first();
  if (!order) return fail('Pedido no encontrado.',404);
  if (order.status==='confirmed') {
    const receipt=await db.prepare('SELECT sale_id FROM receipts WHERE sale_id=?').bind(id).first();
    return receipt?json({ok:true,saleId:id}):fail('Este pedido ya se confirmó en una versión anterior.',409);
  }
  if (order.status!=='pending') return fail('El pedido ya fue revisado.',409);
  const meta=JSON.parse(order.items)[0]?.checkout, shipping=meta?.shipping
  const wallet=order.wallet_cents||0,discount=order.discount_cents||0,covered=['wallet','complimentary'].includes(meta?.method);
  const method = covered?(wallet?'Billetera':'Sin cobro'):order.method==='zelle'?'Zelle':meta?.method==='mobile'?'Pago móvil':meta?.method==='transferBs'?'Transferencia Bs':input.paymentMethod;
  if (!covered&&!pickupMethods.includes(method)) return fail('Indica el método del cobro recibido.');
  const ves=paymentInBolivars(method),rate=ves?Number(input.rate):null;
  if (ves&&(!Number.isFinite(rate)||rate<=0||rate>1e9)) return fail('Indica la tasa usada para cobrar en bolívares.');

  const items=await inventory(db);
  const lines=[],stockChanges=[];
  let total=0,margin=0,completeMargin=true;
  const stillPending="EXISTS (SELECT 1 FROM shop_orders WHERE id=? AND status='pending')";
  for (const line of JSON.parse(order.items)) {
    const item=items.get(line.id);
    if(!item||item.stock!==null&&item.stock<line.q)return fail('No hay existencias suficientes de '+line.name+'.',409);
    const price=line.cents/100;
    lines.push({id:line.id,n:line.name,q:line.q,price,stockDebited:item.stock!==null});
    total+=line.cents*line.q;
    if(item.cost==null)completeMargin=false;
    else margin+=(line.cents-Math.round(item.cost*100))*line.q;
    if(item.stock!==null)stockChanges.push(db.prepare('UPDATE products SET stock=CASE WHEN rev=? AND stock>=? THEN stock-? ELSE -1 END,rev=rev+1 WHERE id=? AND '+stillPending).bind(item.rev,line.q,line.q,item.id,id));
    else stockChanges.push(db.prepare('UPDATE products SET stock=-1 WHERE id=? AND stock IS NOT NULL AND '+stillPending).bind(item.id,id));
  }
  total+=shipping?.fee||0
  const subtotal=total;
  total-=discount;
  margin-=discount;
  if(total!==order.total_cents||!lines.length)return fail('Revisa los importes del pedido antes de confirmar.',409);
  const stamp=new Date().toISOString();
  const reference=typeof input.reference==='string'?input.reference.trim().slice(0,100):'';
  const payment={currency:ves?'VES':'USD',rate,reference,received:null,change:null,amount:ves?Math.round((total-wallet)*rate)/100:(total-wallet)/100,rateSource:ves?'manual':undefined,store:await storeProfile(db),channel:'web',deliveryCents:shipping?.fee||0,walletCents:wallet};
  const customer={name:order.name,...(shipping?{address:shipping.address,phone:shipping.phone}:{})};
  const sale=db.prepare('INSERT INTO sales (id,created,items,total,method,seller,margin,customer_json,payment_json,subtotal,discount,credit_due) SELECT ?,?,?,?,?,?,?,?,?,?,?,NULL WHERE '+stillPending)
    .bind(id,stamp,JSON.stringify(lines),total/100,method,seller,completeMargin?margin/100:null,JSON.stringify(customer),JSON.stringify(payment),subtotal/100,discount/100,id);
  try{
    const dispatch=shipping?[db.prepare("INSERT OR IGNORE INTO shop_settings(key,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM shop_settings WHERE key='ruta7_key') AND "+stillPending).bind('ruta7:'+id,JSON.stringify({state:'pendiente',address:payment.store.address||storeDefaults.address}),id)]:[]
    await db.batch([sale,...stockChanges,...dispatch,
      db.prepare('INSERT INTO receipts(sale_id) SELECT ? WHERE '+stillPending).bind(id,id),
      db.prepare("UPDATE shop_orders SET status='confirmed',reviewed_by=?,reviewed_at=? WHERE id=? AND status='pending'").bind(seller,stamp,id),
    ]);
  }catch{
    return fail('Cambió el pedido o el inventario. Actualiza antes de confirmar el cobro.',409);
  }
  const registered=await db.prepare('SELECT sale_id FROM receipts WHERE sale_id=?').bind(id).first();
  return registered?json({ok:true,saleId:id}):fail('El pedido ya no está pendiente.',409);
}
