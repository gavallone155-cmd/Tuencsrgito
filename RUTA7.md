# Tu Encarguito · Integración con Ruta 7

Tu Encarguito → Ruta 7 · v1

[Guía de producción](https://www.tuencargito.com/api/ruta7/v1) · [Probar sin clave](https://www.tuencargito.com/api/ruta7/v1/ejemplo)



Base `https://www.tuencargito.com/api/ruta7/v1`

Prueba GET /ejemplo (datos ficticios, nunca despachar).

Producción desde el servidor con Authorization: Bearer `RUTA7_TOKEN` (sustituir por el valor del secreto)

GET /envios cada 15 s. Por cada evento crear, guardar en Ruta 7 una sola vez por id y mostrar en despacho. No cobrar al destinatario. Los envíos manuales no representan ventas. Tarifa en centavos USD de la tienda, no es cotización de Ruta 7.

POST /estado con Content-Type: application/json

{"id":"ID_DE_TIENDA","estado":"recibido"}

Luego asignado → en_camino → entregado. Puede enviar cancelado antes de entregar. Si llega evento cancelar, detener el despacho y confirmar cancelado. Reintentar errores de red con el mismo id. No crear dos viajes.

Los eventos se repiten hasta confirmarlos. Máximo 50 por consulta. 401 clave inválida, 404 envío inexistente, 409 transición inválida. No registrar teléfonos, direcciones o claves en logs. Usar solo para entrega.

La administradora activa la conexión en **Ventas y clientes → Ruta 7 · Delivery** cuando el servidor esté listo. Guardar la clave fuera del código y de la app móvil. Si la tienda revoca la clave, se detienen las consultas. Al reactivar se recuperan los envíos pendientes.

Al guardar el envío, usar un índice único por tienda e id. Si llega una cancelación para un id desconocido, guardar el id como cancelado para evitar altas tardías. El ejemplo es solo de lectura.

Ejemplo del formato de respuesta con datos ficticios

```json
{"prueba":true,"eventos":[{"evento":"crear","id":"demo-001","confirmado":"2026-12-01T12:00:00Z","retiro":{"lat":9.29,"lng":-70.62,"direccion":"Tienda de prueba"},"destino":{"lat":9.28,"lng":-70.61,"direccion":"Dirección ficticia","nombre":"Prueba","telefono":"00000000000"},"tarifa_centavos":150,"cobrar_centavos":0}]}
```

## Catálogo y ventas

Vincula únicamente la tienda existente de Tu Encarguito. La administradora debe habilitar **Activar catálogo y ventas**. El permiso de delivery por sí solo devuelve 403.

- Consulta `GET /catalogo` cada minuto. Asocia los productos existentes una sola vez por identificador, comprobando el código de barras cuando esté disponible. Evita duplicar fichas. Usa `oferta_centavos ?? precio_centavos`. El stock nulo indica que la tienda no controla cantidades. Conserva los agotados como no disponibles. Los importes en centavos ya son finales para Ruta 7. El servidor divide el precio de tienda y la oferta entre 0,85 y redondea cada unidad. Por ejemplo, 850 pasa a 1000. No vuelvas a aplicar el recargo. Multiplica el importe unitario final por la cantidad.
- Guarda `revision` después de importar la lista completa. Consulta `GET /catalogo?desde=REVISION`. Con `sin_cambios: true` conserva la lista anterior.
- Envía `POST /ventas` exclusivamente para ventas pagadas originadas en Ruta 7. Envía el total de mercancía en centavos USD sin delivery ni comisión y usa los IDs de Tu Encarguito.

```json
{"pedido":"R7-123","estado":"pagada","productos":[{"id":"ID_CATALOGO","cantidad":1}],"total_centavos":12000}
```

Mantén la misma referencia por venta. 201 indica alta y 200 repetición. Un 409 requiere conciliación de precio, existencia o referencia. Las devoluciones se concilian manualmente. No solicitar otro conductor por una venta importada.

Los envíos con `manual: true` usan los mismos endpoints de despacho y seguimiento. Toma el origen de `retiro` y el destino de `destino`. Nunca generes una venta por esa solicitud.
