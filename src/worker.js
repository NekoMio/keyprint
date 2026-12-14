import { search } from './search.js';

self.onmessage = async ({ data }) => {
  try {
    const result = await search(data, stats => self.postMessage({ stats }));
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message || '生成失败，请检查浏览器兼容性' });
  }
};
