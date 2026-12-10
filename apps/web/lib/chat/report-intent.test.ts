import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportRequirements } from './report-intent';

test('preserves explicitly broader coverage scopes', () => {
  const narrow = 'Хватает ли денег на расчётных счетах, чтобы закрыть задолженность поставщикам и по налогам?';
  assert.ok(reportRequirements(narrow).some(rule => rule.value === 'current_bank_suppliers_taxes'));
  for (const extra of [' и по соцстрахованию', ' включая валютные счета', ' и счёт 69']) {
    assert.ok(!reportRequirements(narrow + extra).some(rule => rule.value === 'current_bank_suppliers_taxes'));
  }
});

test('collection priorities need two dates at both ledger and counterparty level', () => {
  const rules = reportRequirements('С кем из покупателей связаться в первую очередь с учётом роста задолженности?');
  assert.deepEqual(rules.filter(rule => rule.option === 'compareFrom').map(rule => rule.name),['get_balance','get_analytics_balance']);
});

test('general period cost reduction uses the accumulation accounts, preserving explicit alternate scopes', () => {
  const rules = reportRequirements('Сколько затрат за март и как их снизить?');
  assert.ok(rules.some(rule => rule.value==='operating_costs'));
  assert.ok(!reportRequirements('Сколько расходов по счёту 90 и как их уменьшить?').some(rule => rule.value==='operating_costs'));
});
