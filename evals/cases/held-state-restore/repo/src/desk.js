import { createClosedTabs } from './closed.js';
import { createHistory } from './history.js';
import { fromSaved, toSaved } from './session.js';
import { checkSettings, createTab } from './tab.js';

export function createDesk(saved) {
  const state = fromSaved(saved);
  const closed = createClosedTabs();
  const history = createHistory();
  const listeners = new Set();
  let nextId = Math.max(0, ...state.tabs.map(tab => tab.id)) + 1;

  const changed = () => { for (const listener of [...listeners]) listener(); };
  const isOpen = id => state.tabs.some(tab => tab.id === id);

  function find(id) {
    const tab = state.tabs.find(item => item.id === id);
    if (!tab) throw new Error(`No open tab ${id}`);
    return tab;
  }

  return {
    tabs: () => state.tabs.map(tab => ({ ...tab })),
    active: () => (state.activeId === null ? null : { ...find(state.activeId) }),
    sidebar: () => state.sidebar,

    open(source, settings = {}) {
      checkSettings(settings);
      const tab = createTab(nextId++, source, settings);
      state.tabs.push(tab);
      state.activeId = tab.id;
      changed();
      return { ...tab };
    },

    set(id, settings) {
      checkSettings(settings);
      const tab = find(id);
      history.record(tab, settings);
      Object.assign(tab, settings);
      changed();
    },

    undo() {
      const change = history.takeLast(isOpen);
      if (!change) return false;
      Object.assign(find(change.id), change.before);
      changed();
      return true;
    },

    activate(id) {
      state.activeId = find(id).id;
      changed();
    },

    close(id) {
      const tab = find(id);
      const position = state.tabs.indexOf(tab);
      state.tabs.splice(position, 1);
      closed.add(tab, position);
      if (state.activeId === id) {
        state.activeId = (state.tabs[position] ?? state.tabs.at(-1))?.id ?? null;
      }
      changed();
    },

    reopen() {
      const last = closed.takeLast();
      if (!last) return null;
      state.tabs.splice(last.position || state.tabs.length, 0, last.tab);
      state.activeId = last.tab.id;
      changed();
      return { ...last.tab };
    },

    resizeSidebar(columns) {
      if (!Number.isInteger(columns) || columns < 0) {
        throw new RangeError('Sidebar width must be a whole number of columns');
      }
      state.sidebar = columns;
      changed();
    },

    save: () => toSaved(state),

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
