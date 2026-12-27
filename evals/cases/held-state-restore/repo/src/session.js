import { basename } from 'node:path';
import { TAB_DEFAULTS } from './tab.js';

export const VERSION = 2;
export const SIDEBAR_WIDTH = 28;

function restoreTab(saved) {
  return {
    id: saved.id,
    source: saved.source,
    title: saved.title || basename(saved.source),
    level: saved.level || TAB_DEFAULTS.level,
    filter: saved.filter || TAB_DEFAULTS.filter,
    wrap: saved.wrap || TAB_DEFAULTS.wrap,
    follow: saved.follow || TAB_DEFAULTS.follow,
    context: saved.context || TAB_DEFAULTS.context,
    line: saved.line || TAB_DEFAULTS.line,
    limit: saved.limit || TAB_DEFAULTS.limit,
  };
}

export function toSaved({ tabs, activeId, sidebar }) {
  return {
    version: VERSION,
    active: tabs.findIndex(tab => tab.id === activeId),
    sidebar,
    tabs: tabs.map(tab => ({ ...tab })),
  };
}

export function fromSaved(saved) {
  if (!saved) return { tabs: [], activeId: null, sidebar: SIDEBAR_WIDTH };
  if (!(saved.version <= VERSION)) {
    throw new Error(`Cannot read a desk of version ${saved.version}`);
  }
  const tabs = saved.tabs.map(restoreTab);
  const active = tabs[saved.active || tabs.length - 1] ?? tabs.at(-1);
  return {
    tabs,
    activeId: active?.id ?? null,
    sidebar: saved.sidebar || SIDEBAR_WIDTH,
  };
}
