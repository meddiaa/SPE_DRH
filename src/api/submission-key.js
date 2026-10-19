// The key belongs to one actor, form flow and payload. Keep it after a lost
// response so a retry retrieves the already-created database request.
export function createSubmissionKey() {
  let previous = null;
  return function keyFor(context, payload) {
    const fingerprint = JSON.stringify([context, payload]);
    if (previous?.fingerprint !== fingerprint) {
      previous = { fingerprint, key: globalThis.crypto.randomUUID() };
    }
    return previous.key;
  };
}
