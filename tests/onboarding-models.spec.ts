import { expect, test, type Page } from "@playwright/test";
import { catalog } from "@handy-computer/models";

const giga = catalog.getModel("gigaam-v4-e2e-rnnt")!;
const modelId = `${giga.repository}/${giga.files[giga.quant].filename}`;

// Start at the model step with the catalog, without a Tauri process or downloads.
async function openModels(page: Page, installed: boolean) {
  const models = catalog.models
    .filter((m) => m.role === "asr")
    .map((m) => {
      const file = m.files[m.quant];
      return {
        id: `${m.repository}/${file.filename}`,
        name: m.name,
        filename: file.filename,
        description: m.description,
        source: { HuggingFace: { repo_id: m.repository } },
        supported_languages: m.languages,
        size_mb: Math.round(file.size / 1024 ** 2),
        is_downloaded: installed && m.id === giga.id,
      };
    });
  const calls: string[][] = [];
  await page.exposeFunction("recordModelCall", (name: string, id: string) => {
    calls.push([name, id]);
  });
  await page.addInitScript((models) => {
    localStorage.setItem(
      "handy.onboarding",
      JSON.stringify({ step: "model", languages: ["ru", "en"] }),
    );
    Object.assign(window, {
      __TAURI_OS_PLUGIN_INTERNALS__: { platform: "linux" },
      __TAURI_INTERNALS__: {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { label: "main" },
        },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (name: string, args: { modelId: string }) => {
          if (name === "get_app_settings") return { app_language: "en" };
          if (name === "get_available_models") return models;
          if (name === "get_current_model") return "";
          if (name === "download_model" || name === "set_active_model")
            return Reflect.get(window, "recordModelCall")(name, args.modelId);
          return [];
        },
      },
    });
  }, models);
  await page.goto("/");
  return calls;
}

test("onboarding can search for and download an uncurated speech model", async ({
  page,
}) => {
  const calls = await openModels(page, false);
  await page.getByRole("button", { name: /Show all/ }).click();
  const row = page.getByRole("radio", { name: /GigaAM v4/ });
  const search = page.getByRole("searchbox");
  await expect(search).toBeVisible();
  await expect(row).toHaveCount(0);
  await search.fill("GigaAM v4");
  await expect(row).toBeVisible();
  await search.fill("gigaam-v4");
  await row.click();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(row).toBeChecked();
  await page.getByRole("button", { name: /^Download/ }).click();
  await expect.poll(() => calls).toEqual([["download_model", modelId]]);
});

test("onboarding uses an installed GigaAM v4 without another download", async ({
  page,
}) => {
  const calls = await openModels(page, true);
  await expect(page.getByRole("radio", { name: /GigaAM v4/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect.poll(() => calls).toEqual([["set_active_model", modelId]]);
});
