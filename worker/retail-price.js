function retailPrice(value) {
  const formatted = Number(value).toFixed(2);
  const [dollars, cents] = formatted.split('.');
  return '<span class="price retail-price" aria-label="' + formatted + ' dólares estadounidenses">' +
    '<span class="retail-currency">$</span>' +
    '<span class="retail-dollars">' + dollars + '</span>' +
    '<span class="retail-cents">.' + cents + '</span></span>';
}
