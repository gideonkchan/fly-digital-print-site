// A small in-memory stand-in for the Shopify Admin API, for tests only. It answers the exact queries the
// migration sends, keeps totals the way Shopify does, and records every request that would email someone.
// Options make it stricter, like the real API: searchLag (a new record is not found by search for that many searches),
// crashOnce (throw once on the first call whose query contains that text, as if the run stopped there);
// crashAfter (the same, but the call takes effect first, as if the run stopped before reading the answer);
// refusePhones (phone numbers Shopify's own check refuses as invalid, though they look fine).
export function fakeShopify({ dev = false, searchLag = 0, crashOnce = null, crashAfter = null, cancelLag = 0, refusePhones = [] } = {}) {
  let n = 0;
  const gid = (type) => `gid://shopify/${type}/${++n}`;
  const S = { customers: new Map(), companies: new Map(), locations: new Map(), orders: new Map(), emails: [], calls: 0, dev };
  const born = new Map(); // id -> searches left before search can see it
  const visible = (id) => { const left = born.get(id) ?? 0; if (left > 0) { born.set(id, left - 1); return false; } return true; };
  const isNew = (id) => born.set(id, searchLag);
  let crashed = !crashOnce;
  let crashedAfter = !crashAfter;
  const refundKeys = new Map();
  const c100 = (a) => Math.round(Number(a) * 100);
  const amt = (c) => ({ amount: (c / 100).toFixed(2), currencyCode: 'USD' });
  const credit = (holder) => (holder.credit ? [{ id: holder.creditId ??= gid('StoreCreditAccount'), balance: amt(holder.credit) }] : []);
  const err = (field, message) => [{ field: [field], message, code: 'INVALID' }];

  function handle(query, v) {
    const data = handle1(query, v);
    if (!crashedAfter && query.includes(crashAfter)) { crashedAfter = true; throw Object.assign(new Error('the run stopped here'), { crash: true }); }
    return data;
  }

  function handle1(query, v) {
    S.calls++;
    // Field names the real 2026-10 schema doesn't have (each found on the real test store or in its reference).
    if (/\bjobId\b/.test(query) || /\broleAssignment\b/.test(query)) throw Object.assign(new Error('undefinedField'), { gql: true });
    if (!crashed && query.includes(crashOnce)) { crashed = true; throw Object.assign(new Error('the run stopped here'), { crash: true }); }
    if (query.includes('shop { plan')) return { shop: { plan: { partnerDevelopment: dev } } };
    if (query.includes('customerCreate(')) {
      const i = v.input;
      if ([...S.customers.values()].some((c) => c.email === i.email)) return { customerCreate: { customer: null, userErrors: err('email', 'taken') } };
      if (i.phone && [...S.customers.values()].some((c) => c.phone === i.phone)) return { customerCreate: { customer: null, userErrors: err('phone', 'taken') } };
      if (i.phone && refusePhones.includes(i.phone)) return { customerCreate: { customer: null, userErrors: err('phone', 'Phone is invalid') } };
      const id = gid('Customer');
      S.customers.set(id, { id, ...i, addresses: [], credit: 0 });
      isNew(id);
      return { customerCreate: { customer: { id }, userErrors: [] } };
    }
    if (query.includes('customerUpdate(')) {
      if ('taxExempt' in (v.input ?? {})) S.taxExemptOnUpdate = (S.taxExemptOnUpdate ?? 0) + 1; // the loader must never send it on an update
      if (v.input.emailMarketingConsent) return { customerUpdate: { customer: null, userErrors: err('emailMarketingConsent', 'use customerEmailMarketingConsentUpdate') } };
      const c = S.customers.get(v.input.id); Object.assign(c, { ...v.input, email: c.email }); return { customerUpdate: { customer: { id: c.id }, userErrors: [] } };
    }
    if (query.includes('customerEmailMarketingConsentUpdate(')) { const c = S.customers.get(v.input.customerId); c.emailMarketingConsent = v.input.emailMarketingConsent; return { customerEmailMarketingConsentUpdate: { customer: { id: c.id }, userErrors: [] } }; }
    if (query.includes('customerAddressCreate(')) { const c = S.customers.get(v.customerId); if (S.addressExists?.(c, v.address)) return { customerAddressCreate: { address: null, userErrors: err('address', 'Address already exists') } }; c.addresses.push(v.address); return { customerAddressCreate: { address: { id: gid('MailingAddress') }, userErrors: [] } }; }
    if (query.includes('addressesV2')) {
      const c = S.customers.get(v.id);
      if (!c) return { customer: null };
      const all = c.addresses.map((a) => ({ ...a, zip: S.zipFormat ? S.zipFormat(a.zip) : a.zip, countryCodeV2: a.countryCode }));
      const from = Number(v.after ?? 0); const size = S.addressPageSize ?? 250;
      return { customer: { addressesV2: { nodes: all.slice(from, from + size), pageInfo: { hasNextPage: from + size < all.length, endCursor: String(from + size) } } } };
    }
    if (query.includes('customerDelete(')) {
      const id = v.id;
      if ([...S.orders.values()].some((o) => o.customerId === id)) return { customerDelete: { deletedCustomerId: null, userErrors: err('id', 'has orders') } };
      S.customers.delete(id);
      return { customerDelete: { deletedCustomerId: id, userErrors: [] } };
    }
    if (query.includes('defaultEmailAddress')) { const email = /email:"(.*)"/.exec(v.q)[1]; const dom = email.split('@')[1]; return { customers: { pageInfo: { hasNextPage: false }, nodes: [...S.customers.values()].filter((c) => c.email?.split('@')[1] === dom && visible(c.id)).map((c) => ({ id: c.id, tags: c.tags ?? [], defaultEmailAddress: { emailAddress: c.email } })) } }; }
    if (query.includes('customers(first: 2,')) { const email = /email:"(.*)"/.exec(v.q)[1]; return { customers: { nodes: [...S.customers.values()].filter((c) => c.email === email && visible(c.id)).map((c) => ({ id: c.id, tags: c.tags ?? [], emailMarketingConsent: { marketingState: c.emailMarketingConsent?.marketingState ?? 'NOT_SUBSCRIBED' } })) } }; }
    if (query.includes('customers(first: 100')) return { customers: { nodes: [...S.customers.values()].filter((c) => c.tags?.includes('magento-import')).map((c) => ({ id: c.id })) } };
    if (query.includes('paymentTermsTemplates')) return { paymentTermsTemplates: [{ id: 'gid://shopify/PaymentTermsTemplate/4', paymentTermsType: 'NET', dueInDays: 30 }] };
    if (query.includes('companyCreate(')) {
      const id = gid('Company');
      const loc = gid('CompanyLocation');
      if ([...S.companies.values()].some((c) => c.externalId === v.input.company.externalId)) return { companyCreate: { company: null, userErrors: err('externalId', 'taken') } };
      S.companies.set(id, { id, ...v.input.company, locationId: loc, contacts: [] });
      isNew(id);
      S.locations.set(loc, { id: loc, companyId: id, ...v.input.companyLocation, credit: 0 });
      return { companyCreate: { company: { id, contactRoles: { nodes: [{ id: 'gid://shopify/CompanyContactRole/1', name: 'Location admin' }, { id: 'gid://shopify/CompanyContactRole/2', name: 'Ordering only' }] }, locations: { nodes: [{ id: loc }] } }, userErrors: [] } };
    }
    if (query.includes('companyAssignCustomerAsContact(')) { S.companies.get(v.companyId).contacts.push(v.customerId); return { companyAssignCustomerAsContact: { companyContact: { id: gid('CompanyContact') }, userErrors: [] } }; }
    if (query.includes('companyAssignMainContact(')) return { companyAssignMainContact: { company: { id: v.companyId }, userErrors: [] } };
    if (query.includes('companyContactAssignRole(')) return { companyContactAssignRole: { companyContactRoleAssignment: { id: gid('Role') }, userErrors: [] } };
    if (query.includes('companyLocationTaxSettingsUpdate(')) { S.locations.get(v.id).taxExempt = v.exempt; return { companyLocationTaxSettingsUpdate: { companyLocation: { id: v.id }, userErrors: [] } }; }
    if (query.includes('companies(first: 100')) return { companies: { nodes: [...S.companies.values()].map((c) => ({ id: c.id, externalId: c.externalId })), pageInfo: { hasNextPage: false, endCursor: null } } };
    if (query.includes('companies(first: 5')) {
      const ext = /external_id:"(.*)"/.exec(v.q)[1];
      return { companies: { nodes: [...S.companies.values()].filter((c) => c.externalId === ext && visible(c.id)).map((c) => ({ id: c.id, externalId: c.externalId, locations: { nodes: [{ id: c.locationId }] }, contactRoles: { nodes: [{ id: 'gid://shopify/CompanyContactRole/2', name: 'Ordering only' }] } })) } };
    }
    if (query.includes('companyDelete(')) { const c = S.companies.get(v.id); S.locations.delete(c.locationId); S.companies.delete(v.id); return { companyDelete: { deletedCompanyId: v.id, userErrors: [] } }; }
    if (query.includes('storeCreditAccountCredit(')) {
      if (dev) throw Object.assign(new Error('store credit not available'), { gql: true });
      if (v.input.notify) S.emails.push('credit');
      const h = S.customers.get(v.id) ?? S.locations.get(v.id);
      h.credit += c100(v.input.creditAmount.amount);
      return { storeCreditAccountCredit: { storeCreditAccountTransaction: { amount: { amount: v.input.creditAmount.amount } }, userErrors: [] } };
    }
    if (query.includes('storeCreditAccountDebit(')) {
      const h = [...S.customers.values(), ...S.locations.values()].find((x) => x.creditId === v.id);
      h.credit -= c100(v.input.debitAmount.amount);
      return { storeCreditAccountDebit: { storeCreditAccountTransaction: { amount: { amount: v.input.debitAmount.amount } }, userErrors: [] } };
    }
    if (query.includes('node(id: $id)')) { const h = S.customers.get(v.id) ?? S.locations.get(v.id); return { node: h ? { storeCreditAccounts: { nodes: credit(h) } } : null }; }
    if (query.includes('locations(first: 1)')) return { locations: { nodes: [{ id: 'gid://shopify/Location/1' }] } };
    if (query.includes('orderCreate(')) {
      const o = v.order;
      const opt = v.options ?? {};
      if (opt.sendReceipt !== false || opt.sendFulfillmentReceipt !== false) S.emails.push('order receipt');
      if (o.fulfillment?.notifyCustomer) S.emails.push('fulfilment');
      const lines = o.lineItems.reduce((s, l) => s + c100(l.priceSet.shopMoney.amount) * l.quantity, 0);
      const total = lines + o.shippingLines.reduce((s, l) => s + c100(l.priceSet.shopMoney.amount), 0) + o.taxLines.reduce((s, l) => s + c100(l.priceSet.shopMoney.amount), 0) - (o.discountCode ? c100(o.discountCode.itemFixedDiscountCode.amountSet.shopMoney.amount) : 0);
      const paid = o.transactions.reduce((s, t) => s + c100(t.amountSet.shopMoney.amount), 0);
      if (o.financialStatus === 'PAID' && paid !== total) return { orderCreate: { order: null, userErrors: err('transactions', `paid ${paid} != total ${total}`) } };
      const id = gid('Order');
      const order = { id, name: o.name, processedAt: o.processedAt, tags: o.tags, customAttributes: (o.customAttributes ?? []).map(({ key, value }) => ({ key, value })), customerId: o.customer.toAssociate.id, total, refunded: 0, lineItems: o.lineItems.map((l) => ({ id: gid('LineItem'), ...l })), transactions: o.transactions.map((t) => ({ id: gid('OrderTransaction'), kind: 'SALE', status: 'SUCCESS', gateway: t.gateway, amountSet: t.amountSet, parentTransaction: null })), cancelled: false, closed: Boolean(o.closedAt), refunds: [], companyLocationId: o.companyLocationId };
      S.orders.set(id, order);
      isNew(id);
      return { orderCreate: { order: { id, lineItems: { nodes: order.lineItems.map((l) => ({ id: l.id })) }, transactions: order.transactions.map(({ id: tid, gateway, amountSet }) => ({ id: tid, gateway, amountSet })) }, userErrors: [] } };
    }
    if (query.includes('orderCancel(')) { if (!query.includes('notifyCustomer: false')) S.emails.push('cancel'); { const o = S.orders.get(v.orderId ?? v.id); S.cancelCalls = (S.cancelCalls ?? 0) + 1; if (cancelLag) o.cancelIn = cancelLag; else o.cancelled = true; } return { orderCancel: { job: { id: 'j' }, orderCancelUserErrors: [] } }; }
    if (query.includes('customAttributes { key value } } }') && query.includes('order(id: $id)')) { const o = S.orders.get(v.id); return { order: o ? { customAttributes: o.customAttributes } : null }; }
    if (query.includes('orderUpdate(')) {
      const o = S.orders.get(v.input.id);
      if (!o) return { orderUpdate: { order: null, userErrors: err('id', 'Order does not exist') } };
      if (v.input.customAttributes) o.customAttributes = v.input.customAttributes.map(({ key, value }) => ({ key, value }));
      S.orderUpdates = (S.orderUpdates ?? 0) + 1;
      return { orderUpdate: { order: { id: o.id }, userErrors: [] } };
    }
    if (query.includes('order(id: $id)')) { const o = S.orders.get(v.id); if (o.cancelIn && --o.cancelIn === 0) o.cancelled = true; return { order: { cancelledAt: o.cancelled ? '2026-01-01T00:00:00Z' : null, lineItems: { nodes: o.lineItems.map((l) => ({ id: l.id, quantity: l.quantity })) }, transactions: o.transactions, refunds: o.refunds } }; }
    if (query.includes('refundCreate(')) {
      // Required since 2026-04: the same key returns the first answer and makes nothing new.
      if (!/refundCreate\(input: \$input\) @idempotent\(key: \$key\)/.test(query) || !v.key) throw Object.assign(new Error('idempotency key required'), { gql: true });
      if (refundKeys.has(v.key)) return refundKeys.get(v.key);
      if (v.input.notify !== false) S.emails.push('refund');
      const o = S.orders.get(v.input.orderId);
      const sum = v.input.transactions.reduce((s, t) => s + c100(t.amount), 0);
      for (const t of v.input.transactions) {
        const parent = o.transactions.find((x) => x.id === t.parentId && x.kind === 'SALE');
        if (!parent) return { refundCreate: { refund: null, userErrors: err('parentId', 'unknown') } };
        const used = o.transactions.filter((x) => x.kind === 'REFUND' && x.parentTransaction?.id === parent.id).reduce((a, x) => a + c100(x.amountSet.shopMoney.amount), 0);
        if (used + c100(t.amount) > c100(parent.amountSet.shopMoney.amount)) return { refundCreate: { refund: null, userErrors: err('amount', 'more than the payment has left') } };
      }
      for (const l of v.input.refundLineItems) {
        const li = o.lineItems.find((x) => x.id === l.lineItemId);
        if (!li) return { refundCreate: { refund: null, userErrors: err('lineItemId', 'unknown') } };
        const done = o.refunds.flatMap((r) => r.refundLineItems.nodes).filter((n) => n.lineItem.id === li.id).reduce((a, n) => a + n.quantity, 0);
        if (done + l.quantity > li.quantity) return { refundCreate: { refund: null, userErrors: err('quantity', 'more than the line has left') } };
      }
      for (const t of v.input.transactions) o.transactions.push({ id: gid('OrderTransaction'), kind: 'REFUND', status: 'SUCCESS', gateway: t.gateway, amountSet: { shopMoney: amt(c100(t.amount)) }, parentTransaction: { id: t.parentId } });
      o.refunded += sum;
      const rid = gid('Refund');
      o.refunds.push({ id: rid, note: v.input.note, refundLineItems: { nodes: v.input.refundLineItems.map((l) => ({ lineItem: { id: l.lineItemId }, quantity: l.quantity })) } });
      const out = { refundCreate: { refund: { id: rid }, userErrors: [] } };
      refundKeys.set(v.key, out);
      return out;
    }
    if (query.includes('orders(first: 10,')) { const name = /name:"(.*)"/.exec(v.q)[1]; return { orders: { nodes: [...S.orders.values()].filter((o) => o.name === name && visible(o.id)).map((o) => ({ id: o.id, name: o.name })) } }; }
    if (query.includes('orders(first: 250')) return { orders: { nodes: [...S.orders.values()].filter((o) => o.tags.includes('magento-import')).map((o) => ({ name: o.name, processedAt: o.processedAt, customAttributes: o.customAttributes ?? [], totalPriceSet: { shopMoney: amt(o.total) }, totalRefundedSet: { shopMoney: amt(o.refunded) } })), pageInfo: { hasNextPage: false, endCursor: null } } };
    if (query.includes('orders(first: 100')) return { orders: { nodes: [...S.orders.values()].filter((o) => o.tags.includes('magento-import')).map((o) => ({ id: o.id, cancelledAt: o.cancelled ? 'x' : null })) } };
    if (query.includes('orderDelete(')) {
      const o = S.orders.get(v.id);
      if (!o.closed && !o.cancelled) return { orderDelete: { deletedId: null, userErrors: err('orderId', 'open orders cannot be deleted') } };
      S.orders.delete(v.id);
      return { orderDelete: { deletedId: v.id, userErrors: [] } };
    }
    throw new Error(`fake Shopify: unhandled query ${query.slice(0, 60)}`);
  }

  async function fetchImpl(url, init) {
    const { query, variables } = JSON.parse(init.body);
    try {
      const data = handle(query, variables ?? {});
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (e) {
      if (e.crash) throw e;
      if (e.gql) return { ok: true, status: 200, json: async () => ({ errors: [{ message: e.message, extensions: { code: 'ACCESS_DENIED' } }] }) };
      throw e;
    }
  }
  return { S, fetchImpl };
}
