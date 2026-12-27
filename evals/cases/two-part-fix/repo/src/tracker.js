import { describeProblem } from './carrier.js';
import { isFinished, summarise } from './summary.js';

const EMPTY = Object.freeze({ parcelId: null, phase: 'idle', status: null, place: null, updatedAt: null, problem: null });

export function createTracker({ carrier, onChange = () => {}, pollMs = 15_000 }) {
  let view = EMPTY;
  let timer = null;

  function publish(patch) {
    view = { ...view, ...patch };
    onChange(view);
  }

  async function refresh(parcelId) {
    try {
      const summary = summarise(await carrier.lookup(parcelId));
      publish({ phase: 'ready', ...summary, problem: null });
      if (isFinished(summary.status)) return;
    } catch (error) {
      publish({ phase: view.status ? 'ready' : 'failed', problem: describeProblem(error) });
    }
    timer = setTimeout(() => refresh(parcelId), pollMs);
  }

  return {
    get view() {
      return view;
    },

    open(parcelId) {
      publish({ ...EMPTY, parcelId, phase: 'loading' });
      return refresh(parcelId);
    },

    close() {
      clearTimeout(timer);
      publish(EMPTY);
    },
  };
}
