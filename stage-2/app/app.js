"use strict";

const storageKey = "neuro-challenge.stage-2.journal";
const remindersKey = "neuro-challenge.stage-2.reminders";
const el = (id) => document.getElementById(id);
const dateLabel = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
const timeLabel = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
let records = [];
let storageReadable = true;
let period = "day";
let pendingRemoval;
let editingFeed;
let audioContext;
let lastContentPage = "home";
let activeReminder;
let reminders = { mode: "auto", delivery: "silent", times: [], history: [] };

try {
  records = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!Array.isArray(records)) throw new Error("Invalid journal");
} catch {
  records = [];
  storageReadable = false;
  el("notice").textContent = "Не удалось открыть журнал на этом устройстве.";
}

try {
  const saved = JSON.parse(localStorage.getItem(remindersKey));
  if (saved && Array.isArray(saved.times) && Array.isArray(saved.history)) reminders = saved;
} catch {
  el("notice").textContent = "Не удалось открыть настройки напоминаний.";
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
  if (name !== "notifications") lastContentPage = name;
  for (const link of document.querySelectorAll("[data-page]")) {
    const active = link.dataset.page === name;
    el(link.dataset.page).hidden = !active;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
    if (link.dataset.page === "notifications") link.setAttribute("aria-expanded", String(active));
  }
  if (name === "summary") renderSummary();
}

function openFeed(record) {
  editingFeed = record?.id;
  showPage("home");
  el("amount").value = record?.amount ?? "";
  clearAmountError();
  el("feed-form").hidden = false;
  el("amount").focus();
}

function closeFeed() {
  editingFeed = undefined;
  el("feed-form").reset();
  clearAmountError();
  el("feed-form").hidden = true;
  el("add-feed").focus();
}

function clearAmountError() {
  el("amount").removeAttribute("aria-invalid");
  el("amount-error").hidden = true;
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
    const actions = document.createElement("span");
    actions.className = "row-actions";
    if (record.type === "feed") {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "✎";
      edit.setAttribute("aria-label", "Изменить объём кормления");
      edit.addEventListener("click", () => openFeed(record));
      actions.append(edit);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "🗑";
    remove.setAttribute("aria-label", record.type === "feed" ? "Удалить кормление" : "Удалить отметку о подгузнике");
    remove.addEventListener("click", () => {
      pendingRemoval = record.id;
      el("remove-dialog").showModal();
    });
    actions.append(remove);
    row.append(actions);
    const list = record.type === "feed" ? feedList : diaperList;
    list.append(row);
  }
  el("feed-empty").hidden = feedList.childElementCount > 0;
  el("diaper-empty").hidden = diaperList.childElementCount > 0;
}

function summarize(from, until) {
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
  return { days, milk, diapers };
}

function renderTotals(container, { milk, diapers }) {
  container.replaceChildren();
  for (const label of [`Смесь: ${milk} мл`, `Подгузники: ${diapers} шт.`]) {
    const item = document.createElement("span");
    item.textContent = label;
    container.append(item);
  }
}

function renderToday() {
  const today = dayStart(new Date());
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  el("today-date").textContent = dateLabel.format(today);
  renderTotals(el("today-totals"), summarize(today, tomorrow));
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
  const summary = summarize(from, until);
  el("summary-empty").hidden = summary.days.size > 0;
  el("totals").hidden = summary.days.size === 0;
  renderTotals(el("totals"), summary);
  const daily = el("daily");
  daily.replaceChildren();
  if (period === "day") return;
  for (const [day, total] of [...summary.days].sort(([a], [b]) => b - a)) {
    const row = document.createElement("li");
    row.textContent = `${dateLabel.format(day)} · ${total.milk} мл · ${total.diapers} шт.`;
    daily.append(row);
  }
}

function saveReminders(next) {
  try {
    localStorage.setItem(remindersKey, JSON.stringify(next));
  } catch {
    el("notice").textContent = "Не удалось сохранить настройки напоминаний.";
    return false;
  }
  reminders = next;
  renderReminderSettings();
  return true;
}

function renderReminderSettings() {
  el("schedule-mode").value = reminders.mode;
  el("delivery-mode").value = reminders.delivery;
  el("preview-sound").hidden = reminders.delivery !== "sound";
  el("manual-times").hidden = reminders.mode !== "manual";
  el("time-list").replaceChildren();
  for (const time of reminders.times) {
    const row = document.createElement("li");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Удалить";
    remove.setAttribute("aria-label", `Удалить напоминание на ${time}`);
    remove.addEventListener("click", () => {
      saveReminders({ ...reminders, times: reminders.times.filter((value) => value !== time) });
      renderReminder();
    });
    row.append(time, remove);
    el("time-list").append(row);
  }
  el("history-empty").hidden = reminders.history.length > 0;
  el("reminder-history").replaceChildren();
  for (const time of reminders.history) {
    const row = document.createElement("li");
    row.textContent = `${dateLabel.format(time)}, ${timeLabel.format(time)} · Записать кормление`;
    el("reminder-history").append(row);
  }
}

async function enableSound() {
  try {
    audioContext ??= new AudioContext();
    await audioContext.resume();
  } catch {
    el("notice").textContent = "Браузер не разрешил звук. Подсказки остаются на странице.";
  }
}

function playReminderSound() {
  if (audioContext?.state !== "running") return;
  const tone = audioContext.createOscillator();
  const volume = audioContext.createGain();
  const start = audioContext.currentTime;
  tone.frequency.value = 660;
  volume.gain.setValueAtTime(0.12, start);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
  tone.connect(volume).connect(audioContext.destination);
  tone.start(start);
  tone.stop(start + 0.25);
}

function renderReminder() {
  activeReminder = undefined;
  if (reminders.mode === "off") {
    el("reminder").hidden = true;
    return;
  }
  const now = new Date();
  const today = dayStart(now);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const feedings = records.filter((record) => record.type === "feed");
  const automatic = feedings
    .filter(({ time }) => time >= +yesterday && time < +today)
    .map(({ time }) => {
      const source = new Date(time);
      const slot = new Date(today);
      return slot.setHours(source.getHours(), source.getMinutes());
    });
  const manual = reminders.times.map((time) => {
    const [hour, minute] = time.split(":").map(Number);
    return new Date(today).setHours(hour, minute);
  });
  const times = [...new Set(reminders.mode === "manual" ? manual : automatic)].sort((a, b) => a - b);
  const due = times.filter((time) => time <= +now);
  const latest = due.at(-1);
  const previous = due.at(-2) ?? (+today - 1);
  const show = latest !== undefined && !reminders.dismissed?.includes(latest) && !feedings.some(
    ({ time }) => time > previous && time <= +now
  );
  el("reminder").hidden = !show;
  if (show) activeReminder = latest;
  if (show && !reminders.history.includes(latest)) {
    saveReminders({ ...reminders, history: [latest, ...reminders.history].slice(0, 50) });
    if (reminders.delivery === "sound") playReminderSound();
  }
}

function refresh() {
  renderJournal();
  renderToday();
  renderSummary();
  renderReminder();
}

for (const button of document.querySelectorAll("[data-page]")) {
  button.addEventListener("click", () => {
    const target = button.dataset.page;
    if (target === "notifications" && !el("notifications").hidden) {
      showPage(lastContentPage);
      return;
    }
    showPage(target);
    if (target === "notifications" && reminders.delivery === "sound") enableSound();
  });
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

el("add-feed").addEventListener("click", () => openFeed());
el("reminder-feed").addEventListener("click", () => openFeed());
el("dismiss-reminder").addEventListener("click", () => {
  if (activeReminder === undefined) return;
  const next = { ...reminders, dismissed: [activeReminder, ...(reminders.dismissed ?? [])].slice(0, 50) };
  if (!saveReminders(next)) reminders = next;
  renderReminder();
  document.querySelector('[data-page="notifications"]').focus();
});
el("cancel-feed").addEventListener("click", closeFeed);
el("add-diaper").addEventListener("click", () => addRecord("diaper", 1));
el("amount").addEventListener("input", clearAmountError);
el("feed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (el("feed-form").hidden) return;
  const input = el("amount");
  const value = input.value.trim();
  const amount = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(amount) || amount <= 0) {
    input.setAttribute("aria-invalid", "true");
    el("amount-error").hidden = false;
    input.focus();
    return;
  }
  const saved = editingFeed === undefined
    ? addRecord("feed", amount)
    : saveRecords(records.map((record) => record.id === editingFeed ? { ...record, amount } : record), "Объём кормления обновлён");
  if (saved) closeFeed();
});
el("cancel-remove").addEventListener("click", () => el("remove-dialog").close());
el("confirm-remove").addEventListener("click", () => {
  saveRecords(records.filter(({ id }) => id !== pendingRemoval), "Запись удалена");
  el("remove-dialog").close();
});

el("schedule-mode").addEventListener("change", (event) => {
  saveReminders({ ...reminders, mode: event.target.value });
  renderReminder();
});
el("delivery-mode").addEventListener("change", (event) => {
  if (saveReminders({ ...reminders, delivery: event.target.value }) && reminders.delivery === "sound") enableSound();
});
el("preview-sound").addEventListener("click", async () => {
  await enableSound();
  playReminderSound();
});
el("reminder-settings").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = el("reminder-time");
  if (!input.value || reminders.mode !== "manual") return;
  const times = [...new Set([...reminders.times, input.value])].sort();
  if (saveReminders({ ...reminders, times })) input.value = "";
  renderReminder();
});

renderReminderSettings();
refresh();
window.addEventListener("focus", refresh);
window.setInterval(() => {
  renderToday();
  renderReminder();
}, 15000);
