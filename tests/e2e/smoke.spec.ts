// nexxo-fp: 6384d189
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";

async function latestCode(email: string): Promise<string | undefined> {
  const text = await readFile(".tmp/outbox.jsonl", "utf8").catch(() => "");
  const lines = text
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; code: string });
  return lines.reverse().find((m) => m.to === email)?.code;
}

async function signUp(browser: Browser, email: string, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  const codeInput = page.getByPlaceholder("123456");
  await expect(codeInput).toBeVisible();
  await expect.poll(() => latestCode(email)).toMatch(/^\d{6}$/);
  await codeInput.fill((await latestCode(email))!);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await page.getByPlaceholder("Your name").fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Your groups" })).toBeVisible();
  return page;
}

test("two users share an expense, settle up, void, and sign out", async ({ browser }) => {
  const run = Date.now();
  const alice = await signUp(browser, `alice-${run}@example.com`, "Alice");
  const bob = await signUp(browser, `bob-${run}@example.com`, "Bob");
  let inviteUrl = "";

  await test.step("alice creates a group and invites bob", async () => {
    await alice.getByPlaceholder("Group name").fill("Trip");
    await alice.getByRole("button", { name: "Create", exact: true }).click();
    await expect(alice.getByRole("heading", { name: "Trip", exact: true })).toBeVisible();
    await alice.getByRole("button", { name: "Create invite link" }).click();
    const link = alice.getByRole("textbox", { name: "Invite link" });
    await expect(link).toBeVisible();
    inviteUrl = await link.inputValue();
  });

  await test.step("bob joins via the invite link", async () => {
    await bob.goto(inviteUrl);
    await bob.getByRole("button", { name: "Join group" }).click();
    await expect(bob.getByRole("heading", { name: "Trip", exact: true })).toBeVisible();
    await alice.reload();
    await expect(alice.getByRole("listitem").filter({ hasText: "Bob" }).first()).toBeVisible();
  });

  await test.step("alice adds an expense and balances reflect it", async () => {
    const form = alice
      .locator("form")
      .filter({ has: alice.getByRole("heading", { name: "Add expense" }) });
    await form.getByPlaceholder("Description").fill("Dinner");
    await form.getByPlaceholder("Amount").fill("30.00");
    await form.getByRole("button", { name: "Add expense" }).click();
    await expect(alice.getByText("Dinner - 30.00 USD")).toBeVisible();
    await expect(alice.getByText("is owed 15.00 USD")).toBeVisible();
    await expect(alice.getByText("owes 15.00 USD", { exact: true })).toBeVisible();
  });

  await test.step("bob records the suggested payment and balances reach zero", async () => {
    await bob.reload();
    await expect(bob.getByText("Bob pays Alice 15.00 USD")).toBeVisible();
    await bob.getByRole("button", { name: "Record this payment" }).click();
    await bob.getByRole("button", { name: "Record", exact: true }).click();
    await expect(bob.getByText("Bob paid Alice 15.00 USD")).toBeVisible();
    await expect(bob.getByText("settled up", { exact: true })).toHaveCount(2);
    await expect(bob.getByText("All settled up.")).toBeVisible();
  });

  await test.step("alice voids the expense and sees it in activity", async () => {
    await alice.reload();
    const expenses = alice
      .locator("section")
      .filter({ has: alice.getByRole("heading", { name: "Expenses" }) });
    await expenses.getByRole("button", { name: "Void" }).click();
    await expect(expenses.getByText("voided", { exact: true })).toBeVisible();
    await expect(alice.getByText("Alice voided an expense")).toBeVisible();
  });

  await test.step("both users sign out", async () => {
    for (const page of [alice, bob]) {
      await page.goto("/");
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/sign-in/);
    }
  });
});
