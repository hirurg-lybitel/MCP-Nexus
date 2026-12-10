import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BalanceScopeSummary } from './balance-scope-summary';

test('only reconciles matching company, date and account scope, preserving exact expanded amounts', () => {
  const scopes = new BalanceScopeSummary();
  const base = { accountAlias:'62', accountKey:12, companyKey:3, companyName:'ABC', withSubAccounts:true, dateEnd:'2026-03-31' };
  const ledger = { ...base, fieldName:'ACCOUNTKEY', totals:{debitNcu:'5.1234',creditNcu:'1'} };
  const analytics = { ...base, fieldLabel:'Клиент', totals:{debitNcu:'10.1234',creditNcu:'6'} };
  scopes.capture('get_balance', JSON.stringify(ledger));
  scopes.capture('get_analytics_balance', JSON.stringify({...analytics,companyKey:4}));
  scopes.capture('get_analytics_balance', JSON.stringify({...analytics,dateEnd:'2026-03-30'}));
  scopes.capture('get_analytics_balance', JSON.stringify({...analytics,withSubAccounts:false}));
  assert.equal(scopes.render('ru'),'');
  scopes.capture('get_analytics_balance', JSON.stringify(analytics));
  const text = scopes.render('ru');
  assert.match(text,/Сальдо по счёту.*5,1234/);
  assert.match(text,/аналитике «Клиент».*10,1234/);
});
