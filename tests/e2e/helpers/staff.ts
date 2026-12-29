import type { Browser, Page } from "@playwright/test";
import { createTestUser, deleteTestUser, queryStack, signIn, siteAddress } from "./sign-in";

/** A new member of staff, signed in on the requests page of a browser of their own. */
export async function openStaffDesk(browser: Browser) {
  const staff = await createTestUser();
  const context = await browser.newContext({ baseURL: siteAddress() });
  const close = async () => {
    await context.close();
    await deleteTestUser(staff);
  };
  try {
    await queryStack("update public.profiles set role = 'staff' where id = $1", [staff.id]);
    const desk: Page = await context.newPage();
    await signIn(desk, staff, "/en/admin/requests");
    await desk.goto("/en/admin/requests");
    return { desk, close };
  } catch (error) {
    await close();
    throw error;
  }
}
