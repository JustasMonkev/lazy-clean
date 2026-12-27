const LABELS = {
  created: 'Label created',
  picked_up: 'Picked up',
  in_transit: 'On the way',
  at_depot: 'At depot',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  returned: 'Returned to sender',
};

const FINISHED = new Set([LABELS.delivered, LABELS.returned]);

export function summarise(events) {
  const latest = events.reduce((newest, event) => (!newest || event.at > newest.at ? event : newest), null);
  if (!latest) return { status: 'No scans yet', place: null, updatedAt: null };
  return {
    status: LABELS[latest.code] ?? latest.code,
    place: latest.place ?? null,
    updatedAt: latest.at,
  };
}

export const isFinished = status => FINISHED.has(status);
