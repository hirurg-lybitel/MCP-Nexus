import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createChatStore } from '@/stores/useChatStore';
import type { Message } from '@/types';

const question: Message = { id: 'question', role: 'user', content: 'Show the report', timestamp: new Date('2026-12-01T10:00:00Z') };
const table: Message = {
  id: 'table',
  role: 'assistant',
  content: '',
  timestamp: new Date('2026-12-01T10:00:10Z'),
  tableData: { columns: [{ key: 'amount', label: 'Amount' }], rows: [{ amount: -15 }] },
};

function openSession() {
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
  return () => createChatStore(storage);
}

describe('chat session', () => {
  it('restores the draft, dates and pinned table, and clears history independently', async () => {
    const open = openSession();
    const chat = open().getState();
    chat.startTurn(question);
    chat.appendTurnMessages(question.id, [table]);
    chat.finishTurn(question.id);
    chat.setPinnedMessage(table.id);
    chat.setDraft('Another question');

    const restored = open();
    await restored.persist.rehydrate();
    assert.equal(restored.getState().draft, 'Another question');
    assert.equal(restored.getState().pinnedMessageId, table.id);
    assert.equal(restored.getState().messages[0]?.content, question.content);
    assert.deepEqual(restored.getState().messages[0]?.timestamp, question.timestamp);
    assert.deepEqual(restored.getState().messages[1]?.tableData, table.tableData);

    restored.getState().clearHistory();
    const cleared = open();
    await cleared.persist.rehydrate();
    assert.equal(cleared.getState().draft, 'Another question');
    assert.deepEqual(cleared.getState().messages, []);
    assert.equal(cleared.getState().pinnedMessageId, null);
  });

  it('interrupts a pending turn when restored', async () => {
    const open = openSession();
    open().getState().startTurn(question);
    const restored = open();
    await restored.persist.rehydrate();
    assert.equal(restored.getState().messages[0]?.turnStatus, 'interrupted');
  });

  it('ignores a stopped turn’s late results and retries in place without clearing the draft', () => {
    const store = openSession()();
    const chat = store.getState();
    chat.startTurn(question);
    chat.appendTurnMessages(question.id, [table]);
    chat.setPinnedMessage(table.id);
    chat.finishTurn(question.id, 'stopped');
    chat.appendTurnMessages(question.id, [{ ...table, id: 'late' }]);
    assert.equal(store.getState().messages.length, 2);

    chat.startTurn({ ...question, id: 'next' });
    chat.finishTurn('next');
    chat.setDraft('Draft');
    chat.startTurn(question, true);
    assert.equal(store.getState().pinnedMessageId, null);
    chat.appendTurnMessages(question.id, [table]);
    chat.finishTurn(question.id);
    assert.equal(store.getState().draft, 'Draft');
    assert.deepEqual(store.getState().messages.map((message) => message.id), [question.id, table.id, 'next']);
  });
});
