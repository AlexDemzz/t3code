import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { createModelCapabilities } from "@t3tools/shared/model";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import {
  ComposerPickerEffort,
  ComposerPickerFooter,
  describeComposerEffort,
} from "./ComposerModelEffort";
import type { TraitsSelectionInput } from "./TraitsPicker";

// Shaped like Devin over ACP: its session mode comes first, and its reasoning id is its own.
const models: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "fusion",
    name: "Fusion (Claude Opus 5.5 Medium + SWE-2 High)",
    isCustom: false,
    capabilities: createModelCapabilities({
      optionDescriptors: [
        {
          id: "mode",
          label: "Session Mode",
          type: "select",
          currentValue: "bypass",
          options: [
            { id: "code", label: "Code" },
            { id: "plan", label: "Plan" },
            { id: "bypass", label: "Bypass Permissions" },
          ],
        },
        {
          id: "thought_level",
          label: "Thinking",
          type: "select",
          role: "reasoning",
          currentValue: "medium",
          options: [
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High" },
          ],
        },
        {
          id: "speed",
          label: "Speed",
          type: "select",
          currentValue: "standard",
          options: [
            { id: "standard", label: "Standard" },
            { id: "fast", label: "Fast" },
          ],
        },
        { id: "auto_approve", label: "Auto-approve tools", type: "boolean", currentValue: false },
      ],
    }),
  },
];

function traitsInput(
  modelOptions: ReadonlyArray<ProviderOptionSelection>,
  onModelOptionsChange: (next: ReadonlyArray<ProviderOptionSelection> | undefined) => void,
): TraitsSelectionInput {
  return {
    provider: ProviderDriverKind.make("acpRegistry"),
    instanceId: ProviderInstanceId.make("devin"),
    models,
    model: "fusion",
    modelOptions,
    onModelOptionsChange,
  };
}

function Footer() {
  const [options, setOptions] = useState<ReadonlyArray<ProviderOptionSelection>>([]);
  const traits = traitsInput(options, (next) => setOptions(next ?? []));
  return (
    <>
      <ComposerPickerEffort traits={traits} />
      <ComposerPickerFooter
        traits={traits}
        runtimeMode="full-access"
        runtimeModeOptions={[]}
        onRuntimeModeChange={() => {}}
      />
      <p role="status" aria-label="Effort label">
        {describeComposerEffort(traits, "label", "sm").suffix}
      </p>
      <p role="status" aria-label="Effort bars">
        {describeComposerEffort(traits, "bars", "sm").suffix}
      </p>
    </>
  );
}

it("segments an agent's reasoning levels and keeps its other options in the footer", async () => {
  await using screen = await render(<Footer />, { router: false }); // no routes involved
  const label = screen.getByRole("status", { name: "Effort label" });
  const bars = screen.getByRole("status", { name: "Effort bars" });
  expect(bars.element().querySelector("[data-composer-effort-glyph]")).not.toBeNull();
  const levels = screen.getByRole("radiogroup", { name: "Thinking" });
  const level = (name: string) => levels.getByRole("radio", { name });
  await expect.element(level("Medium")).toHaveAttribute("aria-checked", "true");
  await expect.element(label).toHaveTextContent("Medium");

  await userEvent.click(level("Medium"));
  await userEvent.keyboard("{End}");
  await expect.element(level("High")).toHaveAttribute("aria-checked", "true");
  await expect.element(level("High")).toHaveFocus();
  await expect.element(label).toHaveTextContent("High");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  await expect.element(level("Low")).toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard("m");
  await expect.element(level("Medium")).toHaveAttribute("aria-checked", "true");

  await userEvent.click(screen.getByRole("button", { name: "Auto-approve tools" }));
  await expect
    .element(screen.getByRole("button", { name: "Auto-approve tools" }))
    .toHaveAttribute("aria-pressed", "true");

  await userEvent.click(screen.getByRole("button", { name: "Session Mode: Bypass Permissions" }));
  await expect
    .element(page.getByRole("menuitemradio", { name: "Bypass Permissions" }))
    .toHaveFocus();
  await userEvent.click(page.getByRole("menuitemradio", { name: "Plan" }));
  await expect
    .element(screen.getByRole("button", { name: "Session Mode: Plan" }))
    .toBeInTheDocument();
  await expect.element(page.getByRole("menuitemradio")).not.toBeInTheDocument();
});

it("keeps an Ultrathink prompt prefix above the levels until a step down", async () => {
  const picked: Array<ReadonlyArray<ProviderOptionSelection> | undefined> = [];
  const claudeModels: ReadonlyArray<ServerProviderModel> = [
    {
      slug: "opus",
      name: "Opus",
      isCustom: false,
      capabilities: createModelCapabilities({
        optionDescriptors: [
          {
            id: "effort",
            label: "Reasoning",
            type: "select",
            role: "reasoning",
            currentValue: "medium",
            promptInjectedValues: ["ultrathink"],
            options: [
              { id: "low", label: "Low" },
              { id: "medium", label: "Medium" },
              { id: "high", label: "High" },
              { id: "ultrathink", label: "Ultrathink" },
            ],
          },
        ],
      }),
    },
  ];
  await using screen = await render(
    <ComposerPickerEffort
      traits={{
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: ProviderInstanceId.make("claudeAgent"),
        models: claudeModels,
        model: "opus",
        modelOptions: [],
        promptUltrathink: "prefix",
        onModelOptionsChange: (next) => picked.push(next),
      }}
    />,
    { router: false }, // no routes involved
  );
  const levels = screen.getByRole("radiogroup", { name: "Reasoning" });
  await expect
    .element(levels.getByRole("radio", { name: "Ultrathink" }))
    .toHaveAttribute("aria-checked", "true");

  await userEvent.tab();
  await expect.element(levels.getByRole("radio", { name: "High" })).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}{End}");
  expect(picked).toHaveLength(0);
  await userEvent.keyboard("{ArrowLeft}");
  expect(picked).toEqual([[{ id: "effort", value: "high" }]]);
});
