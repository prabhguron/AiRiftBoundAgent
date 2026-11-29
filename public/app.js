import { createCityPicker } from "./city-picker.js";
const form = document.querySelector("#search");
const status = document.querySelector("#status");
const cards = document.querySelector("#cards");
const find = document.querySelector("#find");
const calendarStatus = document.querySelector("#calendar-status");
const calendarConnect = document.querySelector("#calendar-connect");
const calendarDisconnect = document.querySelector("#calendar-disconnect");
const cityPicker = createCityPicker(document.querySelector("#city"), document.querySelector("#city-options"), document.querySelector("#city-status"));

const forYou = location.pathname === "/for-you";
const preferenceInput = form.elements.preferences;
if (forYou) {
  document.title = "Events you might like";
  document.querySelector("h1").textContent = document.title;
  document.querySelector("main > p").textContent =
    "Set your preferences, then rate events to fine-tune your matches.";
  preferenceInput.placeholder = "For example: free events and weekend afternoons";
  preferenceInput.value = localStorage.getItem("riftbound-preferences") ?? "";
  preferenceInput.required = false;
  preferenceInput.closest("label").hidden = true;
  document.body.classList.add("for-you");
  find.textContent = "Show my recommendations";
}

const feedbackKey = "riftbound-event-history";
const historyByEvent = new Map(JSON.parse(localStorage.getItem(feedbackKey) ?? "[]"));
const historyList = document.createElement("div");
let eventHistory = null;
const dimensions = [
  ["distance", "Distance", 5, 100, 25, " mi"],
  ["price", "Price", 0, 100, 15, "$"],
  ["prizing", "Prizing", 0, 100, 50, "%"],
  ["people", "People", 0, 64, 16, " players"],
];
const sliderValues = {
  ...Object.fromEntries(dimensions.map(([key, , , , value]) => [key, value])),
  ...JSON.parse(localStorage.getItem("riftbound-sliders") ?? "{}"),
};
const sliders = new Map();
const resultsById = new Map();

function eventValues(card) {
  const match = String(card.distance ?? "").match(/([\d.]+)\s*(mi|km)/i);
  return {
    distance: match ? Number(match[1]) * (match[2].toLowerCase() === "km" ? 0.621371 : 1) : null,
    price: card.price,
    prizing: card.rewards ? 100 : card.detailsStatus === "loaded" ? 0 : null,
    people: card.players,
  };
}

function saveSliders() {
  localStorage.setItem("riftbound-sliders", JSON.stringify(sliderValues));
}

function learnFromRating(card, change) {
  if (!change) return;
  const values = eventValues(card);
  for (const [key, , min, max] of dimensions) {
    if (values[key] == null) continue;
    const current = sliderValues[key];
    const target = current + (values[key] - current) * change * 0.18;
    sliderValues[key] = Math.round(Math.min(max, Math.max(min, target)));
  }
  saveSliders();
}

function updateSliders() {
  for (const [key, , , , , unit] of dimensions) {
    const { input, output } = sliders.get(key);
    input.value = sliderValues[key];
    output.value = unit === "$" ? "$" + input.value : input.value + unit;
  }
}

function orderCards() {
  const score = card => {
    const event = eventValues(card);
    return (event.distance == null ? 0.3 : Math.max(0, event.distance - sliderValues.distance) / 30) +
      (event.price == null ? 0.3 : Math.max(0, event.price - sliderValues.price) / 20) +
      (event.people == null ? 0.3 : Math.abs(event.people - sliderValues.people) / 32) +
      (event.prizing === 100 ? 0 : sliderValues.prizing / (event.prizing === null ? 200 : 100));
  };
  const ranked = [...resultsById.values()].map(entry => ({ ...entry, score: score(entry.card) }));
  ranked.sort((a, b) => a.score - b.score);
  let visibleCount = 0;
  for (const { card, element } of ranked) {
    element.hidden = Boolean(historyByEvent.get(card.id)?.attended);
    if (!element.hidden) visibleCount++;
    cards.append(element);
  }
  if (ranked.length) {
    status.textContent = visibleCount ? `${visibleCount} matches` : "You attended all of these matches.";
  }
}

if (forYou) {
  const panel = document.createElement("fieldset");
  panel.className = "preferences-panel";
  const legend = document.createElement("legend");
  legend.textContent = "Your preferences";
  const grid = document.createElement("div");
  grid.className = "preferences-grid";
  panel.append(legend, grid);
  for (const [key, title, min, max] of dimensions) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    const output = document.createElement("output");
    label.textContent = title;
    input.type = "range";
    input.min = min;
    input.max = max;
    input.addEventListener("input", () => {
      sliderValues[key] = Number(input.value);
      saveSliders();
      updateSliders();
      orderCards();
    });
    label.append(output, input);
    grid.append(label);
    sliders.set(key, { input, output });
  }
  find.before(panel);
  updateSliders();
}

if (forYou) {
  eventHistory = document.createElement("details");
  const heading = document.createElement("summary");
  heading.textContent = "My event history";
  eventHistory.append(heading, historyList);
  cards.after(eventHistory);
  eventHistory.addEventListener("toggle", () => { if (eventHistory.open) showHistory(); });
}

function remember(card, changes = {}) {
  const previous = historyByEvent.get(card.id);
  historyByEvent.set(card.id, { card, attended: false, rating: 0, ...previous, ...changes });
  localStorage.setItem(feedbackKey, JSON.stringify([...historyByEvent]));
  learnFromRating(card, (changes.rating ?? previous?.rating ?? 0) - (previous?.rating ?? 0));
  if (forYou) {
    updateSliders();
    orderCards();
    if (eventHistory?.open) showHistory();
  }
}

function showHistory() {
  historyList.replaceChildren();
  if (!historyByEvent.size) {
    historyList.textContent = "Save or rate an event to see it here.";
    return;
  }
  for (const { card } of [...historyByEvent.values()].reverse()) {
    const row = document.createElement("article");
    const title = document.createElement("strong");
    title.textContent = card.title;
    row.append(title, feedbackControls(card, true));
    historyList.append(row);
  }
}

function feedbackControls(card, inHistory = false) {
  const controls = document.createElement("div");
  controls.className = "event-feedback";
  const label = document.createElement("label");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = historyByEvent.get(card.id)?.attended ?? false;
  checkbox.addEventListener("change", () => remember(card, { attended: checkbox.checked }));
  label.append(checkbox, " I attended");
  controls.append(label);

  const buttons = [];
  for (const [rating, name] of [[1, "👍 Like"], [-1, "👎 Dislike"]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.setAttribute("aria-pressed", String(historyByEvent.get(card.id)?.rating === rating));
    buttons.push([button, rating]);
    button.addEventListener("click", () => {
      const next = historyByEvent.get(card.id)?.rating === rating ? 0 : rating;
      remember(card, { rating: next });
      for (const [control, value] of buttons) {
        control.setAttribute("aria-pressed", String(value === next));
      }
    });
    controls.append(button);
  }

  if (!inHistory) {
    const save = document.createElement("button");
    save.type = "button";
    const update = () => {
      save.disabled = historyByEvent.has(card.id);
      save.textContent = save.disabled ? "Saved to history" : "Save to history";
    };
    save.addEventListener("click", () => { remember(card); update(); });
    update();
    controls.append(save);
  }
  return controls;
}

// Send JSON to the backend and show useful errors.
async function post(path, data) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}

// Render scraped details as text so event content cannot inject HTML.
function showCard(card, requestId) {
  const article = document.createElement("article");
  if (forYou) resultsById.set(card.id, { card, element: article });
  const text = (tag, value) => { const el = document.createElement(tag); el.textContent = value; article.append(el); };
  text("h2", card.title);
  text("p", [card.date, card.type].filter(Boolean).join(" · "));
  const venue = [card.store, card.location, card.distance].filter(Boolean).join(" · ");
  if (venue) text("p", venue);
  text("p", (card.price === null ? "Price unknown" : "$" + card.price.toFixed(2)) +
    (card.capacity === null ? "" : " · Players: " + (card.players ?? "?") + "/" + card.capacity));
  if (card.reason) text("p", card.reason);
  if (card.calendarStatus === "free") text("p", "Fits your calendar.");
  else if (card.calendarStatus === "unknown") text("p", "Couldn't check this one against your calendar.");
  text("p", card.rewards ? "Published rewards: " + card.rewards :
    card.detailsStatus === "loaded" ? "Rewards not specified in the event description." : "Reward details could not be loaded.");
  if (card.description) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Event description";
    const description = document.createElement("p");
    description.className = "event-description";
    description.textContent = card.description;
    details.append(summary, description);
    article.append(details);
  }
  const link = document.createElement("a");
  link.href = card.url; link.textContent = "View event"; link.target = "_blank"; link.rel = "noopener noreferrer"; article.append(link);
  const register = document.createElement("button");
  register.type = "button";
  register.textContent = "Open registration";
  register.addEventListener("click", async () => {
    register.disabled = true;
    try {
      const result = await post("/api/riftbound/open", { requestId, eventId: card.id });
      status.textContent = result.message;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      register.disabled = false;
    }
  });
  article.append(register, feedbackControls(card));

  if (card.price !== null && /\b1v1\b/i.test(card.type)) {
    const book = document.createElement("button");
    book.type = "button";
    book.textContent = "Approve";
    book.addEventListener("click", async () => {
      book.disabled = true;
      status.textContent = "Booking on Riftbound…";
      try {
        const result = await post("/api/riftbound/book", {
          requestId, eventId: card.id, confirmed: true,
        });
        book.textContent = "Registered on Riftbound";
        remember(card);
        status.textContent = result.message;
      } catch (error) {
        status.textContent = `${error.message} Check the listing before retrying.`;
        book.disabled = false;
      }
    });
    article.append(book);
  }

  if (card.calendarStatus == null) {
    cards.append(article);
    return;
  }

  const approve = document.createElement("button");
  approve.type = "button"; approve.textContent = "Add to Google Calendar";
  approve.addEventListener("click", async () => {
    approve.disabled = true;
    try {
      const result = await post("/api/approvals", { requestId, eventId: card.id });
      approve.textContent = "Added to Google Calendar"; status.textContent = result.message;
    } catch (error) { status.textContent = error.message; approve.disabled = false; }
  });
  article.append(approve); cards.append(article);
}

// Enter searches; Shift+Enter keeps a new line in the preferences box.
form.querySelector('[name="preferences"]').addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!find.disabled) form.requestSubmit(find);
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (find.disabled || !cityPicker.requireSelection()) return;
  find.disabled = true; cards.replaceChildren(); status.textContent = "Finding matching events…";
  const values = new FormData(form);
  const city = cityPicker.getSelected();
  resultsById.clear();
  try {
    const result = await post("/api/recommendations", {
      forYou, preferences: forYou ? "Nearby events" : values.get("preferences"), location: city.label,
      latitude: city.latitude, longitude: city.longitude, timeZone: city.timeZone,
    });
    status.textContent = result.message;
    result.cards.forEach(card => showCard(card, result.requestId));
    if (forYou) orderCards();
  } catch (error) { status.textContent = error.message; }
  finally { find.disabled = false; }
});

// Show whether Google Calendar is connected, and explain the result after returning from Google.
const calendarMessages = {
  connected: "Google Calendar connected.",
  denied: "Google Calendar access was not granted.",
  "missing-scope": "Both calendar permissions are needed. Try connecting again and leave both boxes ticked.",
  failed: "Couldn't connect Google Calendar. Please try again.",
};
async function refreshCalendar(note = "") {
  try {
    const response = await fetch("/api/calendar");
    const result = await response.json();
    calendarConnect.hidden = !result.configured || result.connected;
    calendarDisconnect.hidden = !result.connected;
    calendarStatus.textContent = note || (!result.configured
      ? "Google Calendar isn't set up on this server."
      : result.connected
        ? "Google Calendar connected. Events that clash with it are skipped, and approved events are added to it."
        : "Connect Google Calendar to skip events that clash with your plans.");
  } catch { calendarStatus.textContent = "Couldn't load the Google Calendar status."; }
}
calendarDisconnect.addEventListener("click", async () => {
  calendarDisconnect.disabled = true;
  try { await post("/api/calendar/disconnect", {}); await refreshCalendar("Google Calendar disconnected."); }
  catch (error) { calendarStatus.textContent = error.message; }
  finally { calendarDisconnect.disabled = false; }
});
const returned = new URLSearchParams(location.search).get("calendar");
if (returned) history.replaceState(null, "", location.pathname);
refreshCalendar(calendarMessages[returned] ?? "");