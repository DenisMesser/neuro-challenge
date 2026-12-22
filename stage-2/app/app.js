"use strict";

const storageKey = "neuro-challenge.stage-2.journal";
const el = (id) => document.getElementById(id);
const dateLabel = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
const timeLabel = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
let records = [];
let storageReadable = true;
let period = "day";
let pendingRemoval;

try {
  records = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!Array.isArray(records)) throw new Error("Invalid journal");
} catch {
  records = [];
  storageReadable = false;
  el("notice").textContent = "Не удалось открыть журнал на этом устройстве.";
}

function dayStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function saveRecords(next, message) {
  try {
    if (!storageReadable) throw new Error("Journal unavailable");
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    el("notice").textContent = "Не удалось сохранить запись. Проверьте доступ браузера к хранилищу.";
    return false;
  }
  records = next;
  el("notice").textContent = message;
  refresh();
  return true;
}

function addRecord(type, amount) {
  const id = records.reduce((max, record) => Math.max(max, record.id), 0) + 1;
  const next = [...records, { id, type, amount, time: Date.now() }];
  const saved = saveRecords(next, type === "feed" ? "Кормление записано" : "Подгузник добавлен");
  if (saved) showJournal(type);
  return saved;
}

function showPage(name) {
  for (const link of document.querySelectorAll("[data-page]")) {
    const active = link.dataset.page === name;
    el(link.dataset.page).hidden = !active;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (name === "summary") renderSummary();
}

function openFeed() {
  showPage("home");
  el("feed-form").hidden = false;
  el("amount").focus();
}

function closeFeed() {
  el("feed-form").reset();
  el("feed-form").hidden = true;
  el("add-feed").focus();
}

function showJournal(type) {
  for (const button of document.querySelectorAll("[data-journal]")) {
    const active = button.dataset.journal === type;
    button.setAttribute("aria-pressed", String(active));
    el(button.getAttribute("aria-controls")).hidden = !active;
  }
}

function renderJournal() {
  const feedList = el("feed-list");
  const diaperList = el("diaper-list");
  feedList.replaceChildren();
  diaperList.replaceChildren();
  for (const record of [...records].reverse()) {
    const row = document.createElement("li");
    const label = document.createElement("span");
    const date = new Date(record.time);
    const event = record.type === "feed" ? `Смесь · ${record.amount} мл` : "Подгузник · 1 шт.";
    label.textContent = `${event} · ${dateLabel.format(date)}, ${timeLabel.format(date)}`;
    row.append(label);
    if (record.type === "diaper") {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "🗑";
      remove.setAttribute("aria-label", "Удалить отметку о подгузнике");
      remove.addEventListener("click", () => {
        pendingRemoval = record.id;
        el("remove-dialog").showModal();
      });
      row.append(remove);
    }
    const list = record.type === "feed" ? feedList : diaperList;
    list.append(row);
  }
  el("feed-empty").hidden = feedList.childElementCount > 0;
  el("diaper-empty").hidden = diaperList.childElementCount > 0;
}

function renderSummary() {
  const from = dayStart(new Date());
  const until = new Date(from);
  if (period === "week") {
    from.setDate(from.getDate() - (from.getDay() + 6) % 7);
    until.setTime(from.getTime());
    until.setDate(until.getDate() + 7);
  } else if (period === "month") {
    from.setDate(1);
    until.setTime(from.getTime());
    until.setMonth(until.getMonth() + 1);
  } else {
    until.setDate(until.getDate() + 1);
  }
  const last = new Date(until.getTime() - 1);
  el("period-dates").textContent = period === "day"
    ? dateLabel.format(from)
    : `${dateLabel.format(from)} — ${dateLabel.format(last)}`;

  const days = new Map();
  let milk = 0;
  let diapers = 0;
  for (const entry of records) {
    if (entry.time < +from || entry.time >= +until) continue;
    const day = +dayStart(new Date(entry.time));
    const total = days.get(day) || { milk: 0, diapers: 0 };
    if (entry.type === "feed") {
      total.milk += entry.amount;
      milk += entry.amount;
    } else {
      total.diapers++;
      diapers++;
    }
    days.set(day, total);
  }
  el("summary-empty").hidden = days.size > 0;
  el("totals").hidden = days.size === 0;
  el("totals").replaceChildren();
  for (const label of [`Смесь: ${milk} мл`, `Подгузники: ${diapers} шт.`]) {
    const item = document.createElement("span");
    item.textContent = label;
    el("totals").append(item);
  }
  el("daily").replaceChildren();
  if (period === "day") return;
  for (const [day, total] of [...days].sort(([a], [b]) => b - a)) {
    const row = document.createElement("li");
    row.textContent = `${dateLabel.format(day)} · ${total.milk} мл · ${total.diapers} шт.`;
    el("daily").append(row);
  }
}

function renderReminder() {
  const now = new Date();
  const today = dayStart(now);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const feedings = records.filter((record) => record.type === "feed");
  const times = [...new Set(feedings
    .filter(({ time }) => time >= +yesterday && time < +today)
    .map(({ time }) => {
      const source = new Date(time);
      const slot = new Date(today);
      return slot.setHours(source.getHours(), source.getMinutes());
    }))].sort((a, b) => a - b);
  const due = times.filter((time) => time <= +now);
  const latest = due.at(-1);
  const previous = due.at(-2) ?? (+today - 1);
  el("reminder").hidden = latest === undefined || feedings.some(
    ({ time }) => time > previous && time <= +now
  );
}

function refresh() {
  renderJournal();
  renderSummary();
  renderReminder();
}

for (const button of document.querySelectorAll("[data-page]")) {
  button.addEventListener("click", () => showPage(button.dataset.page));
}
for (const button of document.querySelectorAll("[data-journal]")) {
  button.addEventListener("click", () => showJournal(button.dataset.journal));
}
for (const button of document.querySelectorAll("[data-period]")) {
  button.addEventListener("click", () => {
    period = button.dataset.period;
    for (const option of document.querySelectorAll("[data-period]")) {
      option.setAttribute("aria-pressed", String(option === button));
    }
    renderSummary();
  });
}

el("add-feed").addEventListener("click", openFeed);
el("reminder-feed").addEventListener("click", openFeed);
el("cancel-feed").addEventListener("click", closeFeed);
el("add-diaper").addEventListener("click", () => addRecord("diaper", 1));
el("feed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const amount = el("amount").valueAsNumber;
  if (Number.isSafeInteger(amount) && amount > 0 && addRecord("feed", amount)) closeFeed();
});
el("cancel-remove").addEventListener("click", () => el("remove-dialog").close());
el("confirm-remove").addEventListener("click", () => {
  saveRecords(records.filter(({ id }) => id !== pendingRemoval), "Отметка удалена");
  el("remove-dialog").close();
});

refresh();
window.addEventListener("focus", refresh);
window.setInterval(renderReminder, 15000);
