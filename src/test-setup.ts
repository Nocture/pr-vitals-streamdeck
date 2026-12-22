// A test does not stop its plugin, so a poll can still run when the test removes its fake fetch. With the real fetch,
// that poll called the real host and drew "token expired" on the keys of the next test. This fetch never answers.
globalThis.fetch = () => new Promise<Response>(() => {});
