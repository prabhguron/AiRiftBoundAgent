import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import { ServiceError } from "./events.js";

export const riftboundSessionPath = fileURLToPath(
  new URL("../playwright/.auth/user.json", import.meta.url),
);

let sharedBrowser: Browser | null = null;

async function getBrowser(): Promise<Browser> {
  if (sharedBrowser?.isConnected()) return sharedBrowser;
  sharedBrowser = await chromium.launch({ headless: false }).catch(() => {
    throw new ServiceError(503, "Couldn't open Chromium. Run npx playwright install chromium.");
  });
  sharedBrowser.once("disconnected", () => { sharedBrowser = null; });
  return sharedBrowser;
}

export async function openRiftboundEvent(
  eventUrl: string,
  book = false,
): Promise<void> {
  let storageState;
  try {
    storageState = JSON.parse(await readFile(riftboundSessionPath, "utf8"));
    if (!Array.isArray(storageState?.cookies) || !Array.isArray(storageState?.origins)) {
      throw new Error("Invalid storage state");
    }
  } catch {
    throw new ServiceError(409, "Put your saved Riftbound session in playwright/.auth/user.json.");
  }

  const browser = await getBrowser();
  const context = await browser.newContext({ storageState });
  let bookingPageOpened = false;

  try {
    const page = await context.newPage();
    const response = await page.goto(eventUrl, {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    });
    const current = new URL(page.url());
    const expected = new URL(eventUrl);

    if (
      !response?.ok() ||
      current.origin !== expected.origin ||
      current.pathname.replace(/\/$/, "") !== expected.pathname.replace(/\/$/, "")
    ) {
      throw new ServiceError(502, "Riftbound did not open the selected event.");
    }

    page.once("close", () => { void context.close().catch(() => {}); });

    if (book) {
      bookingPageOpened = true;
      await confirmRegistration(page);
      await context.close().catch(() => {});
    }
  } catch (error) {
    if (!bookingPageOpened) await context.close().catch(() => {});
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(502, "Couldn't complete the Riftbound request. Check the event listing.");
  }
}

async function confirmRegistration(page: Page): Promise<void> {
  const registered = page.getByText(
    /^(?:you(?:'|’)re registered(?: for this event)?!?|you already registered for this event)$/i,
  ).filter({ visible: true }).first();

  const drop = page.getByRole("button", { name: /^drop$/i })
    .filter({ visible: true }).first();

  const registerBtn = page.getByRole("button", { name: /^register$/i })
    .filter({ visible: true }).first();

  try {
    await registered.or(drop).or(registerBtn).first().waitFor({ state: "visible", timeout: 10_000 });
  } catch {
    throw new ServiceError(409, "Playwright couldn't find the Register button. Check the open Riftbound window.");
  }

  if (await registered.isVisible()) return;
  if (await drop.isVisible()) {
    throw new ServiceError(
      409,
      "Riftbound already shows Drop. Check your registration or waitlist status in the open window.",
    );
  }

  try {
    await registerBtn.click({ timeout: 5_000 });
  } catch {
    throw new ServiceError(409, "Playwright couldn't click the event's Register button. Check the open Riftbound window.");
  }

  const dialog = page.getByRole("dialog").filter({
    hasText: /Are you sure you want to register for this event/i,
  });

  try {
    await dialog.getByRole("button", { name: /^(register|confirm)$/i })
      .click({ timeout: 10_000 });
  } catch {
    throw new ServiceError(
      409,
      "Playwright clicked Register but couldn't submit the registration dialog. Check the open window for a sign-in prompt or an extra step.",
    );
  }

  try {
    await registered.or(drop).first().waitFor({ state: "visible", timeout: 15_000 });
  } catch {
    throw new ServiceError(
      502,
      "Playwright submitted the form, but Riftbound didn't confirm registration. Check the open window before retrying.",
    );
  }
}