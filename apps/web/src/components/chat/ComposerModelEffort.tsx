import {
  buildTraitsTriggerDisplay,
  getDescriptorStringValue,
  isReasoningControl,
  selectableProviderOptionChoices,
  serviceTierSpeed,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { EffortDisplay } from "@t3tools/contracts/settings";
import { getProviderOptionCurrentLabel } from "@t3tools/shared/model";
import { mSource, msg, useGT, useMessages } from "gt-react";
import { ChevronUpIcon, WorkflowIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import type { MessageResolver } from "~/i18n/messages";
import { surfaceShortcutKey } from "~/lib/surfaceShortcutKey";
import { cn } from "~/lib/utils";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";
import { Button } from "../ui/button";
import { Toggle } from "../ui/toggle";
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
  resolve: MessageResolver = mSource,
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
  // The same reasoning control the footer slides, wherever the agent put it among its options.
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
  // Agent options such as modes live in the picker; the trigger adds only the context window.
  const contextWindow =
    visibility.contextWindowDescriptor &&
    getProviderOptionCurrentLabel(
      visibility.contextWindowDescriptor,
      modelSelection,
      traits.reportedModelSelection,
    );
  if (!word && !glyph && !display.speedIcon && !display.ultracode && !contextWindow)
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
        {display.speedIcon ? <FastBolt ultra={display.speedIcon === "ultrafast"} /> : null}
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

type TraitsSelection = ReturnType<typeof useTraitsSelection>;

/** A pill that turns one option on and off, such as Fast or Ultracode. */
function FooterToggle(props: {
  descriptor: BooleanDescriptor;
  traits: TraitsSelection;
  icon?: ReactNode;
  /** A boolean reasoning control takes focus after a model pick, as levels do. */
  effortLevel?: boolean;
}) {
  return (
    <Toggle
      variant="chip"
      size="compact"
      pressed={props.descriptor.currentValue === true}
      onPressedChange={(next) => props.traits.changeBoolean(props.descriptor.id, next)}
      data-effort-row
      data-effort-level={props.effortLevel ? props.descriptor.label : undefined}
    >
      {props.icon}
      {props.descriptor.label}
    </Toggle>
  );
}

/** Any other select, such as a service tier or an agent's session mode: its value opens a menu. */
function FooterOptionMenu(props: { descriptor: SelectDescriptor; traits: TraitsSelection }) {
  const gt = useGT();
  const { descriptor, traits } = props;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const choices = selectableProviderOptionChoices(descriptor);
  const value = traits.selectValue(descriptor);
  const currentChoice = choices.find((choice) => choice.id === value);
  const current = currentChoice?.label ?? "";
  const speed = serviceTierSpeed(currentChoice);
  const label = `${descriptor.label}: ${current}`;
  return (
    <Menu
      open={open}
      // A modal menu would cover the picker, so the next click there would only close it.
      modal={false}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) return;
        const checked = popupRef.current?.querySelector<HTMLElement>(
          '[role="menuitemradio"][aria-checked="true"]',
        );
        checked?.focus({ preventScroll: true });
        checked?.scrollIntoView({ block: "nearest" });
      }}
    >
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <Button
                ref={triggerRef}
                variant="chip"
                size="compact"
                data-effort-row
                aria-label={label}
              />
            }
          />
        }
        label={label}
        side="top"
      >
        <span className="max-w-24 truncate text-muted-foreground max-sm:hidden">
          {descriptor.label}
        </span>
        {speed ? <FastBolt ultra={speed === "ultrafast"} /> : null}
        <span className="max-w-28 truncate">{current}</span>
        <ChevronUpIcon aria-hidden="true" />
      </SharedTooltipTrigger>
      <MenuPopup
        ref={popupRef}
        side="top"
        align="end"
        className="max-w-72"
        data-model-picker-option-menu
        {...composerFloatingLayerProps}
        onBlur={(event) => {
          // Base UI skips focus-out dismissal when a shortcut moves focus programmatically.
          const container = event.currentTarget.parentElement ?? event.currentTarget;
          if (
            event.relatedTarget instanceof Node &&
            !container.contains(event.relatedTarget) &&
            !triggerRef.current?.contains(event.relatedTarget)
          ) {
            setOpen(false);
          }
        }}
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
                  <span dir="auto" className="truncate">
                    {choice.label}
                  </span>
                  {choice.description ? (
                    <span dir="auto" className="line-clamp-2 text-muted-foreground text-xs">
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

/**
 * Reasoning levels as stops on one track: click, drag or use the arrow keys. Steps snap without
 * motion, since this control changes many times a day.
 */
function EffortSlider(props: { descriptor: SelectDescriptor; traits: TraitsSelection }) {
  const gt = useGT();
  const { descriptor, traits } = props;
  const stopsRef = useRef<HTMLDivElement>(null);
  const choices = selectableProviderOptionChoices(descriptor);
  const value = traits.selectValue(descriptor);
  const found = choices.findIndex((choice) => choice.id === value);
  const last = choices.length - 1;
  // An "Ultrathink:" prompt prefix selects a level above the listed ones.
  const offList = found < 0;
  const index = offList ? last + 1 : found;
  const current = choices[found];
  const currentLabel =
    current?.label ??
    descriptor.options.find((option) => option.id === value)?.label ??
    traits.currentLabel(descriptor) ??
    value;
  const ratio = last > 0 ? Math.min(index, last) / last : 0;
  const pick = (next: number) => {
    // Above the listed levels, only a step down or an explicit level leaves Ultrathink.
    if (offList && next >= index) return;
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
    return Math.min(last, Math.max(0, Math.round(((clientX - rect.left) / rect.width) * last)));
  };
  if (choices.length === 0) return null;
  const detail = [
    currentLabel,
    current?.isDefault ? gt({ context: "marks the default option" })`Default` : null,
    current?.description,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex grow basis-40 items-center gap-3">
      {/* Every label shares one cell, so the track keeps its width as the level changes. */}
      <span aria-hidden="true" className="grid min-w-0 max-w-28 shrink-0 text-sm">
        {choices.map((choice) => (
          <span
            key={choice.id}
            className={cn("col-start-1 row-start-1 truncate", choice !== current && "invisible")}
          >
            {choice.label}
          </span>
        ))}
        {offList ? <span className="col-start-1 row-start-1 truncate">{currentLabel}</span> : null}
      </span>
      <SharedTooltipTrigger
        render={
          <div
            role="slider"
            tabIndex={0}
            aria-label={descriptor.label}
            aria-valuemin={0}
            aria-valuemax={offList ? index : last}
            aria-valuenow={index}
            aria-valuetext={detail}
            data-effort-level={currentLabel}
            data-effort-row
            className="group/effort relative h-6 min-w-20 flex-1 cursor-pointer touch-none outline-none pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-1/2 pointer-coarse:after:min-h-11 pointer-coarse:after:-translate-y-1/2"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              pick(indexAt(event.clientX));
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                pick(indexAt(event.clientX));
              }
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
                        ? offList
                          ? index
                          : last
                        : event.key.length === 1 && event.key.trim() !== ""
                          ? (nextIndexByLetter(event.key) ??
                            nextIndexByLetter(surfaceShortcutKey(event.nativeEvent) ?? event.key))
                          : null;
              if (step === null || event.altKey || event.ctrlKey || event.metaKey) return;
              event.preventDefault();
              event.stopPropagation();
              pick(step);
            }}
          />
        }
        label={detail}
        side="top"
        className="max-w-56"
      >
        <div
          className={cn(
            "absolute inset-x-0 top-1/2 h-4 -translate-y-1/2 rounded-full bg-input forced-colors:border",
            // The thumb carries focus; without one, the track shows it.
            offList &&
              "group-focus-visible/effort:ring-2 group-focus-visible/effort:ring-ring group-focus-visible/effort:ring-inset forced-colors:group-focus-visible/effort:outline-2 forced-colors:group-focus-visible/effort:outline-dashed forced-colors:group-focus-visible/effort:-outline-offset-2",
          )}
        >
          <div
            className={cn(
              "absolute inset-y-0 left-0 rounded-full bg-foreground/40",
              offList && "invisible",
            )}
            style={{ width: `calc(var(--spacing) * 6 + (100% - var(--spacing) * 6) * ${ratio})` }}
          />
          <div ref={stopsRef} className="absolute inset-y-0 inset-x-3">
            {choices.map((choice, stop) => (
              <span
                key={choice.id}
                className={cn(
                  "absolute top-1/2 -translate-1/2 rounded-full",
                  choice.isDefault ? "size-1.5" : "size-1",
                  stop <= index && !offList ? "bg-background" : "bg-muted-foreground/60",
                )}
                style={{ left: `${last > 0 ? (stop / last) * 100 : 0}%` }}
              />
            ))}
          </div>
        </div>
        <span
          className={cn(
            "absolute top-0 size-6 rounded-full border-2 border-foreground/60 bg-popover shadow-sm group-focus-visible/effort:ring-2 group-focus-visible/effort:ring-ring group-focus-visible/effort:ring-inset forced-colors:group-focus-visible/effort:outline-2 forced-colors:group-focus-visible/effort:outline-dashed forced-colors:group-focus-visible/effort:-outline-offset-2",
            offList && "invisible",
          )}
          style={{ left: `calc((100% - var(--spacing) * 6) * ${ratio})` }}
        />
      </SharedTooltipTrigger>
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
      ) : null}
      {effort?.kind === "boolean" ? (
        <FooterToggle descriptor={effort.descriptor} traits={traits} effortLevel />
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
      {ultracodeToggle ? (
        <FooterToggle
          descriptor={ultracodeToggle}
          traits={traits}
          icon={<WorkflowIcon aria-hidden="true" />}
        />
      ) : null}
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
              <Button
                ref={triggerRef}
                variant="chip"
                size="compact"
                data-composer-permissions-trigger
                aria-label={label}
              />
            }
          />
        }
        label={label}
        side="top"
      >
        <CurrentIcon aria-hidden="true" />
        <ChevronUpIcon aria-hidden="true" />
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
      className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-t border-border/70 px-3 py-2 pointer-coarse:gap-y-4.5"
    >
      {props.traits ? <FooterControls traits={props.traits} /> : null}
      {/* Pinned to the trailing edge, also when the footer wraps. */}
      <div className="ms-auto flex">
        <PermissionsMenu
          runtimeMode={props.runtimeMode}
          options={props.runtimeModeOptions}
          onChange={props.onRuntimeModeChange}
        />
      </div>
    </div>
  );
}
