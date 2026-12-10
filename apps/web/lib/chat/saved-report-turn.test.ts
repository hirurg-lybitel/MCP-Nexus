import assert from 'node:assert/strict';
import { it } from 'node:test';
import { SavedReportSelection } from './saved-report-turn';
const configs = [
  { id: 1, name: 'Основная', className: 'TAccCirculationListConfig', showInExplorer: 1 },
  { id: 2, name: 'Детальная', className: 'TAccCirculationListConfig', showInExplorer: 0 },
  { id: 3, name: 'Карта поставщика', className: 'TAccCardConfig', showInExplorer: 1 },
];
it('chooses a visible trial balance from a mixed list', () => {
  const turn = new SavedReportSelection('Перечисли карты и ОСВ. Запусти одну ОСВ.');
  turn.recordList({ configs });
  assert.equal(turn.validate(1), undefined);
  assert.deepEqual(turn.validate(3)?.candidates, [{ id: 1, name: 'Основная', className: 'TAccCirculationListConfig' }]);
});
it('honours an explicitly named hidden report', () => {
  const turn = new SavedReportSelection('Сформируй ОСВ «Детальная»');
  turn.recordList({ configs });
  assert.equal(turn.validate(2), undefined);
  assert.ok(turn.validate(1));
});
