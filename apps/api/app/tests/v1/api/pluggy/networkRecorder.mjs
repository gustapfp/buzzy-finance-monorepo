// Preloaded before the fakes, in the place of the network: whatever a fake lets through ends here.
globalThis.networkCalls = [];
globalThis.fetch = async (input, init) => {
  globalThis.networkCalls.push({ input, init });
  return new Response("from the network", { status: 299 });
};
