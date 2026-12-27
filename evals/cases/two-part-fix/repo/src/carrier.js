export class CarrierError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message, { cause });
    this.name = 'CarrierError';
    this.status = status;
  }
}

export function createCarrier({ baseUrl, apiKey, fetch = globalThis.fetch }) {
  return {
    async lookup(parcelId) {
      const url = new URL(`/v2/parcels/${encodeURIComponent(parcelId)}/events`, baseUrl);
      let response;
      try {
        response = await fetch(url, { headers: { authorization: `Bearer ${apiKey}` } });
      } catch (cause) {
        throw new CarrierError('carrier unreachable', { cause });
      }
      if (!response.ok) throw new CarrierError(`carrier answered ${response.status}`, { status: response.status });
      const { events } = await response.json();
      return events.map(({ code, location, timestamp }) => ({ code, place: location, at: timestamp }));
    },
  };
}

export function describeProblem(error) {
  if (error.status === 404) return 'The carrier does not know this parcel';
  if (error.status === 429) return 'Too many lookups, slowing down';
  if (error instanceof CarrierError) return 'The carrier is not answering';
  return 'Something went wrong';
}
