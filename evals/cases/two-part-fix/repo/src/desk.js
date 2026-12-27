import { renderPanel } from './panel.js';
import { createTracker } from './tracker.js';

export function createDesk({ parcels, carrier, draw, pollMs }) {
  let selected = -1;

  const rows = () => parcels.map(({ id, description }, index) => `${index === selected ? '>' : ' '} ${index + 1}. ${description} (${id})`);

  const redraw = view => draw([...rows(), '', ...renderPanel(view, parcels)].join('\n'));

  const tracker = createTracker({ carrier, pollMs, onChange: redraw });

  return {
    show: () => redraw(tracker.view),

    select(index) {
      if (index === selected || !parcels[index]) return;
      selected = index;
      return tracker.open(parcels[index].id);
    },

    close() {
      selected = -1;
      tracker.close();
    },
  };
}
