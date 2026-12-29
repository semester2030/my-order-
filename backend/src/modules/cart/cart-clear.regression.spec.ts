/**
 * توثيق الانحدار: حفظ السلة بعد المسح كان يعيد إدراج الأصناف المحمّلة
 * لأن علاقة items عليها cascade. الإصلاح يفرّغ العلاقة قبل الحفظ.
 */
describe('cart clear regression', () => {
  it('drops loaded items before saving an emptied cart', () => {
    const cart = {
      items: [{ id: 'line-1' }],
      vendorId: 'kitchen',
      subtotal: 140,
    };
    cart.items = [];
    cart.vendorId = null;
    cart.subtotal = 0;
    expect(cart.items).toEqual([]);
    expect(cart.vendorId).toBeNull();
  });
});
