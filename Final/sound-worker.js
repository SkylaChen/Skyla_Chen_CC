let model;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      const { loadModel } = await import('./sketch3-yamnet.js');
      model = await loadModel();
      self.postMessage({ ready: true });
      return;
    }
    const result = model.classify(data.frame, data.rate);
    self.postMessage({ categories: result[0]?.classifications[0]?.categories ?? [] });
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};
