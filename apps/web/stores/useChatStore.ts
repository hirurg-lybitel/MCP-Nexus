import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { ChatTurnStatus, Message } from '@/types';

interface ChatSession {
  messages: Message[];
  draft: string;
  pinnedMessageId: string | null;
}

interface ChatState extends ChatSession {
  setDraft: (draft: string) => void;
  setPinnedMessage: (id: string | null) => void;
  startTurn: (message: Message, retry?: boolean) => void;
  appendTurnMessages: (turnId: string, messages: Message[]) => void;
  updateMessages: (update: (messages: Message[]) => Message[]) => void;
  finishTurn: (turnId: string, status?: ChatTurnStatus, errorKey?: string) => void;
  clearHistory: () => void;
}

export function restoreChatSession(session: ChatSession): ChatSession {
  const pendingIds = new Set(
    session.messages.filter((message) => message.turnStatus === 'pending').map((message) => message.id)
  );
  const messages = session.messages.map((message): Message => ({
    ...message,
    timestamp: new Date(message.timestamp),
    turnStatus: pendingIds.has(message.id) ? 'interrupted' : message.turnStatus,
    planData: message.planData && message.turnId && pendingIds.has(message.turnId)
      ? pausePlan(message.planData)
      : message.planData,
  }));
  return {
    ...session,
    messages,
    pinnedMessageId: messages.find((message) => message.id === session.pinnedMessageId && message.tableData)?.id ?? null,
  };
}

function pausePlan(plan: NonNullable<Message['planData']>) {
  return {
    ...plan,
    discoverySteps: plan.discoverySteps.map((step) =>
      step.status === 'running' ? { ...step, status: 'pending' as const } : step
    ),
  };
}

export function createChatStore(storage: StateStorage) {
  return create<ChatState>()(
    persist(
      (set) => ({
        messages: [],
        draft: '',
        pinnedMessageId: null,
        setDraft: (draft) => set({ draft }),
        setPinnedMessage: (pinnedMessageId) => set({ pinnedMessageId }),
        startTurn: (message, retry = false) => set((state) => {
          const pending: Message = { ...message, turnStatus: 'pending', turnErrorKey: undefined };
          if (!retry) {
            return { messages: [...state.messages, pending], draft: '' };
          }
          const messages = state.messages
            .filter((entry) => entry.turnId !== message.id)
            .map((entry) => entry.id === message.id ? pending : entry);
          return {
            messages,
            pinnedMessageId: messages.some((entry) => entry.id === state.pinnedMessageId)
              ? state.pinnedMessageId : null,
          };
        }),
        appendTurnMessages: (turnId, entries) => set((state) => {
          const parent = state.messages.findIndex((message) => message.id === turnId && message.turnStatus === 'pending');
          if (parent < 0 || !entries.length) return state;
          const next = state.messages.findIndex((message, index) => index > parent && message.role === 'user');
          const insertAt = next < 0 ? state.messages.length : next;
          return {
            messages: [
              ...state.messages.slice(0, insertAt),
              ...entries.map((entry) => ({ ...entry, turnId })),
              ...state.messages.slice(insertAt),
            ],
          };
        }),
        updateMessages: (update) => set((state) => ({ messages: update(state.messages) })),
        finishTurn: (turnId, turnStatus, turnErrorKey) => set((state) => ({
          messages: state.messages.map((message) => {
            if (message.id === turnId && message.turnStatus === 'pending') {
              return { ...message, turnStatus, turnErrorKey };
            }
            if (turnStatus && message.turnId === turnId && message.planData) {
              return { ...message, planData: pausePlan(message.planData) };
            }
            return message;
          }),
        })),
        clearHistory: () => set({ messages: [], pinnedMessageId: null }),
      }),
      {
        name: 'mcp-nexus-chat-session',
        storage: createJSONStorage(() => storage),
        skipHydration: true,
        partialize: ({ messages, draft, pinnedMessageId }) => ({ messages, draft, pinnedMessageId }),
        merge: (saved, state) => saved ? { ...state, ...restoreChatSession(saved as ChatSession) } : state,
        onRehydrateStorage: () => (_state, error) => {
          if (error) useChatStorageFailure.setState({ failed: true });
        },
      },
    ),
  );
}

export const useChatStorageFailure = create(() => ({ failed: false }));

export const useChatStore = createChatStore({
  getItem: (key) => window.sessionStorage.getItem(key),
  setItem: (key, value) => {
    try {
      window.sessionStorage.setItem(key, value);
      if (useChatStorageFailure.getState().failed) {
        useChatStorageFailure.setState({ failed: false });
      }
    } catch {
      useChatStorageFailure.setState({ failed: true });
    }
  },
  removeItem: (key) => window.sessionStorage.removeItem(key),
});
