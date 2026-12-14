import {
  buildTraitsTriggerDisplay,
  getDescriptorStringValue,
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor, RuntimeMode } from "@t3tools/contracts";
import type { EffortDisplay } from "@t3tools/contracts/settings";
import { getProviderOptionCurrentLabel } from "@t3tools/shared/model";
import { msg, useGT, useMessages } from "gt-react";
import { ChevronUpIcon, WorkflowIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { m, type MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";
import type { ComposerControlSize } from "./ComposerControl";
import { ComposerPermissionsSection, type RuntimeModeOption } from "./ComposerFooterControls";
import { composerFloatingLayerProps, focusCheckedPermission } from "./composerEventScope";
import { EffortGlyph, FastBolt, resolveEffortGlyph } from "./EffortGlyph";
import {
  getTraitsSectionVisibility,
  type TraitsSelectionInput,
  ULTRATHINK_IN_BODY_NOTE,
  useTraitsSelection,
} from "./TraitsPicker";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;
type BooleanDescriptor = Extract<ProviderOptionDescriptor, { type: "boolean" }>;

/** Service tiers, Claude's Fast mode, and Ultracode trail the footer, after the effort slider. */
function splitSpeed(
  selects: ReadonlyArray<SelectDescriptor>,
  toggles: ReadonlyArray<BooleanDescriptor>,
) {
  const speedSelect = selects.find((descriptor) => descriptor.id === "serviceTier") ?? null;
  const fastToggle = toggles.find((descriptor) => descriptor.id === "fastMode") ?? null;
  const ultracodeToggle = toggles.find((descriptor) => descriptor.id === "ultracode") ?? null;
  return {
    speedSelect,
    fastToggle,
    ultracodeToggle,
    columnSelects: selects.filter((descriptor) => descriptor !== speedSelect),
    columnToggles: toggles.filter(
      (descriptor) => descriptor !== fastToggle && descriptor !== ultracodeToggle,
    ),
  };
}

type ColumnControl =
  | { kind: "select"; descriptor: SelectDescriptor }
  | { kind: "boolean"; descriptor: BooleanDescriptor };

/** The model's reasoning control drives the slider; other options, such as a session mode, follow it. */
function columnControls(
  selects: ReadonlyArray<SelectDescriptor>,
  toggles: ReadonlyArray<BooleanDescriptor>,
) {
  const { columnSelects, columnToggles } = splitSpeed(selects, toggles);
  const controls: ReadonlyArray<ColumnControl> = [
    ...columnSelects.map((descriptor) => ({ kind: "select" as const, descriptor })),
    ...columnToggles.map((descriptor) => ({ kind: "boolean" as const, descriptor })),
  ];
  const effort = controls.find((control) => isReasoningControl(control.descriptor)) ?? null;
  return { effort, others: controls.filter((control) => control !== effort) };
}

/**
 * What the model trigger shows after the model name: the effort word (or bars, per the
 * Appearance setting), a bolt for Fast, a workflow icon for Ultracode, and other traits such as a
 * context window.
 */
export function describeComposerEffort(
  traits: TraitsSelectionInput | null,
  effortDisplay: EffortDisplay,
  size: ComposerControlSize,
  resolve: MessageResolver = m,
): { suffix: ReactNode; detail: string | null } {
  if (!traits) return { suffix: null, detail: null };
  const visibility = getTraitsSectionVisibility({ ...traits, resolve });
  if (!visibility.hasAnyControls) return { suffix: null, detail: null };
  const modelSelection =
    traits.instanceId && traits.model
      ? { instanceId: traits.instanceId, model: traits.model, options: traits.modelOptions ?? [] }
      : null;
  const primary = visibility.primarySelectDescriptor;
  const display = buildTraitsTriggerDisplay(
    {
      descriptors: visibility.descriptors,
      primarySelectDescriptorId: primary?.id ?? null,
      ultrathinkPromptControlled: visibility.ultrathinkPromptControlled,
      modelSelection,
      reportedModelSelection: traits.reportedModelSelection,
    },
    resolve,
  );
  // The same reasoning control the column lists, wherever the agent put it among its options.
  const reasoning =
    columnControls(visibility.selectDescriptors, visibility.booleanDescriptors).effort
      ?.descriptor ?? null;
  const ultrathink = visibility.ultrathinkPromptControlled && reasoning === primary;
  const glyph =
    reasoning?.type === "select"
      ? resolveEffortGlyph(
          reasoning,
          ultrathink
            ? "ultrathink"
            : getDescriptorStringValue(reasoning, modelSelection, traits.reportedModelSelection),
        )
      : null;
  // Workflow levels such as Ultracode always show their name; the setting names every level.
  const word = glyph
    ? (glyph.special ?? (effortDisplay === "label" ? glyph.label : null))
    : !reasoning
      ? null
      : reasoning.type === "boolean"
        ? reasoning.currentValue === true
          ? resolve(msg`${{ option: reasoning.label }} On`)
          : resolve(msg`${{ option: reasoning.label }} Off`)
        : ultrathink
          ? "Ultrathink"
          : (getProviderOptionCurrentLabel(
              reasoning,
              modelSelection,
              traits.reportedModelSelection,
            ) ?? (reasoning.id === "thinking" ? reasoning.label : null));
  const fast = display.speedLabel === "Fast" || display.speedLabel === "Ultrafast";
  // Agent options such as modes live in the picker; the trigger adds only the context window.
  const contextWindow =
    visibility.contextWindowDescriptor &&
    getProviderOptionCurrentLabel(
      visibility.contextWindowDescriptor,
      modelSelection,
      traits.reportedModelSelection,
    );
  if (!word && !glyph && !fast && !display.ultracode && !contextWindow)
    return { suffix: null, detail: display.label };
  return {
    detail: display.label,
    suffix: (
      <span
        className={cn(
          "flex shrink-0 items-center gap-1.5 text-muted-foreground group-hover/model-trigger:text-foreground group-data-pressed/model-trigger:text-foreground group-data-popup-open/model-trigger:text-foreground",
          // A word space after the model name: the regular trigger's gap is wider than one.
          size === "sm" && "-ms-0.5",
        )}
      >
        {word ? (
          <span data-composer-control-label className="max-w-24 truncate">
            {word}
          </span>
        ) : glyph ? (
          <EffortGlyph count={glyph.count} filled={glyph.filled} size={size} />
        ) : null}
        {fast ? <FastBolt ultra={display.speedLabel === "Ultrafast"} /> : null}
        {display.ultracode ? (
          <WorkflowIcon aria-hidden="true" data-composer-control-icon className="size-3" />
        ) : null}
        {contextWindow ? (
          <span
            // A label, so icon-only footers drop it; compacted rows drop it before the model.
            data-composer-control-label
            data-composer-secondary-trait
            className="max-w-24 truncate text-xs"
          >
            {contextWindow}
          </span>
        ) : null}
      </span>
    ),
  };
}

const FOOTER_PILL =
  "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border/70 px-2.5 text-muted-foreground text-xs outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-checked:border-foreground/20 data-checked:bg-foreground/[0.09] data-checked:text-foreground data-popup-open:bg-foreground/[0.09] data-popup-open:text-foreground disabled:cursor-not-allowed disabled:opacity-64";

// Providers name levels in full; the footer has room for a few letters beside the slider.
const SHORT_LEVEL_LABELS: Record<string, string> = { medium: "Med", xhigh: "XHigh" };

type TraitsSelection = ReturnType<typeof useTraitsSelection>;

/** A pill that turns one option on and off, such as Fast or Ultracode. */
function FooterToggle(props: {
  descriptor: BooleanDescriptor;
  traits: TraitsSelection;
  icon?: ReactNode;
}) {
  const on = props.descriptor.currentValue === true;
  return (
    <button
      type="button"
      aria-pressed={on}
      data-checked={on || undefined}
      data-effort-row
      className={FOOTER_PILL}
      onClick={() => props.traits.changeBoolean(props.descriptor.id, !on)}
    >
      {props.icon}
      {props.descriptor.label}
    </button>
  );
}

/** Any other select, such as a service tier or an agent's session mode: its value opens a menu. */
function FooterOptionMenu(props: { descriptor: SelectDescriptor; traits: TraitsSelection }) {
  const gt = useGT();
  const { descriptor, traits } = props;
  const choices = selectableProviderOptionChoices(descriptor);
  const value = traits.selectValue(descriptor);
  const current = choices.find((choice) => choice.id === value)?.label ?? "";
  return (
    // A modal menu would cover the picker, so the next click there would only close it.
    <Menu modal={false}>
      <MenuTrigger
        render={
          <button
            type="button"
            data-effort-row
            aria-label={`${descriptor.label}: ${current}`}
            className={FOOTER_PILL}
          />
        }
      >
        {current === "Fast" || current === "Ultrafast" ? (
          <FastBolt ultra={current === "Ultrafast"} />
        ) : null}
        <span className="max-w-28 truncate">{current}</span>
        <ChevronUpIcon aria-hidden="true" className="size-3" />
      </MenuTrigger>
      <MenuPopup
        side="top"
        align="end"
        className="max-w-72"
        data-model-picker-option-menu
        {...composerFloatingLayerProps}
      >
        <MenuRadioGroup
          aria-label={descriptor.label}
          value={value}
          onValueChange={(next: string) => {
            if (next !== value) traits.changeSelect(descriptor, next);
          }}
        >
          {choices.map((choice) => (
            <MenuRadioItem key={choice.id} value={choice.id} closeOnClick>
              <span className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{choice.label}</span>
                  {choice.description ? (
                    <span className="line-clamp-2 text-muted-foreground text-xs">
                      {choice.description}
                    </span>
                  ) : null}
                </span>
                {choice.isDefault ? (
                  <span className="text-muted-foreground/70 text-xs">
                    {gt({ context: "marks the default option" })`Default`}
                  </span>
                ) : null}
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/** Reasoning levels as stops on one track: click, drag or use the arrow keys. */
function EffortSlider(props: { descriptor: SelectDescriptor; traits: TraitsSelection }) {
  const gt = useGT();
  const { descriptor, traits } = props;
  const stopsRef = useRef<HTMLDivElement>(null);
  const choices = selectableProviderOptionChoices(descriptor);
  const value = traits.selectValue(descriptor);
  const index = Math.max(
    0,
    choices.findIndex((choice) => choice.id === value),
  );
  const current = choices[index];
  const last = choices.length - 1;
  const ratio = last > 0 ? index / last : 0;
  const pick = (next: number) => {
    const choice = choices[Math.min(last, Math.max(0, next))];
    if (choice && choice.id !== value) traits.changeSelect(descriptor, choice.id);
  };
  // A typed letter jumps to the next level that starts with it, as the levels list did.
  const nextIndexByLetter = (letter: string) => {
    const order = [...choices.keys()].map((offset) => (index + 1 + offset) % choices.length);
    return (
      order.find((stop) => choices[stop]!.label.toLowerCase().startsWith(letter.toLowerCase())) ??
      null
    );
  };
  const indexAt = (clientX: number) => {
    const rect = stopsRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return index;
    return Math.round(((clientX - rect.left) / rect.width) * last);
  };
  if (!current) return null;
  const detail = [
    current.label,
    current.isDefault ? gt({ context: "marks the default option" })`Default` : null,
    current.description,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex min-w-40 flex-1 items-center gap-3">
      <SharedTooltipTrigger
        render={<span className="w-10 shrink-0 truncate text-sm" aria-hidden="true" />}
        label={detail}
        side="top"
        className="max-w-56"
      >
        {SHORT_LEVEL_LABELS[current.id] ?? current.label}
      </SharedTooltipTrigger>
      <div
        role="slider"
        tabIndex={0}
        aria-label={descriptor.label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={detail}
        data-effort-level={current.label}
        data-effort-row
        className="group/effort relative h-6 min-w-0 flex-1 cursor-pointer touch-none outline-none"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          pick(indexAt(event.clientX));
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(indexAt(event.clientX));
        }}
        onKeyDown={(event) => {
          const step =
            event.key === "ArrowRight" || event.key === "ArrowUp"
              ? index + 1
              : event.key === "ArrowLeft" || event.key === "ArrowDown"
                ? index - 1
                : event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? last
                    : event.key.length === 1 && event.key.trim() !== ""
                      ? nextIndexByLetter(event.key)
                      : null;
          if (step === null || event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          event.stopPropagation();
          pick(step);
        }}
      >
        <div className="absolute inset-x-0 top-1/2 h-4 -translate-y-1/2 rounded-full bg-input/72">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-foreground/30 transition-[width] duration-150 ease-out motion-reduce:transition-none"
            style={{ width: `calc(var(--spacing) * 6 + (100% - var(--spacing) * 6) * ${ratio})` }}
          />
          <div ref={stopsRef} className="absolute inset-y-0 inset-x-3">
            {choices.map((choice, stop) => (
              <span
                key={choice.id}
                className={cn(
                  "absolute top-1/2 -translate-1/2 rounded-full",
                  choice.isDefault ? "size-1.5" : "size-1",
                  stop <= index ? "bg-background/60" : "bg-muted-foreground/60",
                )}
                style={{ left: `${last > 0 ? (stop / last) * 100 : 0}%` }}
              />
            ))}
          </div>
        </div>
        <span
          className="absolute top-0 size-6 rounded-full border border-foreground/15 bg-popover shadow-sm transition-[left] duration-150 ease-out group-focus-visible/effort:ring-2 group-focus-visible/effort:ring-ring group-focus-visible/effort:ring-inset motion-reduce:transition-none"
          style={{ left: `calc((100% - var(--spacing) * 6) * ${ratio})` }}
        />
      </div>
    </div>
  );
}

function FooterControls(props: { traits: TraitsSelectionInput }) {
  const messages = useMessages();
  const traits = useTraitsSelection(props.traits);
  if (traits.modelIsUnavailable) {
    return (
      <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 text-muted-foreground text-xs">
        {traits.descriptors.map((descriptor) => {
          const value = traits.currentLabel(descriptor);
          return value ? (
            <span key={descriptor.id}>
              {descriptor.label}: {value}
            </span>
          ) : null;
        })}
      </span>
    );
  }
  const { speedSelect, fastToggle, ultracodeToggle } = splitSpeed(
    traits.selectDescriptors,
    traits.booleanDescriptors,
  );
  const { effort, others } = columnControls(traits.selectDescriptors, traits.booleanDescriptors);
  // Ultrathink in the prompt sets the level, so the slider gives way to the note that says so.
  const locked =
    effort?.descriptor.id === traits.primarySelectDescriptor?.id && traits.ultrathinkInBodyText;
  return (
    <>
      {effort?.kind === "select" ? (
        locked ? (
          <span className="min-w-40 flex-1 text-muted-foreground text-xs">
            {messages(ULTRATHINK_IN_BODY_NOTE)}
          </span>
        ) : (
          <EffortSlider descriptor={effort.descriptor} traits={traits} />
        )
      ) : (
        <span className="flex-1" />
      )}
      {effort?.kind === "boolean" ? (
        <FooterToggle descriptor={effort.descriptor} traits={traits} />
      ) : null}
      {others.map((control) =>
        control.kind === "boolean" ? (
          <FooterToggle
            key={control.descriptor.id}
            descriptor={control.descriptor}
            traits={traits}
          />
        ) : (
          <FooterOptionMenu
            key={control.descriptor.id}
            descriptor={control.descriptor}
            traits={traits}
          />
        ),
      )}
      {speedSelect ? <FooterOptionMenu descriptor={speedSelect} traits={traits} /> : null}
      {ultracodeToggle ? <FooterToggle descriptor={ultracodeToggle} traits={traits} /> : null}
      {fastToggle ? (
        <FooterToggle
          descriptor={{ ...fastToggle, label: messages(msg({ context: "response speed" })`Fast`) }}
          traits={traits}
          icon={<FastBolt ultra={false} />}
        />
      ) : null}
    </>
  );
}

/** Permissions change rarely, so the footer shows the mode's icon and nests the choice in a menu. */
function PermissionsMenu(props: {
  runtimeMode: RuntimeMode;
  options: ReadonlyArray<RuntimeModeOption>;
  onChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const current = props.options.find((option) => option.mode === props.runtimeMode);
  if (!current) return null;
  const CurrentIcon = current.icon;
  const label = gt`Permissions: ${{ mode: current.label }}`;
  return (
    <Menu
      open={menuOpen}
      onOpenChange={setMenuOpen}
      onOpenChangeComplete={(open) => {
        if (open) focusCheckedPermission(triggerRef.current);
      }}
    >
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <button
                ref={triggerRef}
                type="button"
                data-composer-permissions-trigger
                aria-label={label}
                className={cn(FOOTER_PILL, "w-7 justify-center px-0")}
              />
            }
          />
        }
        label={label}
        side="top"
      >
        <CurrentIcon aria-hidden="true" className="size-3.5" />
      </SharedTooltipTrigger>
      <MenuPopup
        side="top"
        align="end"
        {...composerFloatingLayerProps}
        onBlur={(event) => {
          // Base UI skips focus-out dismissal when focus returns to the pre-open trigger.
          if (
            event.relatedTarget instanceof Node &&
            !event.currentTarget.contains(event.relatedTarget) &&
            !triggerRef.current?.contains(event.relatedTarget)
          ) {
            setMenuOpen(false);
          }
        }}
        onKeyDown={(event) => {
          const modified = event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
          if (event.key !== "Tab" || modified) return;
          // Tab past the last footer item hits the popover's guard and focuses its trigger.
          event.preventDefault();
          setMenuOpen(false);
          triggerRef.current?.focus();
        }}
      >
        <ComposerPermissionsSection
          runtimeMode={props.runtimeMode}
          runtimeModeOptions={props.options}
          onRuntimeModeChange={props.onChange}
        />
      </MenuPopup>
    </Menu>
  );
}

/** The model picker's footer: effort on a slider, then speed, workflow and permissions. */
export function ComposerPickerFooter(props: {
  traits: TraitsSelectionInput | null;
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  return (
    <div
      data-model-picker-effort
      className="flex min-h-12 flex-wrap items-center gap-2 border-t border-border/70 px-3 py-2"
    >
      {props.traits ? <FooterControls traits={props.traits} /> : <span className="flex-1" />}
      <PermissionsMenu
        runtimeMode={props.runtimeMode}
        options={props.runtimeModeOptions}
        onChange={props.onRuntimeModeChange}
      />
    </div>
  );
}
