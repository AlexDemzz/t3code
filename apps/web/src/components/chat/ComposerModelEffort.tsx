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

/** Service tiers, Claude's Fast mode, and Ultracode trail the footer, after the other options. */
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

/** The model's reasoning control sits beside the search; other options, such as a session mode, stay in the footer. */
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
 * Reasoning levels as one row of segments beside the search: click, or move with the arrow keys.
 * Segments snap without motion, since this control changes many times a day.
 */
function EffortSegments(props: { descriptor: SelectDescriptor; traits: TraitsSelection }) {
  const gt = useGT();
  const { descriptor, traits } = props;
  const segmentRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const choices = selectableProviderOptionChoices(descriptor);
  const value = traits.selectValue(descriptor);
  const found = choices.findIndex((choice) => choice.id === value);
  const last = choices.length - 1;
  // An "Ultrathink:" prompt prefix selects a level above the listed ones; it trails as its own segment.
  const offList = found < 0;
  const index = offList ? last + 1 : found;
  const offListLabel =
    descriptor.options.find((option) => option.id === value)?.label ??
    traits.currentLabel(descriptor) ??
    value;
  const pick = (next: number) => {
    // Above the listed levels, only a step down or an explicit level leaves Ultrathink.
    if (offList && next >= index) return;
    const target = Math.min(last, Math.max(0, next));
    const choice = choices[target];
    if (!choice) return;
    if (choice.id !== value) traits.changeSelect(descriptor, choice.id);
    segmentRefs.current[target]?.focus();
  };
  // A typed letter jumps to the next level that starts with it.
  const nextIndexByLetter = (letter: string) => {
    const order = [...choices.keys()].map((offset) => (index + 1 + offset) % choices.length);
    return (
      order.find((stop) => choices[stop]!.label.toLowerCase().startsWith(letter.toLowerCase())) ??
      null
    );
  };
  if (choices.length === 0) return null;
  const segmentClassName =
    "relative flex h-full min-w-0 cursor-pointer items-center rounded-sm px-2 text-xs text-muted-foreground outline-none transition-[color,scale] duration-150 ease-out-strong hover:text-foreground active:scale-[0.97] aria-checked:bg-input aria-checked:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring forced-colors:aria-checked:outline-2 motion-reduce:transition-none motion-reduce:active:scale-100";
  return (
    <div
      role="radiogroup"
      aria-label={descriptor.label}
      className="flex h-7 shrink-0 items-stretch gap-px rounded-(--control-radius) border border-input p-0.5"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step =
          event.key === "ArrowRight"
            ? index + 1
            : event.key === "ArrowLeft"
              ? // The first level hands ArrowLeft back to the search field.
                index === 0
                ? null
                : index - 1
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
        if (step === null) return;
        event.preventDefault();
        event.stopPropagation();
        pick(step);
      }}
    >
      {choices.map((choice, stop) => {
        const checked = stop === index;
        const detail = [
          choice.label,
          choice.isDefault ? gt({ context: "marks the default option" })`Default` : null,
          choice.description,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <SharedTooltipTrigger
            key={choice.id}
            render={
              <button
                ref={(element) => {
                  segmentRefs.current[stop] = element;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked || (offList && stop === last) ? 0 : -1}
                data-effort-level={choice.label}
                data-effort-row
                className={segmentClassName}
                onClick={() => pick(stop)}
              />
            }
            label={detail}
            side="bottom"
            className="max-w-56"
          >
            <span className="max-w-20 truncate">{choice.label}</span>
          </SharedTooltipTrigger>
        );
      })}
      {offList ? (
        <span
          role="radio"
          aria-checked="true"
          aria-disabled="true"
          className={cn(segmentClassName, "cursor-default bg-input text-foreground")}
        >
          <span className="max-w-24 truncate">{offListLabel}</span>
        </span>
      ) : null}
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
  const { others } = columnControls(traits.selectDescriptors, traits.booleanDescriptors);
  return (
    <>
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

function PickerEffortControl(props: { traits: TraitsSelectionInput }) {
  const messages = useMessages();
  const traits = useTraitsSelection(props.traits);
  if (traits.modelIsUnavailable) return null;
  const { effort } = columnControls(traits.selectDescriptors, traits.booleanDescriptors);
  if (!effort) return null;
  if (effort.kind === "boolean") {
    return <FooterToggle descriptor={effort.descriptor} traits={traits} effortLevel />;
  }
  // Ultrathink in the prompt sets the level, so the segments give way to a chip that says so.
  const locked =
    effort.descriptor.id === traits.primarySelectDescriptor?.id && traits.ultrathinkInBodyText;
  if (locked) {
    return (
      <SharedTooltipTrigger
        render={
          <span
            tabIndex={0}
            data-effort-row
            className="flex h-7 items-center rounded-(--control-radius) border border-input px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
        label={messages(ULTRATHINK_IN_BODY_NOTE)}
        side="bottom"
        className="max-w-56"
      >
        {traits.currentLabel(effort.descriptor) ?? effort.descriptor.label}
      </SharedTooltipTrigger>
    );
  }
  return <EffortSegments descriptor={effort.descriptor} traits={traits} />;
}

/** The model's reasoning levels, set beside the picker's search. */
export function ComposerPickerEffort(props: { traits: TraitsSelectionInput | null }) {
  if (!props.traits) return null;
  return (
    <div data-model-picker-effort className="flex shrink-0 items-center">
      <PickerEffortControl traits={props.traits} />
    </div>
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

/** The model picker's footer: options such as a session mode, then speed, workflow and permissions. */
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
