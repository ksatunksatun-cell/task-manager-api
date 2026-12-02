const el = id => document.getElementById(id);
const form = el("task-form");
const auth = el("credentials");
const statuses = {pending: "К выполнению", in_progress: "В работе", completed: "Выполнено"};
const priorities = {low: "Низкий", medium: "Средний", high: "Высокий"};
let user, editing, timer, version = 0, offset = 0;
const limit = 20;
for (const [options, inputs] of [[statuses, [form.elements.status, el("status-filter")]], [priorities, [form.elements.priority, el("priority-filter")]]]) {
  for (const input of inputs) for (const [key, label] of Object.entries(options)) input.add(new Option(label, key));
}

function message(text = "", box = el("notice")) {
  box.textContent = text;
  box.hidden = !text;
}

async function api(path, method = "GET", data) {
  const options = {method};
  if (data !== undefined) {
    options.headers = {"Content-Type": "application/json"};
    options.body = JSON.stringify(data);
  }
  const res = await fetch("/api" + path, options);
  if (res.status === 204) return;
  const body = await res.json();
  if (!res.ok) {
    if (res.status === 401 && user) showAuth("/login");
    const error = new Error(typeof body.detail === "string" ? body.detail : "Проверьте значения полей.");
    error.status = res.status;
    throw error;
  }
  return body;
}

function showAuth(path) {
  user = null;
  version++;
  if (el("editor").open) el("editor").close();
  el("board").hidden = el("account").hidden = true;
  el("auth").hidden = false;
  el("rows").replaceChildren();
  auth.reset();
  const register = path === "/register";
  el("auth-title").textContent = register ? "Создать аккаунт" : "Вход в Taskbox";
  el("auth-intro").textContent = register ? "Имя: 3–32 символа (a–z, 0–9, _). Пароль: от 8 символов." : "Войдите, чтобы открыть свои задачи.";
  el("sign").textContent = register ? "Зарегистрироваться" : "Войти";
  auth.elements.password.autocomplete = register ? "new-password" : "current-password";
  el("switch").href = register ? "/login" : "/register";
  el("switch").textContent = register ? "Уже есть аккаунт? Войти" : "Создать аккаунт";
  history.replaceState(null, "", register ? "/register" : "/login");
}

async function showBoard(profile) {
  user = profile;
  history.replaceState(null, "", "/");
  el("auth").hidden = true;
  el("board").hidden = el("account").hidden = false;
  el("username").textContent = profile.username;
  el("avatar").textContent = profile.username[0].toUpperCase();
  el("today").textContent = new Date().toLocaleDateString("ru-RU", {weekday:"long", day:"numeric", month:"long"});
  offset = 0;
  for (const id of ["search","status-filter","priority-filter"]) el(id).value = "";
  await refresh();
}

auth.onsubmit = async event => {
  event.preventDefault();
  el("sign").disabled = true;
  message();
  const data = Object.fromEntries(new FormData(auth));
  try {
    if (location.pathname === "/register") await api("/users/register", "POST", data);
    await api("/auth/login", "POST", data);
    auth.reset();
    await showBoard(await api("/users/me"));
  } catch (e) { message(e.message); }
  finally { el("sign").disabled = false; }
};
el("logout").onclick = async () => {
  try { await api("/auth/logout", "POST"); message(); showAuth("/login"); }
  catch (e) { message(e.message); }
};

function node(tag, text, cls) {
  const n = document.createElement(tag);
  n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function row(task) {
  const item = node("article", "", "row");
  const info = node("div", "", "info");
  info.append(node("h2", task.title));
  if (task.description) info.append(node("p", task.description));
  const labels = [statuses[task.status], priorities[task.priority] + " приоритет"];
  if (task.due_date) labels.push("До " + task.due_date.split("-").reverse().join("."));
  info.append(node("div", labels.join(" · "), "meta"));
  const edit = node("button", "Изменить"), remove = node("button", "Удалить");
  edit.onclick = () => openEditor(task);
  remove.onclick = async () => {
    if (!confirm("Удалить задачу «" + task.title + "»?")) return;
    remove.disabled = true;
    try { await api("/tasks/" + task.id, "DELETE"); await refresh(); }
    catch (e) { message(e.message); remove.disabled = false; }
  };
  item.append(info, edit, remove);
  return item;
}

async function refresh(stats = true) {
  if (!user) return;
  const current = ++version;
  const query = new URLSearchParams({limit, offset});
  const search = el("search").value.trim();
  if (search) query.set("search", search);
  for (const name of ["status","priority"]) {
    const value = el(name + "-filter").value;
    if (value) query.set(name, value);
  }
  try {
    const counts = stats ? Promise.all(["","&status=in_progress","&status=completed"].map(q => api("/tasks?limit=1" + q))) : null;
    const [page, totals] = await Promise.all([api("/tasks?" + query), counts]);
    if (current !== version) return;
    if (totals) ["total","progress","done"].forEach((id, i) => el(id).textContent = totals[i].total);
    if (!page.items.length && offset > 0) {
      offset = Math.max(0, Math.floor((page.total - 1) / limit) * limit);
      return refresh(stats);
    }
    message();
    el("rows").replaceChildren(...page.items.map(row));
    el("empty").hidden = page.items.length > 0;
    const filtered = query.has("search") || query.has("status") || query.has("priority");
    el("empty-title").textContent = filtered ? "Задачи не найдены" : "Здесь пока пусто";
    el("empty-text").textContent = filtered ? "Попробуйте изменить поиск или фильтры." : "Создайте первую задачу кнопкой «Новая задача».";
    el("pages").hidden = page.total <= limit;
    el("page").textContent = (offset + 1) + "–" + Math.min(offset + limit, page.total) + " из " + page.total;
    el("prev").disabled = offset === 0;
    el("next").disabled = offset + limit >= page.total;
  } catch (e) { if (current === version) message(e.message); }
}

el("search").oninput = () => {
  clearTimeout(timer);
  timer = setTimeout(() => { offset = 0; refresh(false); }, 180);
};
for (const id of ["status-filter","priority-filter"]) el(id).onchange = () => { offset = 0; refresh(false); };
el("prev").onclick = () => { offset -= limit; refresh(false); };
el("next").onclick = () => { offset += limit; refresh(false); };

function openEditor(task = null) {
  editing = task;
  form.reset();
  for (const name of ["title","description","status","priority","due_date"]) {
    form.elements[name].value = task?.[name] ?? ({status:"pending", priority:"medium"}[name] || "");
  }
  el("dialog-title").textContent = task ? "Изменить задачу" : "Новая задача";
  message("", el("form-error"));
  el("editor").showModal();
  form.elements.title.focus();
}
el("create").onclick = () => openEditor();
el("cancel").onclick = () => el("editor").close();
form.onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  data.title = data.title.trim();
  if (!data.title) return message("Введите название задачи.", el("form-error"));
  data.description ||= null;
  data.due_date ||= null;
  el("save").disabled = true;
  try {
    await api(editing ? "/tasks/" + editing.id : "/tasks", editing ? "PATCH" : "POST", data);
    if (!editing) {
      offset = 0;
      for (const id of ["search","status-filter","priority-filter"]) el(id).value = "";
    }
    el("editor").close();
    await refresh();
  } catch (e) { message(e.message, el("editor").open ? el("form-error") : el("notice")); }
  finally { el("save").disabled = false; }
};

api("/users/me").then(showBoard).catch(e => {
  showAuth(location.pathname);
  if (e.status !== 401) message(e.message);
});
