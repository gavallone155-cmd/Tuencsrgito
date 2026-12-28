async function prepareInventoryPhoto(file) {
  if (!file || file.size > 18000000) throw Error('Elige una foto de menos de 18 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const preview = new Image();
      preview.onload = () => resolve(preview);
      preview.onerror = () => reject(Error('No se pudo abrir la foto. Prueba con JPG, PNG o WebP.'));
      preview.src = url;
    });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {alpha:false});
    if (!ctx || !img.naturalWidth || !img.naturalHeight) throw Error('La foto no es válida.');
    for (const [limit,quality] of [[1200,.85],[1000,.8],[840,.74]]) {
      const scale = Math.min(1, limit / Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width = Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height = Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',quality);
      if (data.startsWith('data:image/jpeg;base64,') && data.length<=635000) return data;
    }
    throw Error('La foto ocupa demasiado. Elige otra o recórtala.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function edit(item) {
  const x = item?.campaignPercent ? {...item,promo:item.manualPromo} : item || {};
  const field=(name,label,type='text',opts='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(x[name]??'')+'" '+opts+'></label>';
  modal(item?'Editar producto':'Nuevo producto',
    '<form class="product-editor" id="editor">'+
    '<section class="editor-photo-field"><h3>Foto del producto</h3>'+
    '<div class="editor-photo-preview"><img id="editorPreview" alt="Vista previa de la foto" hidden><span id="editorPhotoEmpty">Sin foto seleccionada</span></div>'+
    '<div class="editor-photo-actions"><label class="dashcta" for="editorCamera">Tomar foto</label><input id="editorCamera" type="file" accept="image/*" capture="environment">'+
    '<label class="dashghost" for="editorUpload">Elegir de la galería</label><input id="editorUpload" type="file" accept="image/*"></div>'+
    '<small id="editorPhotoStatus" role="status"></small>'+
    '<button type="button" id="editorPhotoReset" class="text" hidden>Quitar foto seleccionada</button></section>'+
    field('n','Nombre y talla','text','maxlength="120" required placeholder="Ej. Adidas Galaxy · 7 US"')+
    '<label>Categoría<select name="c">'+categories.slice(1).map(c=>'<option '+(c===x.c?'selected':'')+'>'+c+'</option>').join('')+'</select></label>'+
    '<div class="editor-pair">'+field('p','Precio USD','number','step=".01" min=".01" inputmode="decimal" required')+
    field('stock','Existencias','number','step="1" min="0" max="100000" inputmode="numeric" placeholder="Por confirmar"')+'</div>'+
    '<section class="editor-barcode">'+field('barcode','Código de barras','text','maxlength="64" autocomplete="off" autocapitalize="characters"')+
    cameraScannerFields('Escanear código de barras')+'</section>'+
    '<p id="effectivePrice" class="price-preview" aria-live="polite"></p>'+
    '<details class="editor-options" '+(x.promo?'open':'')+'><summary>Costo, oferta y enlace de foto</summary>'+
    '<div class="editor-pair">'+field('cost','Costo privado USD','number','step=".01" min="0" inputmode="decimal"')+
    field('promo','Oferta USD','number','step=".01" min=".01" inputmode="decimal"')+'</div>'+
    field('img','Enlace de foto (opcional)','text','maxlength="1500" inputmode="url"')+
    (item?button('labels',x.id,'Imprimir etiqueta interna','text'):'')+'</details>'+
    '<div class="editor-save"><button type="submit" class="dashcta">Guardar producto</button></div></form>');
  const form=$('editor'), preview=$('editorPreview'), empty=$('editorPhotoEmpty'), resetPhoto=$('editorPhotoReset');
  const photoStatus=$('editorPhotoStatus'), submit=form.querySelector('button[type=submit]');
  const initial=x.img||'';
  const barcode=form.elements.barcode;
  barcode.addEventListener('keydown',event=>{if(event.key==='Enter')event.preventDefault()});
  bindCamera((code,close)=>{
    const value=code.trim();
    if(!/^[A-Z0-9._-]{3,64}$/i.test(value))return;
    const existing=findCode(value);
    close();
    if(existing&&existing.id!==item?.id){
      $('scanStatus').textContent='Este código ya pertenece a '+existing.n+'.';
      return;
    }
    barcode.value=value;
    $('scanStatus').textContent='Código capturado. Guarda el producto para conservarlo.';
  });
  function displayPrice(){
    const p=Number(form.elements.p.value),promo=Number(form.elements.promo.value);
    const invalid=promo>0&&promo>=p;
    form.elements.promo.setCustomValidity(invalid?'La oferta debe ser menor que el precio normal.':'');
    $('effectivePrice').hidden=!p;
    $('effectivePrice').textContent=invalid?'Revisa el precio de oferta.':
      'Precio en la tienda · '+usd(x.campaignPercent?Math.min(promo||p,Math.max(1,Math.round(Math.round(p*100)*(100-x.campaignPercent)/100))/100):promo||p)+(x.campaignPercent?' (promoción vigente)':promo?' (oferta activa)':'');
  }
  form.elements.p.oninput=displayPrice;
  form.elements.promo.oninput=displayPrice;
  displayPrice();
  let photo='',loading=false,sequence=0;
  const draw=()=>{
    const src=photo||form.elements.img.value.trim();
    preview.hidden=!src;
    empty.hidden=Boolean(src);
    if(src)preview.src=src;else preview.removeAttribute('src');
    resetPhoto.hidden=!photo;
  };
  form.elements.img.onchange=()=>{if(!photo)draw()};
  resetPhoto.onclick=()=>{photo='';photoStatus.textContent='';draw()};
  for(const id of ['editorCamera','editorUpload']){
    $(id).onchange=async event=>{
      const control=event.currentTarget,file=control.files[0],request=++sequence;
      control.value='';
      if(!file)return;
      loading=true;submit.disabled=true;photoStatus.textContent='Preparando foto…';
      try{
        const prepared=await prepareInventoryPhoto(file);
        if(!form.isConnected||sequence!==request)return;
        photo=prepared;photoStatus.textContent='Foto lista para guardar.';draw();
      }catch(error){
        if(form.isConnected&&sequence===request)photoStatus.textContent=error.message;
      }finally{
        if(form.isConnected&&sequence===request){loading=false;submit.disabled=false;}
      }
    };
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(loading)return;
    const a=Object.fromEntries(new FormData(form));
    if(!photo&&!a.img.trim()&&!initial){$('error').textContent='Toma una foto o elige una de la galería.';return}
    submit.disabled=true;submit.textContent='Guardando…';
    const money=value=>value===''?null:Number(value);
    try{
      await api('product',{...a,img:a.img||initial,photo:photo||undefined,id:x.id,rev:x.rev,p:+a.p,cost:money(a.cost),stock:money(a.stock),promo:money(a.promo)});
      save('catalogChange',Date.now());
      dlg.close();await load();
      reset();$('q').value=a.n;render();
      toast(x.id?'Producto actualizado':'Producto guardado');
    }catch(error){
      $('error').textContent=error.message;submit.disabled=false;submit.textContent='Guardar producto';
    }
  };
  draw();
}

function saleCorrectionForm(sale, action) {
  const cancel=action==='void',customer=sale.customer||{},payment=sale.payment||{};
  const field=(key,label,value,max)=>'<label>'+label+'<input name="'+key+'" value="'+esc(value||'')+'" maxlength="'+max+'"></label>';
  modal(cancel?'Anular venta':'Corregir datos de la venta',
    (cancel?'<p>El comprobante quedará marcado como anulado y saldrá de los totales. Si corresponde, confirma que el cobro se revirtió antes de continuar.</p>':'')+
    '<form class="stack" id="saleCorrection">'+(cancel?'':field('name','Cliente',customer.name,120)+field('document','Cédula o RIF',customer.document,120)+field('reference','Referencia de pago',payment.reference,100))+
    '<label>Motivo<textarea name="reason" required minlength="3" maxlength="240" rows="2"></textarea></label>'+
    '<button type="submit" class="'+(cancel?'btn red':'dashcta')+'">'+(cancel?'Confirmar anulación':'Guardar corrección')+'</button></form>'+
    button('receipt',sale.id,'Volver al comprobante','dashghost'));
  $('saleCorrection').onsubmit=async event=>{
    event.preventDefault();const submit=event.submitter;submit.disabled=true;
    try{
      await api('sale-correction',{...Object.fromEntries(new FormData(event.target)),id:sale.id,revision:sale.revision,action});
      await load();await showReceipt(sale.id);toast(cancel?'Venta anulada':'Corrección guardada');
    }catch(error){$('error').textContent=error.message;submit.disabled=false;}
  };
}

async function promotionForm(){
 let current
 try{current=await api('campaign')}catch(e){toast(e.message);return}
 const today=localDay(), active=current.end>=today, chosen=new Set(active?current.ids:[])
 const status=active?(current.start>today?'Programada':'Activa')+' · '+current.percent+'% hasta el '+current.end.split('-').reverse().join('/'):'Nueva promoción'
 modal('Promociones','<form id="campaignForm" class="stack">'+
  '<strong>'+status+'</strong><label>Descuento (%)<input id="percentage" type="number" inputmode="numeric" required min="1" max="99" placeholder="Ej. 30" value="'+(active?current.percent:'')+'"></label>'+
  '<div class="campaignDates"><label>Desde<input type="date" required id="fromDate" value="'+(active?current.start:today)+'"></label><label>Hasta (inclusive)<input type="date" required id="toDate" min="'+today+'" value="'+(active?current.end:today)+'"></label></div>'+
  '<label>Aplicar a<select id="scope"><option value="some">Artículos seleccionados</option><option value="all">Toda la tienda</option></select></label>'+
  '<strong id="campaignCount" aria-live="polite"></strong><section id="pick"><input type="search" id="look" aria-label="Buscar productos" placeholder="Producto, categoría o código"><div id="pickPages"><button type="button" id="pickPrevious" class="dashghost">Anterior</button><span id="pickRange" aria-live="polite"></span><button type="button" id="pickNext" class="dashghost">Siguiente</button></div><div id="pickList"></div></section>'+
  '<small>Horario de Venezuela. Se aplica sobre el precio normal y se conserva la oferta más baja. Solo puede haber una promoción programada a la vez.</small>'+
  '<button class="dashcta" id="campaignSubmit">'+(active?'Actualizar promoción':'Guardar promoción')+'</button>'+
  (active?'<button class="dashghost" type="button" id="endCampaign">Finalizar promoción</button>':'')+'</form>')
 $('scope').value=active&&current.all?'all':'some'
 function count(){
  const whole=$('scope').value==='all'
  $('pick').hidden=whole
  $('campaignCount').textContent=(whole?all.length:chosen.size)+' artículos · '+($('percentage').value||0)+'% de descuento'
 }
 let page=0
 const pageSize=6
 function list(){
  const q=norm($('look').value.trim())
  const matches=all.filter(x=>norm([x.n,x.c,x.brand,x.barcode,codeOf(x)].join(' ')).includes(q))
  const offset=page*pageSize
  $('pickPages').hidden=matches.length<=pageSize
  $('pickRange').textContent=(offset+1)+'–'+Math.min(offset+pageSize,matches.length)+' de '+matches.length
  $('pickPrevious').disabled=!page
  $('pickNext').disabled=offset+pageSize>=matches.length
  $('pickList').innerHTML=matches.slice(offset,offset+pageSize).map(x=>'<label><input type="checkbox" value="'+esc(x.id)+'" '+(chosen.has(x.id)?'checked':'')+'><span>'+esc(x.n)+'<small>'+esc(x.c)+' · '+usd(x.p)+' · '+codeOf(x)+'</small></span></label>').join('')||'Sin coincidencias'
 }
 $('look').oninput=()=>{page=0;list()}
 $('pickNext').onclick=()=>{page++;list()}
 $('pickPrevious').onclick=()=>{page--;list()}
 $('look').onkeydown=e=>{if(e.key==='Enter')e.preventDefault()}
 $('pickList').onchange=e=>{const x=e.target;chosen[x.checked?'add':'delete'](x.value);count()}
 $('scope').onchange=$('percentage').oninput=count
 $('fromDate').onchange=()=>{if($('toDate').value<$('fromDate').value)$('toDate').value=$('fromDate').value}
 list();count()
 async function submit(stop){
  const data={revision:current.revision,stop,percent:+$('percentage').value,start:$('fromDate').value,end:$('toDate').value,all:$('scope').value==='all',ids:[...chosen]}
  if(!stop&&!data.all&&!chosen.size){$('error').textContent='Selecciona al menos un artículo.';return}
  if(!confirm(stop?'¿Finalizar esta promoción?':'¿Aplicar el '+data.percent+'% a '+(data.all?'toda la tienda':chosen.size+' artículos')+' del '+data.start+' al '+data.end+'?'))return
  const form=$('campaignForm')
  for(const b of form.querySelectorAll('button'))b.disabled=true
  try{
   await api('campaign',data)
   save('catalogChange',Date.now())
   if(form.isConnected)dlg.close()
   await load();toast(stop?'Promoción finalizada':'Promoción guardada')
  }catch(e){if(form.isConnected)$('error').textContent=e.message}
  finally{for(const b of form.querySelectorAll('button'))b.disabled=false}
 }
 $('campaignForm').onsubmit=e=>{e.preventDefault();submit(false)}
 if(active)$('endCampaign').onclick=()=>submit(true)
}
