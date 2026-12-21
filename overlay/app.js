const runningList = document.getElementById("runningList");
const readyList = document.getElementById("readyList");
const runningCount = document.getElementById("runningCount");
const readyCount = document.getElementById("readyCount");
const noticeEl = document.getElementById("notice");

function pluginLabel(pluginId) {
  if (pluginId === "cursor") return "Cursor";
  if (pluginId === "antigravity") return "Antigravity";
  return pluginId;
}

function renderList(target, items, kind) {
  target.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "无";
    target.appendChild(empty);
    return;
  }
  for (const item of items.slice(0, 5)) {
    const li = document.createElement("li");
    li.className = kind;
    li.textContent = `${pluginLabel(item.pluginId)} · ${item.title}`;
    li.addEventListener("click", () => {
      void fetch("/v1/focus", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pluginId: item.pluginId, sessionId: item.sessionId }),
      });
    });
    target.appendChild(li);
  }
}

function render(snapshot) {
  runningCount.textContent = String(snapshot.running.length);
  readyCount.textContent = String(snapshot.ready.length);
  renderList(runningList, snapshot.running, "running");
  renderList(readyList, snapshot.ready, "ready");
}

const source = new EventSource("/v1/stream");
source.onmessage = (event) => {
  render(JSON.parse(event.data));
};
source.addEventListener("ready", (event) => {
  const notice = JSON.parse(event.data);
  noticeEl.textContent = notice.message;
  noticeEl.classList.remove("hidden");
});
