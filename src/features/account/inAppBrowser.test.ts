import { expect, it } from "vitest";
import { inAppBrowser } from "./inAppBrowser";

it.each([
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram 350.0.0",
  "Mozilla/5.0 (Linux; Android 14) [FBAN/FB4A;FBAV/480.0.0]",
  "Mozilla/5.0 (iPhone) [FBAN/MessengerForiOS;FBAV/480.0.0]",
  "Mozilla/5.0 (Linux; Android 14) FB_IAB/FB4A",
  "Mozilla/5.0 WhatsApp/2.24.18.80",
  "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36",
])("detects the embedded browser %s", (agent) => {
  expect(inAppBrowser(agent)).toBe(true);
});

it.each([
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1",
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  "",
])("allows the normal browser %s", (agent) => {
  expect(inAppBrowser(agent)).toBe(false);
});
