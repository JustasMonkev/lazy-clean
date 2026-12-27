export function createQueue(send, { retries = 2 } = {}) {
  const pending = [];
  let active = null;

  async function drain() {
    await null;
    while (pending.length) {
      const job = pending.shift();
      try {
        job.resolve(await send(job.value));
      } catch (error) {
        if (job.attempt >= retries) job.reject(error);
        else pending.push({ ...job, attempt: job.attempt + 1 });
      }
    }
    active = null;
  }

  return {
    save(value) {
      return new Promise((resolve, reject) => {
        pending.push({ value, attempt: 0, resolve, reject });
        active ??= drain();
      });
    },
    get size() {
      return pending.length;
    },
  };
}
