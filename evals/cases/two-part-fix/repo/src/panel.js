const WIDTH = 44;

const time = iso => iso.slice(0, 16).replace('T', ' ');

export function renderPanel(view, parcels) {
  if (!view.parcelId) return ['Pick a parcel to follow'];
  const parcel = parcels.find(({ id }) => id === view.parcelId);
  const lines = [`${parcel?.description ?? 'Parcel'} (${view.parcelId})`, '-'.repeat(WIDTH)];
  if (view.phase === 'loading') lines.push('Looking it up...');
  if (view.status) lines.push(view.place ? `${view.status}, ${view.place}` : view.status);
  if (view.updatedAt) lines.push(`Last scan ${time(view.updatedAt)}`);
  if (view.problem) lines.push(`! ${view.problem}`);
  return lines;
}
