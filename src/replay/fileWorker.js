import { encodeReplay, decodeReplay, MAX_FILE } from "./format.js";
import { selectReplay } from "./timeline.js";

self.onmessage = async ({ data }) => {
  try {
    if (data.file) {
      if (data.file.size > MAX_FILE) throw new Error("回放文件过大");
      const replay = await decodeReplay(await data.file.arrayBuffer());
      self.postMessage({ replay }, replay.blocks.map(b => b.buffer));
    } else {
      const bytes = await encodeReplay(selectReplay(data.replay, data.choice));
      self.postMessage({ bytes }, [bytes.buffer]);
    }
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
