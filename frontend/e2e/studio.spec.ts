import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("первый экран, пример, копирование и скачивание", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Подготовьте карточку товара" })).toBeVisible();
  await expect(page.getByText("GPT-6-luna", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Настольная лампа Forma", { exact: true })).toHaveCount(0);
  if (process.env.STUDIO_PREVIEW_PATH) {
    await page.screenshot({ path: process.env.STUDIO_PREVIEW_PATH, animations: "disabled" });
  }
  await page.getByRole("button", { name: "Посмотреть пример" }).click();
  await expect(page.getByRole("heading", { name: "Настольная лампа Forma", level: 1 })).toBeVisible();
  const card = page.getByRole("region", { name: "Карточка товара" });
  await expect(card.getByRole("heading", { name: "Характеристики" })).toBeVisible();
  await expect(card.getByRole("img")).toHaveCount(0);
  await page.getByText("Фото и изображения", { exact: true }).click();
  await expect(page.getByRole("img", { name: "Загруженное фото товара" })).toBeVisible();
  await expect(page.getByText("В разработке", { exact: true })).toBeVisible();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Копировать всю карточку" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("# Настольная лампа Forma");
  expect(copied).not.toContain("Уточните");
  await page.getByText("Скачать", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON (.json)" }).click();
  const contents = await readFile(await (await download).path(), "utf8");
  expect(JSON.parse(contents).title).toBe("Настольная лампа Forma");
  expect(contents).not.toContain("Уточните");
});

test("сохранение без генерации, версия и черновик исходных данных", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Что вы знаете о товаре?").fill("Тестовый органайзер\nЧетыре секции, белый цвет");
  await page.getByRole("button", { name: "Сохранить без генерации" }).click();
  await expect(page.getByRole("heading", { name: "Тестовый органайзер", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Редактировать" }).click();
  await page.getByLabel("Название", { exact: true }).fill("Органайзер для ящика");
  await page.getByRole("button", { name: "Сохранить правки" }).click();
  await expect(page.getByRole("heading", { name: "Органайзер для ящика" })).toBeVisible();
  await page.getByRole("button", { name: "Редактировать" }).click();
  await page.getByLabel("Название", { exact: true }).fill("Обновлённое название");
  await page.getByRole("button", { name: "Сохранить правки" }).click();
  await expect(page.getByRole("heading", { name: "Обновлённое название" })).toBeVisible();
  await page.getByRole("button", { name: "История версий" }).click();
  await page.getByRole("button", { name: /Ручная правка/ }).last().click();
  await page.getByRole("button", { name: "Восстановить версию" }).click();
  await expect(page.getByRole("heading", { name: "Органайзер для ящика" })).toBeVisible();
  await page.getByLabel("Что изменить в карточке?").fill("Сократи текст");
  const send = page.getByRole("button", { name: "Отправить правку" });
  await expect(send).toBeEnabled();
  await page.getByLabel("Известные сведения").fill("Новые сведения в черновике");
  await expect(page.getByText("Есть несохранённые изменения", { exact: true })).toBeVisible();
  await expect(send).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Органайзер для ящика" })).toBeVisible();
  await expect(page.getByLabel("Известные сведения")).toHaveValue("Новые сведения в черновике");
});

test("на мобильном фото помещается в компактный раздел и требует подтверждения", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let calls = 0;
  await page.route("**/assistant", async route => { calls++; await route.abort(); });
  await page.goto("/");
  await page.getByRole("button", { name: "Есть фото товара" }).click();
  await expect(page.getByText("Сгенерированные изображения")).toBeVisible();
  await page.getByLabel("Загрузить фото", { exact: true }).setInputFiles("public/forma-lamp.jpg");
  await page.getByRole("button", { name: "Сохранить без анализа" }).click();
  await expect(page.getByRole("heading", { name: "Разбор фотографии" })).toBeVisible();
  await page.getByRole("button", { name: "Товар", exact: true }).click();
  const original = page.getByRole("img", { name: "Загруженное фото товара" });
  await expect(original).toBeVisible();
  const bounds = await original.boundingBox();
  expect(bounds?.width).toBeLessThanOrEqual(56);
  await page.getByRole("button", { name: "Проанализировать", exact: true }).click();
  await expect(page.getByRole("dialog").getByText(/расходует баланс/)).toBeVisible();
  await page.getByRole("button", { name: "Отмена" }).click();
  expect(calls).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("улучшение показывает два поля, а подключение сохраняет черновик", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Есть готовое описание" }).click();
  await page.getByLabel("Текущее описание").fill("Logitech M185, питание от батарейки AA.");
  await page.getByLabel("Что изменить?").fill("Убери повторы");
  await page.getByRole("button", { name: "Улучшить описание", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Подключение ProxyAPI" });
  await expect(settings.getByLabel("Ключ ProxyAPI")).toBeVisible();
  await settings.getByRole("button", { name: "Закрыть" }).click();
  await page.reload();
  await expect(page.getByLabel("Текущее описание")).toHaveValue("Logitech M185, питание от батарейки AA.");
  await expect(page.getByLabel("Что изменить?")).toHaveValue("Убери повторы");
});

test("одна подписанная кнопка передаёт свежие сведения ассистенту", async ({ page }) => {
  const notes = "Logitech M185, USB-приёмник, батарейка AA.";
  let usedNotes: string | null = null;
  await page.route("**/api/connection", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), ready: true } });
  });
  await page.route("**/api/products/*/assistant", async route => {
    const url = route.request().url().replace(/\/assistant$/, "");
    const current = await (await page.request.get(url)).json();
    usedNotes = current.source.notes;
    expect(route.request().postDataJSON()).toEqual({ scenario: "create", text: "" });
    const updated = await (await page.request.put(url + "/card", {
      data: { revision: current.revision, card: { title: "Беспроводная мышь Logitech M185" } },
    })).json();
    await route.fulfill({ json: { product: updated, proposal: null } });
  });
  await page.goto("/");
  await page.getByLabel("Что вы знаете о товаре?").fill(notes);
  await page.getByRole("button", { name: "Создать карточку", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Беспроводная мышь Logitech M185" })).toBeVisible();
  expect(usedNotes).toBe(notes);
});
