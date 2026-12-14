import { wordDiff } from './wordDiff';
self.onmessage = (event: MessageEvent<{ a: string; b: string }>) => {
  self.postMessage(wordDiff(event.data.a, event.data.b));
};
