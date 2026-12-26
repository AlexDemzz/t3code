import { Toolbar } from "@base-ui/react/toolbar";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { memo, type ReactElement, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { msg, T, useMessages } from "gt-react";
import { PlusIcon, StarIcon } from "lucide-react";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import type { MessageResolver } from "../../i18n/messages";
import {
  isProviderInstancePickerReady,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";

function describeUnavailableInstance(
  entry: ProviderInstanceEntry,
  resolve: MessageResolver,
): string {
  const label = entry.displayName;
  // An unavailable instance (a driver this build lacks or the policy leaves out) says why instead.
  if ((!entry.enabled && entry.isAvailable) || entry.status === "disabled") {
    return resolve(msg`${{ label }}: Disabled in settings.`);
  }
  if (entry.status === "ready" && entry.isAvailable) {
    return label;
  }
  const message = entry.snapshot.message?.trim();
  if (message) {
    return resolve(
      entry.status === "error"
        ? msg`${{ label }}: Unavailable. ${{ message }}`
        : entry.status === "warning"
          ? msg`${{ label }}: Limited. ${{ message }}`
          : msg`${{ label }}: Not ready. ${{ message }}`,
    );
  }
  return resolve(
    entry.status === "error"
      ? msg`${{ label }}: Unavailable.`
      : entry.status === "warning"
        ? msg`${{ label }}: Limited.`
        : msg`${{ label }}: Not ready.`,
  );
}

const TAB_TOOLTIP_SIDE = "bottom" as const;
const TAB_TOOLTIP_SIDE_OFFSET = 6;
// The selected tab carries the underline; its label only steps up from muted to full contrast.
const TAB_CLASS_NAME =
  "relative flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground outline-none transition-[color,scale] duration-150 ease-out-strong hover:text-foreground active:scale-[0.97] aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100";

type IndicatorBox = { left: number; width: number; animate: boolean };

function TabWithTooltip(props: { tooltip: ReactNode; trigger: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={props.trigger} />
      <TooltipPopup side={TAB_TOOLTIP_SIDE} sideOffset={TAB_TOOLTIP_SIDE_OFFSET} align="center">
        {props.tooltip}
      </TooltipPopup>
    </Tooltip>
  );
}

const ModelPickerProviderTab = memo(function ModelPickerProviderTab(props: {
  entry: ProviderInstanceEntry;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  badgeText: string | undefined;
  selected: boolean;
  disabledInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  selectableUnavailableInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  getDisabledInstanceTooltip: ((entry: ProviderInstanceEntry) => string) | undefined;
  messageResolver: MessageResolver;
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
}) {
  const isUnavailable = !isProviderInstancePickerReady(props.entry);
  const isContextDisabled = props.disabledInstanceIds?.has(props.entry.instanceId) ?? false;
  const unavailableSelectionIsReachable =
    props.selectableUnavailableInstanceIds?.has(props.entry.instanceId) ?? false;
  const isDisabled = (isUnavailable && !unavailableSelectionIsReachable) || isContextDisabled;
  const showInstanceBadge = shouldShowInstanceBadge(props.entry, props.instanceEntries);
  const reason = isUnavailable
    ? describeUnavailableInstance(props.entry, props.messageResolver)
    : isContextDisabled
      ? (props.getDisabledInstanceTooltip?.(props.entry) ?? null)
      : null;

  const button = (
    <Toolbar.Button
      className={cn(
        TAB_CLASS_NAME,
        isDisabled && "cursor-not-allowed opacity-50 hover:text-muted-foreground active:scale-100",
      )}
      data-provider-accent-color={props.entry.accentColor}
      onClick={() => !isDisabled && props.onSelectInstance(props.entry.instanceId)}
      disabled={isDisabled}
      focusableWhenDisabled={!isDisabled}
      aria-pressed={props.selected}
      type="button"
      aria-label={reason ?? props.entry.displayName}
    >
      <ProviderInstanceIcon
        driverKind={props.entry.driverKind}
        displayName={props.entry.displayName}
        accentColor={props.entry.accentColor}
        acpRegistryAgentId={props.entry.acpRegistryAgentId}
        acpRegistryIconUrl={props.entry.acpRegistryIconUrl}
        showBadge={showInstanceBadge}
        badgeText={props.badgeText}
        className="h-4"
        size="compact"
        iconClassName="size-4"
        indicatorBackground="var(--popover)"
      />
      <span className="max-w-32 truncate">{props.entry.displayName}</span>
    </Toolbar.Button>
  );

  return (
    <div className="relative flex shrink-0" data-model-picker-provider={props.entry.instanceId}>
      {reason ? (
        <TabWithTooltip
          tooltip={reason}
          trigger={isDisabled ? <span className="relative flex">{button}</span> : button}
        />
      ) : (
        button
      )}
    </div>
  );
});

/**
 * Providers as labeled tabs across the top of the picker. The selected tab sits on a sliding
 * underline that moves by transform only.
 */
export const ModelPickerTabs = memo(function ModelPickerTabs(props: {
  selectedInstanceId: ProviderInstanceId | "favorites";
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  onFocusSearch: () => void;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  /** Resolved over the picker's full instance list, so the tabs match the rows and trigger. */
  badgeTextByInstanceId: ReadonlyMap<ProviderInstanceId, string>;
  showFavorites?: boolean;
  disabledInstanceIds?: ReadonlySet<ProviderInstanceId>;
  selectableUnavailableInstanceIds?: ReadonlySet<ProviderInstanceId>;
  getDisabledInstanceTooltip?: (entry: ProviderInstanceEntry) => string;
  /** Pins an Add provider action after the scrolling tabs. */
  onAddProvider?: () => void;
}) {
  const m = useMessages();
  const showFavorites = props.showFavorites ?? true;
  const tabsContentRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<IndicatorBox | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the selected tab's DOM box to place the underline
  useLayoutEffect(() => {
    const content = tabsContentRef.current;
    if (!content) {
      return;
    }
    const measure = () => {
      const selectedItem = Array.from(
        content.querySelectorAll<HTMLElement>("[data-model-picker-provider]"),
      ).find((item) => item.dataset.modelPickerProvider === props.selectedInstanceId);
      if (!selectedItem) {
        setIndicator(null);
        return;
      }
      selectedItem.scrollIntoView({ block: "nearest", inline: "nearest" });
      const left = selectedItem.offsetLeft;
      const width = selectedItem.offsetWidth;
      // The first placement snaps; only later moves between tabs slide.
      setIndicator((previous) => ({ left, width, animate: previous !== null }));
    };
    measure();
    // Tabs added, removed or relabeled change the strip's width, so the underline re-measures.
    return observeResize(content, measure);
  }, [props.selectedInstanceId]);

  return (
    <Toolbar.Root
      className="flex shrink-0 items-stretch border-b border-border/70 ps-1"
      data-model-picker-sidebar="true"
      aria-label={m(msg("Providers"))}
      orientation="horizontal"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === "ArrowDown") {
          event.preventDefault();
          props.onFocusSearch();
        }
      }}
    >
      <div className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div ref={tabsContentRef} className="relative flex w-max items-center gap-0.5 py-1">
          {indicator ? (
            <div
              aria-hidden="true"
              data-model-picker-selected-indicator="true"
              className={cn(
                "pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left rounded-full bg-foreground forced-colors:bg-[Highlight]",
                indicator.animate &&
                  "transition-transform duration-200 ease-out-strong motion-reduce:transition-none",
              )}
              style={{
                transform: `translateX(${indicator.left + 8}px) scaleX(${Math.max(0, indicator.width - 16)})`,
              }}
            />
          ) : null}
          {showFavorites ? (
            <div className="relative flex shrink-0" data-model-picker-provider="favorites">
              <Toolbar.Button
                className={TAB_CLASS_NAME}
                onClick={() => props.onSelectInstance("favorites")}
                type="button"
                aria-pressed={props.selectedInstanceId === "favorites"}
              >
                <StarIcon className="size-4 shrink-0 fill-current" aria-hidden />
                <T>Favorites</T>
              </Toolbar.Button>
            </div>
          ) : null}
          {props.instanceEntries.map((entry) => (
            <ModelPickerProviderTab
              key={entry.instanceId}
              entry={entry}
              instanceEntries={props.instanceEntries}
              badgeText={props.badgeTextByInstanceId.get(entry.instanceId)}
              selected={props.selectedInstanceId === entry.instanceId}
              disabledInstanceIds={props.disabledInstanceIds}
              selectableUnavailableInstanceIds={props.selectableUnavailableInstanceIds}
              getDisabledInstanceTooltip={props.getDisabledInstanceTooltip}
              messageResolver={m}
              onSelectInstance={props.onSelectInstance}
            />
          ))}
        </div>
      </div>
      {props.onAddProvider ? (
        <div className="flex shrink-0 items-center px-1">
          <TabWithTooltip
            tooltip={<T>Add provider</T>}
            trigger={
              <Toolbar.Button
                className={cn(TAB_CLASS_NAME, "size-9 justify-center px-0")}
                onClick={props.onAddProvider}
                type="button"
                aria-label={m(msg("Add provider"))}
              >
                <PlusIcon className="size-4 shrink-0" aria-hidden />
              </Toolbar.Button>
            }
          />
        </div>
      ) : null}
    </Toolbar.Root>
  );
});
