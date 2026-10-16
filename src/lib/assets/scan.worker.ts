import {extractStoryRefs} from "./references";

// Parses Story files off the main thread for the asset usage scan.

interface Request {
  id: number;
  items: {file: string; text: string}[];
}

self.onmessage = (event: MessageEvent<Request>) => {
  const {id, items} = event.data;
  const results = items.map((item) => {
    try {
      return {file: item.file, refs: extractStoryRefs(item.file, item.text)};
    } catch {
      return {file: item.file, refs: []};
    }
  });
  self.postMessage({id, results});
};
