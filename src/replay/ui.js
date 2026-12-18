import { HZ, clock, selectReplay } from "./timeline.js";

const el = id => document.getElementById("replay" + id);

export function initReplayUI({ renderer, resize, holdResults, releaseResults }) {
  const modal = el("Viewer"), fileInput = el("File"), choice = el("Choice");
  const save = el("Save"), link = el("Link"), share = el("Share"), note = el("Note");
  const resultButtons = [document.getElementById("resultsHomeBtn"), document.getElementById("resultsRestartBtn"),
    choice, save, el("Watch")];
  function setBusy(busy) {
    for (const button of resultButtons) button.disabled = busy;
  }
  let recording = null, player = null, download = null, job = null;
  let held = false, generation = 0;

  // 只响应显式导入/下载。发给 Worker 的分块按值复制，原始内存仍可重复回放、裁剪。
  function fileJob(message) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./fileWorker.js", import.meta.url), { type: "module" });
      function done(result, err) {
        worker.terminate();
        job = null;
        if (err) reject(new Error(err));
        else resolve(result);
      }
      job = { cancel: () => done(null, "已取消") };
      worker.onmessage = ({ data }) => done(data, data.error);
      worker.onerror = () => done(null, "文件处理失败，请重试");
      worker.onmessageerror = worker.onerror;
      try { worker.postMessage(message); } catch (err) { done(null, err.message); }
    });
  }

  function hold() {
    if (held || !recording) return;
    held = true;
    holdResults();
  }
  function clearDownload() {
    if (download) URL.revokeObjectURL(link.href);
    link.removeAttribute("href");
    download = null;
    link.hidden = share.hidden = true;
  }
  function describe() {
    clearDownload();
    const m = recording.meta;
    note.textContent = choice.value !== "full" ? "每次超车前后各 10 秒 · 重叠片段自动合并" :
      m.truncated ? "已达内存上限，只保留前段" :
      m.player < 0 ? "仅含观赛期间 · 离开结算前请手动下载" :
      m.events.length ? "识别到 " + m.events.length + " 次超车 · 可选高光，离开前请下载" : "未识别到个人超车 · 离开前请下载";
  }
  function results(data) {
    recording = data;
    el("Actions").hidden = !data;
    if (!data) return;
    const { meta: m } = data;
    const title = m.truncated ? "比赛前段" : m.player < 0 ? "观赛记录" : "完整比赛";
    choice.replaceChildren(new Option(title + " · " + clock((m.frames - 1) / HZ), "full"));
    if (m.events.length) {
      choice.add(new Option("我的超车合集 · " + m.events.length + " 次", "passes"));
      m.events.forEach((ev, i) => {
        const car = m.cars[ev.other];
        choice.add(new Option(clock(ev.frame / HZ) + " 超越 #" + car.number + " " + car.name, String(i)));
      });
    }
    describe();
  }

  function close() {
    generation++;
    job?.cancel();
    player?.dispose();
    player = null;
    if (modal.open) {
      modal.close();
      document.getElementById("game").classList.remove("replay-active");
      resize();
    }
    el("Controls").hidden = true;
  }
  function reset() {
    close();
    if (held) releaseResults();
    held = false;
    clearDownload();
    choice.replaceChildren();
    setBusy(false);
    results(null);
  }
  function fail(err) {
    player?.dispose();
    player = null;
    el("Controls").hidden = true;
    el("Loading").hidden = false;
    el("Loading").textContent = "无法打开回放 · " + err.message;
  }
  async function open(file) {
    if (modal.open || job) return;
    const ticket = ++generation;
    el("Title").textContent = "比赛回放";
    el("Telemetry").textContent = "";
    el("Loading").hidden = false;
    el("Loading").textContent = file ? "正在校验本地回放…" : "正在准备赛道…";
    el("Exit").textContent = file ? "返回大厅" : "返回结算";
    modal.showModal();
    document.getElementById("game").classList.add("replay-active");
    try {
      const data = file ? (await fileJob({ file })).replay : selectReplay(recording, choice.value);
      if (ticket !== generation) return;
      const [{ createPlayer }, backend] = await Promise.all([import("./player.js"), renderer()]);
      if (ticket !== generation) return;
      resize();
      player = createPlayer(data, backend, !!file);
      el("Loading").hidden = true;
      el("Controls").hidden = false;
    } catch (err) {
      if (ticket === generation) fail(err);
    }
  }

  el("Import").onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (file) open(file);
  };
  choice.onpointerdown = hold;
  choice.onchange = () => { hold(); describe(); };
  el("Watch").onclick = () => { hold(); open(); };
  el("Exit").onclick = close;
  modal.oncancel = e => { e.preventDefault(); close(); };
  modal.onkeydown = e => e.stopPropagation();
  save.onclick = async () => {
    if (!recording || job) return;
    hold();
    clearDownload();
    const ticket = ++generation;
    setBusy(true);
    note.textContent = "正在本机打包回放…";
    try {
      const { bytes } = await fileJob({ replay: recording, choice: choice.value });
      if (ticket !== generation) return;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "");
      const kind = choice.value === "full" ? "race" : "passes";
      const name = ["speed3d", recording.meta.trackId, kind, stamp].join("-") + ".gpr";
      download = new File([bytes], name, { type: "application/octet-stream" });
      link.href = URL.createObjectURL(download);
      link.download = name;
      link.hidden = false;
      note.textContent = "回放已生成 · " + (bytes.length / 1e6).toFixed(2) + " MB";
      link.click();
      share.hidden = !navigator.canShare?.({ files: [download] });
    } catch (err) {
      if (ticket === generation) note.textContent = "下载失败 · " + err.message;
    } finally {
      if (ticket === generation) setBusy(false);
    }
  };
  share.onclick = async () => {
    try { await navigator.share({ files: [download] }); }
    catch (err) { if (err.name !== "AbortError") note.textContent = "请使用重新下载保存文件"; }
  };
  return {
    results, reset,
    get active() { return modal.open; },
    render(ts) {
      try { player?.render(ts); }
      catch (err) { fail(err); }
    },
  };
}
