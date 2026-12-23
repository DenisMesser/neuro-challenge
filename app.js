"use strict";

const storageKey = "neuro-challenge.stage-2.journal";
const remindersKey = "neuro-challenge.stage-2.reminders";
const el = (id) => document.getElementById(id);
const dateLabel = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
const fullDateLabel = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", year: "numeric" });
const weekdayLabel = new Intl.DateTimeFormat("ru", { weekday: "short" });
const accessibleDateLabel = new Intl.DateTimeFormat("ru", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeLabel = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
let records = [];
let storageReadable = true;
let period = "day";
let selectedDay = dayStart(new Date());
let pendingRemoval;
let editingFeed;
let audioContext;
let lastContentPage = "home";
let activeReminder;
let noticeTimer;
let undoDiaper;
let reminders = { mode: "auto", delivery: "silent", times: [], history: [] };

try {
  records = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!Array.isArray(records)) throw new Error("Invalid journal");
} catch {
  records = [];
  storageReadable = false;
  showNotice("Не удалось открыть журнал на этом устройстве.", "error");
}

try {
  const saved = JSON.parse(localStorage.getItem(remindersKey));
  if (saved && Array.isArray(saved.times) && Array.isArray(saved.history)) reminders = saved;
} catch {
  showNotice("Не удалось открыть настройки напоминаний.", "error");
}

function showNotice(message, kind = "success", diaperToUndo) {
  clearTimeout(noticeTimer);
  undoDiaper = diaperToUndo;
  el("undo-notice").hidden = !undoDiaper;
  const notice = el("notice");
  notice.dataset.kind = kind;
  el("notice-icon").setAttribute("href", kind === "success" ? "#icon-check" : "#icon-info");
  el("notice-text").textContent = message;
  notice.dataset.visible = "true";
  noticeTimer = window.setTimeout(() => {
    delete notice.dataset.visible;
    el("notice-text").textContent = "";
    el("undo-notice").hidden = true;
    undoDiaper = undefined;
  }, undoDiaper ? 6500 : kind === "success" ? 2800 : 6000);
}

function dayStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function saveRecords(next, message, diaperToUndo) {
  try {
    if (!storageReadable) throw new Error("Journal unavailable");
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    showNotice("Не удалось сохранить запись. Проверьте доступ браузера к хранилищу.", "error");
    return false;
  }
  records = next;
  showNotice(message, "success", diaperToUndo);
  refresh();
  return true;
}

function addRecord(type, amount) {
  const id = records.reduce((max, record) => Math.max(max, record.id), 0) + 1;
  const record = { id, type, amount, time: Date.now() };
  const saved = saveRecords(
    [...records, record],
    type === "feed" ? "Кормление записано" : "Подгузник добавлен",
    type === "diaper" ? record : undefined
  );
  if (saved) {
    selectedDay = dayStart(new Date());
    renderHomeDay();
    showJournal(type);
  }
  return saved;
}

function showPage(name) {
  if (name !== "notifications") lastContentPage = name;
  el("page-title").textContent = el(name).dataset.title;
  for (const link of document.querySelectorAll("[data-page]")) {
    const active = link.dataset.page === name;
    el(link.dataset.page).hidden = !active;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
    if (link.dataset.page === "notifications") link.setAttribute("aria-expanded", String(active));
  }
  if (name === "summary") renderSummary();
}

function positionFeedSheet() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  el("feed-sheet").style.setProperty("--keyboard-inset", `${bottom}px`);
  el("feed-sheet").style.setProperty("--visible-height", `${viewport.height}px`);
}

function openFeed(record) {
  editingFeed = record?.id;
  showPage("home");
  el("feed-title").textContent = record ? "Изменить кормление" : "Записать кормление";
  el("amount").value = record?.amount ?? "";
  clearAmountError();
  positionFeedSheet();
  el("feed-sheet").showModal();
}

function resetFeed() {
  if (el("feed-sheet").open) return;
  editingFeed = undefined;
  el("feed-form").reset();
  clearAmountError();
  if (document.activeElement === document.body) el("add-feed").focus({ preventScroll: true });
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
  const today = +selectedDay === +dayStart(new Date());
  el("journal-title").textContent = type === "feed"
    ? (today ? "Сегодняшнее кормление" : "Кормления за день")
    : (today ? "Сегодняшние подгузники" : "Подгузники за день");
}

function journalAction(icon, label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-button";
  button.setAttribute("aria-label", label);
  const symbol = el("action-icon").content.cloneNode(true);
  symbol.querySelector("use").setAttribute("href", `#icon-${icon}`);
  button.append(symbol);
  button.addEventListener("click", onClick);
  return button;
}

function renderJournal() {
  const feedList = el("feed-list");
  const diaperList = el("diaper-list");
  feedList.replaceChildren();
  diaperList.replaceChildren();
  for (const record of [...records].sort((a, b) => b.time - a.time || b.id - a.id)) {
    if (+dayStart(new Date(record.time)) !== +selectedDay) continue;
    const row = document.createElement("li");
    row.className = "journal-row";
    const date = new Date(record.time);
    const title = document.createElement("strong");
    title.textContent = record.type === "feed" ? `${record.amount} мл` : "1 подгузник";
    const timestamp = document.createElement("time");
    timestamp.dateTime = date.toISOString();
    timestamp.textContent = `${fullDateLabel.format(date)}, ${timeLabel.format(date)}`;
    const actions = document.createElement("span");
    actions.className = "row-actions";
    if (record.type === "feed") {
      actions.append(journalAction("edit", "Изменить объём кормления", () => openFeed(record)));
    }
    const deleteLabel = record.type === "feed" ? "Удалить кормление" : "Удалить отметку о подгузнике";
    actions.append(journalAction("trash", deleteLabel, () => {
      pendingRemoval = record.id;
      el("remove-dialog").showModal();
    }));
    row.append(title, actions, timestamp);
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
  for (const [label, value] of [["Смесь", `${milk} мл`], ["Подгузники", `${diapers} шт.`]]) {
    const item = document.createElement("span");
    const caption = document.createElement("span");
    caption.textContent = label;
    const amount = document.createElement("strong");
    amount.textContent = value;
    item.append(caption, " ", amount);
    container.append(item);
  }
}

function renderToday() {
  const tomorrow = new Date(selectedDay);
  tomorrow.setDate(tomorrow.getDate() + 1);
  renderTotals(el("today-totals"), summarize(selectedDay, tomorrow));
}

function renderHomeDay() {
  renderDayPicker(dayStart(new Date()));
  renderJournal();
  renderToday();
  const today = +selectedDay === +dayStart(new Date());
  el("feed-empty").textContent = today ? "Запишите первое кормление, чтобы увидеть расход смеси." : "За этот день кормлений нет.";
  el("diaper-empty").textContent = today ? "Нажмите «+1 подгузник», чтобы начать считать расход." : "За этот день отметок о подгузниках нет.";
  showJournal(document.querySelector('[data-journal][aria-pressed="true"]').dataset.journal);
}

function mondayOf(date) {
  const monday = dayStart(date);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return monday;
}

function renderDayPicker(today) {
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  el("day-heading").textContent = +selectedDay === +today
    ? "Сегодня"
    : +selectedDay === +yesterday ? "Вчера" : dateLabel.format(selectedDay);
  el("day-caption").textContent = accessibleDateLabel.format(selectedDay);
  el("next-week").disabled = +mondayOf(selectedDay) >= +mondayOf(today);

  const weekDays = el("week-days");
  weekDays.replaceChildren();
  const monday = mondayOf(selectedDay);
  for (let index = 0; index < 7; index++) {
    const date = new Date(monday);
    date.setDate(date.getDate() + index);
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = +date > +today;
    button.setAttribute("aria-pressed", String(+date === +selectedDay));
    button.setAttribute("aria-label", accessibleDateLabel.format(date));
    const weekday = document.createElement("span");
    weekday.textContent = weekdayLabel.format(date);
    const day = document.createElement("span");
    day.textContent = String(date.getDate());
    button.append(day, weekday);
    button.addEventListener("click", () => {
      selectedDay = date;
      renderHomeDay();
      weekDays.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    });
    weekDays.append(button);
  }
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
  if (period !== "day") {
    for (const [day, total] of [...summary.days].sort(([a], [b]) => b - a)) {
      const row = document.createElement("li");
      row.textContent = `${dateLabel.format(day)} · ${total.milk} мл · ${total.diapers} шт.`;
      daily.append(row);
    }
  }
  const history = el("history-records");
  history.replaceChildren();
  for (const record of records.filter(({ time }) => time >= +from && time < +until)
    .sort((a, b) => b.time - a.time || b.id - a.id)) {
    const row = document.createElement("li");
    row.className = "journal-row history-row";
    const title = document.createElement("strong");
    title.textContent = record.type === "feed" ? `${record.amount} мл` : "1 подгузник";
    const label = document.createElement("span");
    label.className = "history-type";
    label.textContent = record.type === "feed" ? "Кормление" : "Подгузник";
    const date = new Date(record.time);
    const timestamp = document.createElement("time");
    timestamp.dateTime = date.toISOString();
    timestamp.textContent = `${fullDateLabel.format(date)}, ${timeLabel.format(date)}`;
    row.append(title, label, timestamp);
    history.append(row);
  }
  el("summary-empty").hidden = history.childElementCount > 0;
  el("daily").hidden = history.childElementCount === 0;
  el("history-records").hidden = history.childElementCount === 0;
  document.querySelector(".history-title").hidden = history.childElementCount === 0;
}

function saveReminders(next) {
  try {
    localStorage.setItem(remindersKey, JSON.stringify(next));
  } catch {
    showNotice("Не удалось сохранить настройки напоминаний.", "error");
    return false;
  }
  reminders = next;
  renderReminderSettings();
  return true;
}

function renderReminderSettings() {
  for (const input of el("schedule-mode").querySelectorAll('input[type="radio"]')) {
    input.checked = input.value === reminders.mode;
  }
  for (const input of el("delivery-mode").querySelectorAll('input[type="radio"]')) {
    input.checked = input.value === reminders.delivery;
  }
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
    showNotice("Браузер не разрешил звук. Подсказки остаются на странице.", "error");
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
    el("next-reminder").textContent = "Напоминания выключены.";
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
  const wantsPrompt = (slot, index) => {
    const previous = times[index - 1] ?? (+today - 1);
    return !reminders.dismissed?.includes(slot) && !feedings.some(
      ({ time }) => time > previous && time <= +now
    );
  };
  const show = latest !== undefined && wantsPrompt(latest, due.length - 1);
  const next = times.find((slot, index) => slot > +now && wantsPrompt(slot, index));
  let status;
  if (next !== undefined) status = `Следующее напоминание сегодня в ${timeLabel.format(next)}.`;
  else if (times.length) status = show ? "Сейчас есть напоминание о записи." : "На сегодня больше нет напоминаний.";
  else status = reminders.mode === "manual" ? "Добавьте время напоминания." : "Пока нет записей о вчерашних кормлениях.";
  el("next-reminder").textContent = status;
  el("reminder").hidden = !show;
  if (show) activeReminder = latest;
  if (show && !reminders.history.includes(latest)) {
    saveReminders({ ...reminders, history: [latest, ...reminders.history].slice(0, 50) });
    if (reminders.delivery === "sound") playReminderSound();
  }
}

function refresh() {
  renderHomeDay();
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

el("prev-week").addEventListener("click", () => {
  selectedDay.setDate(selectedDay.getDate() - 7);
  renderHomeDay();
});
el("next-week").addEventListener("click", () => {
  const today = dayStart(new Date());
  const next = new Date(selectedDay);
  next.setDate(next.getDate() + 7);
  selectedDay = +next > +today ? today : next;
  renderHomeDay();
});

el("add-feed").addEventListener("click", () => openFeed());
el("reminder-feed").addEventListener("click", () => openFeed());
el("dismiss-reminder").addEventListener("click", () => {
  if (activeReminder === undefined) return;
  const next = { ...reminders, dismissed: [activeReminder, ...(reminders.dismissed ?? [])].slice(0, 50) };
  if (!saveReminders(next)) reminders = next;
  renderReminder();
  document.querySelector('[data-page="notifications"]').focus();
});
el("cancel-feed").addEventListener("click", () => el("feed-sheet").close());
el("feed-sheet").addEventListener("close", resetFeed);
window.visualViewport?.addEventListener("resize", positionFeedSheet);
window.visualViewport?.addEventListener("scroll", positionFeedSheet);
el("add-diaper").addEventListener("click", () => addRecord("diaper", 1));
el("undo-notice").addEventListener("click", () => {
  if (!undoDiaper) return;
  if (records.includes(undoDiaper)) {
    saveRecords(records.filter((record) => record !== undoDiaper), "Отметка отменена");
  }
  if (!el("home").hidden) el("add-diaper").focus({ preventScroll: true });
});
el("amount").addEventListener("input", clearAmountError);
el("feed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!el("feed-sheet").open) return;
  const input = el("amount");
  const value = input.value.trim();
  const amount = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(amount) || amount <= 0) {
    input.setAttribute("aria-invalid", "true");
    el("amount-error").textContent = "Введите объём смеси целым числом больше нуля, в миллилитрах.";
    el("amount-error").hidden = false;
    input.focus();
    return;
  }
  const saved = editingFeed === undefined
    ? addRecord("feed", amount)
    : saveRecords(records.map((record) => record.id === editingFeed ? { ...record, amount } : record), "Объём кормления обновлён");
  if (saved) el("feed-sheet").close();
  else {
    el("amount-error").textContent = "Не удалось сохранить кормление. Проверьте доступ браузера к хранилищу.";
    el("amount-error").hidden = false;
  }
});
el("cancel-remove").addEventListener("click", () => el("remove-dialog").close());
el("confirm-remove").addEventListener("click", () => {
  saveRecords(records.filter(({ id }) => id !== pendingRemoval), "Запись удалена");
  el("remove-dialog").close();
});

el("schedule-mode").addEventListener("change", (event) => {
  if (saveReminders({ ...reminders, mode: event.target.value })) renderReminder();
  else renderReminderSettings();
});
el("delivery-mode").addEventListener("change", (event) => {
  if (!saveReminders({ ...reminders, delivery: event.target.value })) renderReminderSettings();
  else if (reminders.delivery === "sound") enableSound();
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
