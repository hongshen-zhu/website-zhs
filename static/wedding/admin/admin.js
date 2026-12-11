(() => {
  const el = id => document.getElementById(id);
  const labels = {party: "婚前派对", ceremony: "结婚仪式", lunch: "简单午宴"};
  let authorization = "";
  let page = 1;
  let inFlight;

  function text(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function logout() {
    inFlight?.abort();
    authorization = "";
    el("dashboard").hidden = true;
    el("login").hidden = false;
    el("login").reset();
    el("event").value = "";
    el("rows").replaceChildren();
    el("status").textContent = "";
    page = 1;
  }

  function render(data) {
    el("responses").textContent = `已收到 ${data.summary.responses} 份回执，其中 ${data.summary.absent} 份未能出席。`;
    for (const id of Object.keys(labels)) el(id).textContent = data.summary[id];
    el("rows").replaceChildren();
    for (const row of data.rows) {
      const item = document.createElement("article");
      const events = Object.keys(labels).filter(id => row[id] === 1).map(id => labels[id]);
      item.append(text("h3", row.name), text("p", events.join(" · ") || "未能出席", "admin-events"));
      const fields = document.createElement("dl");
      for (const [label,value] of [["同行宾客",row.plus_one ? row.guest_name : "无"],["出发地",row.origin || "未填写"]]) {
        const field = document.createElement("div");
        field.append(text("dt", label), text("dd", value));
        fields.append(field);
      }
      item.append(fields);
      el("rows").append(item);
    }
    if (!data.rows.length) el("rows").append(text("p", el("event").value ? "这个场次暂时还没有回执。" : "还没有收到回执。亲友提交后，就会出现在这里。", "admin-empty"));
    const pages = Math.max(1,Math.ceil(data.total/data.pageSize));
    el("pages").hidden = pages <= 1;
    el("position").textContent = `第 ${page} / ${pages} 页`;
    el("previous").disabled = page <= 1;
    el("next").disabled = page >= pages;
    el("dashboard").hidden = false;
    el("login").hidden = true;
    el("admin-password").value = "";
  }

  async function load() {
    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    el("status").textContent = "正在读取回执…";
    const params = new URLSearchParams({event: el("event").value, page: String(page)});
    try {
      const res = await fetch("/wedding/api/admin/responses?" + params, {
        headers: {Authorization:authorization}, cache:"no-store", credentials:"omit", signal:controller.signal,
      });
      if (res.status === 401) {
        logout();
        el("status").textContent = "账号或密码不正确，请重新登录。";
        el("admin-password").focus();
        return;
      }
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      render(data);
      el("status").textContent = "";
    } catch {
      if (!controller.signal.aborted) el("status").textContent = "暂时无法读取回执，请稍后重试。";
    }
  }

  el("login").addEventListener("submit", event => {
    event.preventDefault();
    const value = el("admin-user").value + ":" + el("admin-password").value;
    authorization = "Basic " + btoa(String.fromCharCode(...new TextEncoder().encode(value)));
    load();
  });
  el("logout").addEventListener("click", logout);
  el("refresh").addEventListener("click", load);
  el("event").addEventListener("change", () => { page = 1; load(); });
  el("previous").addEventListener("click", () => { page--; load(); });
  el("next").addEventListener("click", () => { page++; load(); });
  // Prevent a cached history entry from redisplaying a signed-in guest list.
  window.addEventListener("pagehide", logout);
})();
