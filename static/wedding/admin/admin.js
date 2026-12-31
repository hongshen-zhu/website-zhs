(() => {
  const el = id => document.getElementById(id);
  const labels = {party: "婚前派对", ceremony: "结婚仪式", lunch: "简单午宴"};
  let authorization = "";
  let page = 1;
  let inFlight;
  let selected;
  const dialog = el("delete-dialog");
  const submitted = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Hong_Kong", dateStyle: "short", timeStyle: "medium", hour12: false,
  });

  function text(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function logout() {
    inFlight?.abort();
    closeDialog();
    authorization = "";
    el("dashboard").hidden = true;
    el("login").hidden = false;
    el("login").reset();
    el("event").value = "";
    el("rows").replaceChildren();
    el("status").textContent = "";
    page = 1;
  }

  function closeDialog() {
    selected = null;
    dialog.close();
    el("delete-details").replaceChildren();
    el("cancel-delete").disabled = el("confirm-delete").disabled = false;
    el("confirm-delete").textContent = "确认删除";
  }

  function askDelete(row, activities, time) {
    selected = row;
    el("delete-details").replaceChildren(
      text("h3", row.name),
      text("p", activities),
      text("p", "同行宾客：" + (row.plus_one ? row.guest_name : "无")),
      text("p", "出发地：" + (row.origin || "未填写")),
      text("p", "提交时间：" + time + "（香港时间）", "submitted"),
    );
    dialog.showModal();
  }

  function loginAgain() {
    logout();
    el("status").textContent = "账号或密码不正确，请重新登录。";
    el("admin-password").focus();
  }

  async function deleteSelected() {
    if (!selected || el("confirm-delete").disabled) return;
    const {request_id, created_at} = selected;
    const controller = new AbortController();
    inFlight = controller;
    el("cancel-delete").disabled = el("confirm-delete").disabled = true;
    el("confirm-delete").textContent = "正在删除…";
    const timer = setTimeout(() => controller.abort(), 20000);
    let notice;
    try {
      const res = await fetch("/wedding/api/admin/responses", {
        method: "DELETE", headers: {Authorization: authorization, "Content-Type": "application/json"},
        body: JSON.stringify({request_id, created_at}), credentials: "omit", signal: controller.signal,
      });
      if (controller.signal.aborted) throw new Error();
      if (res.status === 401) return loginAgain();
      if (res.status === 409) {
        notice = "这份回执已有变化，未删除。请重新核对。";
      } else {
        if (!res.ok) throw new Error();
        const result = await res.json();
        if (!result.ok) throw new Error();
        notice = result.deleted ? "回执已删除。" : "这份回执已被删除。";
      }
    } catch {
      notice = "无法确认删除结果，请核对最新名单。";
    } finally {
      clearTimeout(timer);
    }
    if (inFlight !== controller || !authorization) return;
    closeDialog();
    load(notice);
  }

  function render(data) {
    el("responses").textContent = `已收到 ${data.summary.responses} 份回执，其中 ${data.summary.absent} 份未能出席。`;
    for (const id of Object.keys(labels)) el(id).textContent = data.summary[id];
    el("rows").replaceChildren();
    for (const row of data.rows) {
      const item = document.createElement("article");
      const activities = Object.keys(labels).filter(id => row[id] === 1).map(id => labels[id]).join(" · ") || "未能出席";
      const time = submitted.format(new Date(row.created_at));
      const guest = document.createElement("div");
      guest.append(text("h3", row.name), text("time", time, "submitted"));
      item.append(guest, text("p", activities, "admin-events"));
      const fields = document.createElement("dl");
      for (const [label,value] of [["同行宾客",row.plus_one ? row.guest_name : "无"],["出发地",row.origin || "未填写"]]) {
        const field = document.createElement("div");
        field.append(text("dt", label), text("dd", value));
        fields.append(field);
      }
      const remove = text("button", "删除回执", "delete-row");
      remove.type = "button";
      remove.setAttribute("aria-label", "删除回执，" + row.name + "，" + time);
      remove.setAttribute("aria-haspopup", "dialog");
      remove.addEventListener("click", () => askDelete(row, activities, time));
      item.append(fields, remove);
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

  async function load(notice = "") {
    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    el("rows").inert = true;
    el("status").textContent = notice + "正在读取回执…";
    const params = new URLSearchParams({event: el("event").value, page: String(page)});
    try {
      const res = await fetch("/wedding/api/admin/responses?" + params, {
        headers: {Authorization:authorization}, cache:"no-store", credentials:"omit", signal:controller.signal,
      });
      if (controller.signal.aborted) return;
      if (res.status === 401) return loginAgain();
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
      if (page > lastPage) {
        page = lastPage;
        return load(notice);
      }
      render(data);
      el("rows").inert = false;
      el("status").textContent = notice;
    } catch {
      if (!controller.signal.aborted) el("status").textContent = notice + "名单未更新，请稍后刷新。";
    }
  }

  el("login").addEventListener("submit", event => {
    event.preventDefault();
    const value = el("admin-user").value + ":" + el("admin-password").value;
    authorization = "Basic " + btoa(String.fromCharCode(...new TextEncoder().encode(value)));
    load();
  });
  el("logout").addEventListener("click", logout);
  el("refresh").addEventListener("click", () => load());
  el("cancel-delete").addEventListener("click", closeDialog);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    if (!el("cancel-delete").disabled) closeDialog();
  });
  el("confirm-delete").addEventListener("click", deleteSelected);
  el("event").addEventListener("change", () => { page = 1; load(); });
  el("previous").addEventListener("click", () => { page--; load(); });
  el("next").addEventListener("click", () => { page++; load(); });
  // Prevent a cached history entry from redisplaying a signed-in guest list.
  window.addEventListener("pagehide", logout);
})();
