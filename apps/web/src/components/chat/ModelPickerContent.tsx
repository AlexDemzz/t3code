import { T, msg, useGT, useLocale, useMessages, plural, part } from "gt-react";
import { useLegendListRef } from "~/hooks/useLegendListRef";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type ResolvedKeybindingsConfig,
  MODEL_PICKER_JUMP_KEYBINDING_COMMANDS,
} from "@t3tools/contracts/keybindings";
import { ANTIGRAVITY_DEFAULT_MODEL } from "@t3tools/contracts/model";
import type { ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { resolveSelectableModel } from "@t3tools/shared/model";
import { useAtomValue } from "@effect/atom-react";
import {
  formatProviderUpdateRequiredNotice,
  providerUpdateChannelLags,
} from "@t3tools/client-runtime/providerUpdateRequiredModels";
import { groupModelsBySubProvider } from "@t3tools/client-runtime/providerSubProviders";
import { useNavigate } from "@tanstack/react-router";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import {
  memo,
  useState,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { ChevronRightIcon, PlusIcon, StarIcon } from "lucide-react";
import { ModelListRow } from "./ModelListRow";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { useProviderWorkspaceSnapshotRefresh } from "./useProviderWorkspaceSnapshotRefresh";
import { getProviderStatusMessage, hasProviderSetup } from "./ProviderStatusBanner";
import {
  modelPickerLegacySectionKey,
  modelPickerModelKey,
  modelPickerSubProviderSectionKey,
  parseModelPickerLegacySectionKey,
  parseModelPickerModelKey,
} from "./modelPickerKeys";
import { rankModelPickerSearch } from "@t3tools/client-runtime/model-search";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxSearchInput,
  ComboboxItem,
  ComboboxListVirtualized,
} from "../ui/combobox";
import { ModelEsque } from "./providerIconUtils";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { registerModelPickerContent } from "../../modelPickerVisibility";
import { primaryServerKeybindingsAtom } from "../../state/server";
import {
  modelPickerJumpCommandForIndex,
  modelPickerJumpIndexFromCommand,
  resolveShortcutCommand,
  shortcutLabelForCommand,
} from "../../keybindings";
import {
  useEnvironmentModelPreferences,
  useToggleEnvironmentModelFavorite,
} from "~/hooks/useSettings";
import { announce } from "~/lib/announce";
import { cn } from "~/lib/utils";
import { getVirtualizedScrollFadeClassName } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { Button, InlineButton } from "../ui/button";
import { Badge } from "../ui/badge";
import {
  isProviderInstancePickerReady,
  isProviderInstancePickerVisible,
  resolveProviderInstanceInitials,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { providerModelKey, sortProviderModelItems } from "@t3tools/client-runtime/model-ordering";
import { hasRuntimeModelCatalog } from "../../providerModels";

type ModelPickerItem = {
  slug: string;
  name: string;
  shortName?: string;
  subProvider?: string;
  badge?: "new";
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  instanceDisplayName: string;
  instanceAccentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  continuationGroupKey?: string | undefined;
  isLegacy?: boolean | undefined;
  notice?: string;
  isUnavailable?: boolean | undefined;
};

export function resolveModelPickerSelectedModel(input: {
  driverKind: ProviderDriverKind | undefined;
  model: string;
  options: ReadonlyArray<ModelEsque>;
}) {
  if (input.driverKind === "antigravity" && input.model === ANTIGRAVITY_DEFAULT_MODEL) {
    const availableModels = input.options.filter(
      (option) => option.slug !== ANTIGRAVITY_DEFAULT_MODEL && !option.isUnavailable,
    );
    return (
      availableModels.find((option) => option.aliases?.includes(ANTIGRAVITY_DEFAULT_MODEL)) ??
      availableModels.find((option) => option.isDefault)
    );
  }
  return input.options.find((option) => option.slug === input.model);
}

function shouldIncludeModelPickerOption(input: {
  readonly entry: ProviderInstanceEntry;
  readonly option: ModelEsque;
  readonly activeInstanceId: ProviderInstanceId;
  readonly activeModel: string;
}): boolean {
  if (input.entry.driverKind === "antigravity" && input.option.slug === ANTIGRAVITY_DEFAULT_MODEL) {
    return false;
  }
  if (isProviderInstancePickerReady(input.entry)) return true;
  return (
    input.entry.enabled &&
    hasRuntimeModelCatalog(input.entry.driverKind) &&
    input.entry.instanceId === input.activeInstanceId &&
    input.option.slug === input.activeModel &&
    input.option.isUnavailable === true
  );
}

function shouldOfferModelPickerSetup(
  entry: ProviderInstanceEntry,
  options: ReadonlyArray<ModelEsque>,
): boolean {
  return (
    entry.enabled &&
    entry.status !== "disabled" &&
    hasProviderSetup(entry.snapshot) &&
    (!isProviderInstancePickerReady(entry) ||
      !entry.installed ||
      entry.snapshot.auth.status === "unauthenticated" ||
      !options.some((option) => !option.isUnavailable))
  );
}

const EMPTY_MODEL_JUMP_LABELS = new Map<string, string>();
const MODEL_LIST_ESTIMATED_ITEM_SIZE = 32;
// Rendered heights in `--spacing` units. Chrome is the search row and list padding, plus a 1px border.
const ROW_UNITS = 8;
const ROW_SEPARATOR_UNITS = 0.5;
const LIST_CHROME_UNITS = 14;
const GROUP_HEADER_KEY_PREFIX = "group-header:";

type ModelPickerGroupId = ProviderInstanceId | "favorites";

type ModelPickerGroup = {
  id: ModelPickerGroupId;
  entry: ProviderInstanceEntry | undefined;
  /** Combobox keys in list order: models, then backend or older-model toggles. */
  itemKeys: string[];
  models: ModelPickerItem[];
};

const modelPickerGroupHeaderKey = (groupId: ModelPickerGroupId) =>
  `${GROUP_HEADER_KEY_PREFIX}${groupId}`;

function ModelListSeparator() {
  return <div className="h-0.5" />;
}

function modelJumpLabelsByKey(
  modelKeys: ReadonlyArray<string>,
  keybindings: ResolvedKeybindingsConfig,
  terminalOpen: boolean,
): ReadonlyMap<string, string> {
  const shortcutLabelOptions = {
    platform: navigator.platform,
    context: { terminalFocus: false, terminalOpen, modelPickerOpen: true },
  };
  const mapping = new Map<string, string>();
  for (const [index, modelKey] of modelKeys.entries()) {
    const command = modelPickerJumpCommandForIndex(index);
    const label = command && shortcutLabelForCommand(keybindings, command, shortcutLabelOptions);
    if (label) {
      mapping.set(modelKey, label);
    }
  }
  return mapping.size > 0 ? mapping : EMPTY_MODEL_JUMP_LABELS;
}

function ModelPickerProviderNotices({
  setupEntries,
  updateRequiredNotices,
  emptyLabel,
  onRequestClose,
  onOpenProviderSetup,
}: {
  setupEntries: ReadonlyArray<ProviderInstanceEntry>;
  emptyLabel: string;
  updateRequiredNotices: ReadonlyArray<{
    instanceId: ProviderInstanceId;
    notice: string;
    canUpdateInSettings: boolean;
  }>;
  onRequestClose: (() => void) | undefined;
  onOpenProviderSetup: ((instanceId: ProviderInstanceId) => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  return (
    <>
      {setupEntries.length > 0 ? (
        <div className="max-h-44 shrink-0 overflow-y-auto border-t border-border/70 p-2">
          {setupEntries.map((entry) => (
            <div key={entry.instanceId} className="px-1 py-1.5 text-xs leading-snug">
              <p className="line-clamp-3 text-muted-foreground">
                {getProviderStatusMessage(entry.snapshot, messages)}
              </p>
              <InlineButton
                className="mt-1"
                onClick={() => {
                  onRequestClose?.();
                  onOpenProviderSetup?.(entry.instanceId);
                }}
              >
                {setupEntries.length > 1
                  ? gt`Set up ${{ provider: entry.displayName }}`
                  : gt`Open provider setup`}
              </InlineButton>
            </div>
          ))}
        </div>
      ) : (
        <ComboboxEmpty className="empty:h-0">{emptyLabel}</ComboboxEmpty>
      )}
      {updateRequiredNotices.map(({ instanceId, notice, canUpdateInSettings }) => (
        <p
          key={instanceId}
          className="shrink-0 border-t border-border/70 px-3 py-2 text-xs leading-snug text-muted-foreground"
        >
          {notice}
          {canUpdateInSettings ? (
            <>
              {" "}
              <InlineButton
                onClick={() => {
                  onRequestClose?.();
                  void navigate({ to: "/settings/providers" });
                }}
              >
                <T>Provider settings</T>
              </InlineButton>
            </>
          ) : null}
        </p>
      ))}
    </>
  );
}

function ModelPickerList({
  listRef,
  itemKeys,
  extraData,
  renderItem,
  getItemType,
}: {
  listRef: RefObject<LegendListRef | null>;
  itemKeys: ReadonlyArray<string>;
  extraData: unknown;
  renderItem: (props: { item: string; index: number }) => ReactNode;
  /** Keeps group headers and model rows in separate recycling pools. */
  getItemType: (item: string) => "header" | "row";
}) {
  const gt = useGT();
  const [showTopScrollFade, setShowTopScrollFade] = useState(false);
  const [showBottomScrollFade, setShowBottomScrollFade] = useState(false);
  const updateScrollFades = () => {
    const metrics = listRef.current?.getState();
    if (!metrics) return;
    setShowTopScrollFade(!metrics.isAtStart);
    setShowBottomScrollFade(!metrics.isAtEnd);
  };
  const scrollRef = useLegendListRef(listRef, updateScrollFades);

  return (
    <div
      className={cn(
        "relative min-h-0 overflow-hidden pr-px",
        itemKeys.length > 0 ? "flex-1" : "h-0",
      )}
    >
      <ComboboxListVirtualized aria-label={gt`Models`}>
        <LegendList<string>
          ref={scrollRef}
          data={itemKeys}
          extraData={extraData}
          keyExtractor={(modelKey) => modelKey}
          getItemType={getItemType}
          renderItem={renderItem}
          estimatedItemSize={MODEL_LIST_ESTIMATED_ITEM_SIZE}
          drawDistance={480}
          recycleItems
          contentContainerClassName="pl-2 pr-px"
          ItemSeparatorComponent={ModelListSeparator}
          onLayout={updateScrollFades}
          onScroll={updateScrollFades}
          onReady={updateScrollFades}
          className={cn(
            "scrollbar-gutter-stable h-full overflow-x-hidden overscroll-y-contain py-1.5 [&::-webkit-scrollbar-track]:my-2",
            getVirtualizedScrollFadeClassName({
              top: showTopScrollFade,
              bottom: showBottomScrollFade,
            }),
          )}
        />
      </ComboboxListVirtualized>
    </div>
  );
}

/**
 * Names one group of the list. It is not an option: each row already names its provider for
 * screen readers, so the header is visual only.
 */
function ModelPickerGroupHeader(props: {
  groupId: ModelPickerGroupId;
  entry: ProviderInstanceEntry | undefined;
  label: string;
  first: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      data-model-picker-provider={props.groupId}
      className={cn(
        "flex h-8 items-end gap-2 px-2 pb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground",
        !props.first && "mt-1",
      )}
    >
      {props.entry ? (
        <ProviderInstanceIcon
          driverKind={props.entry.driverKind}
          displayName={props.entry.displayName}
          accentColor={props.entry.accentColor}
          acpRegistryAgentId={props.entry.acpRegistryAgentId}
          acpRegistryIconUrl={props.entry.acpRegistryIconUrl}
          className="size-3.5"
          iconClassName="size-3.5"
          indicatorBackground="var(--popover)"
        />
      ) : (
        <StarIcon className="size-3.5 shrink-0 fill-current" />
      )}
      <span className="min-w-0 truncate">{props.label}</span>
      <span className="mb-1.5 h-px min-w-4 flex-1 self-end bg-border/70" />
    </div>
  );
}

// Capture gives picker shortcuts priority over the composer.
function WindowKeyDownListener({ onKeyDown }: { onKeyDown: (event: KeyboardEvent) => void }) {
  const view = useOwnerWindow();
  const handleKeyDown = useEffectEvent(onKeyDown);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a capture-phase window keydown listener for the picker's lifetime
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKeyDown(event);
    view.addEventListener("keydown", listener, true);
    return () => {
      view.removeEventListener("keydown", listener, true);
    };
  }, [view]);
  return null;
}

export const ModelPickerContent = memo(function ModelPickerContent(props: {
  environmentId: EnvironmentId | null;
  /** Keeps the thread provider's catalog fresh for this directory. */
  workspaceCwd?: string | null;
  activeInstanceId: ProviderInstanceId;
  model: string;
  selectedModels?: ReadonlyArray<{ instanceId: ProviderInstanceId; model: string }>;
  onToggleModel?: (instanceId: ProviderInstanceId, model: string) => void;
  lockedProvider: ProviderDriverKind | null;
  lockedContinuationGroupKey?: string | null;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  keybindings?: ResolvedKeybindingsConfig;
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  terminalOpen: boolean;
  onRequestClose?: () => void;
  onOpenProviderSetup?: (instanceId: ProviderInstanceId) => void;
  getModelDisabledReason?: (instanceId: ProviderInstanceId, model: string) => string | null;
  onInstanceModelChange: (instanceId: ProviderInstanceId, model: string) => void;
  /** The owning popup moves focus here when it opens (its `initialFocus`). */
  searchInputRef: RefObject<HTMLInputElement | null>;
  /** Fills a popup with a footer, which docks under the search row and the list. */
  docked?: boolean;
  /** Right at the end of the search text moves into the popup's effort control. */
  onFocusEffort?: () => void;
  /** Sits beside the search, such as the model's effort levels. */
  searchAccessory?: ReactNode;
  /** Closes the list, inside the popup's fixed height. */
  listFooter?: ReactNode;
  onAddProvider?: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const {
    searchInputRef,
    keybindings: providedKeybindings,
    modelOptionsByInstance,
    instanceEntries,
    getModelDisabledReason,
    onInstanceModelChange,
    onToggleModel,
    onRequestClose,
    onOpenProviderSetup,
  } = props;
  const [searchQuery, setSearchQuery] = useState("");
  const modelListRef = useRef<LegendListRef | null>(null);
  const pickerContentRef = useRef<HTMLDivElement>(null);
  const view = useOwnerWindow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes this picker's mount to global keydown handlers
  useLayoutEffect(() => registerModelPickerContent(view.document), [view]);
  const highlightedModelKeyRef = useRef<string | null>(null);
  const { favorites } = useEnvironmentModelPreferences(props.environmentId);
  const activeEntry = props.instanceEntries.find(
    (entry) => entry.instanceId === props.activeInstanceId,
  );
  const activeModel = resolveModelPickerSelectedModel({
    driverKind: activeEntry?.driverKind,
    model: props.model,
    options: modelOptionsByInstance.get(props.activeInstanceId) ?? [],
  });
  const activeModelSlug =
    activeModel?.slug ?? (props.model === ANTIGRAVITY_DEFAULT_MODEL ? "" : props.model);
  const activeModelKey = activeModelSlug
    ? modelPickerModelKey(props.activeInstanceId, activeModelSlug)
    : null;
  const selectedModelKeys = props.selectedModels?.map((selection) => {
    const entry = instanceEntries.find((entry) => entry.instanceId === selection.instanceId);
    const model = resolveModelPickerSelectedModel({
      driverKind: entry?.driverKind,
      model: selection.model,
      options: modelOptionsByInstance.get(selection.instanceId) ?? [],
    });
    return modelPickerModelKey(selection.instanceId, model?.slug ?? selection.model);
  });
  const selectedModelKeySet = new Set(
    selectedModelKeys ?? (activeModelKey ? [activeModelKey] : []),
  );
  const { scanning: workspaceModelsScanning } = useProviderWorkspaceSnapshotRefresh({
    environmentId: props.environmentId,
    gitCwd: props.workspaceCwd ?? null,
    instanceId: props.activeInstanceId,
  });
  const favoritesSet = new Set(favorites.map((fav) => providerModelKey(fav.provider, fav.model)));
  const [expandedLegacyInstances, setExpandedLegacyInstances] = useState(
    () =>
      new Set<ProviderInstanceId>(
        activeModel?.isLegacy &&
          !favoritesSet.has(providerModelKey(props.activeInstanceId, activeModelSlug))
          ? [props.activeInstanceId]
          : [],
      ),
  );
  // The thread's backend opens expanded, so its models show without a click.
  const [expandedSubProviderKeys, setExpandedSubProviderKeys] = useState(
    () =>
      new Set<string>(
        activeModel?.subProvider
          ? [modelPickerSubProviderSectionKey(props.activeInstanceId, activeModel.subProvider)]
          : [],
      ),
  );
  const serverKeybindings = useAtomValue(primaryServerKeybindingsAtom);
  const keybindings = providedKeybindings ?? serverKeybindings;
  const [searchHeight, setSearchHeight] = useState(0);
  const toggleFavorite = useToggleEnvironmentModelFavorite(props.environmentId);

  const focusSearchInput = () => {
    searchInputRef.current?.focus({ preventScroll: true });
  };

  const toggleLegacySection = (instanceId: ProviderInstanceId) => {
    setExpandedLegacyInstances((expanded) => {
      const next = new Set(expanded);
      if (next.has(instanceId)) {
        next.delete(instanceId);
      } else {
        next.add(instanceId);
      }
      return next;
    });
  };

  const toggleSubProviderSection = (key: string) => {
    setExpandedSubProviderKeys((expanded) => {
      const next = new Set(expanded);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const handleModelSelect = (
    modelSlug: string,
    instanceId: ProviderInstanceId,
    additive = false,
  ): string | null => {
    if (getModelDisabledReason?.(instanceId, modelSlug)) {
      return null;
    }
    const options = modelOptionsByInstance.get(instanceId);
    if (!options) {
      return null;
    }
    const entry = instanceEntries.find((candidate) => candidate.instanceId === instanceId);
    if (!entry) {
      return null;
    }
    const resolvedModel = resolveSelectableModel(entry.driverKind, modelSlug, options);
    if (!resolvedModel) return null;
    if (additive && onToggleModel) {
      onToggleModel(instanceId, resolvedModel);
    } else {
      onInstanceModelChange(instanceId, resolvedModel);
    }
    return resolvedModel;
  };

  const modelJumpShortcutContext = {
    terminalFocus: false,
    terminalOpen: props.terminalOpen,
    modelPickerOpen: true,
  } as const;
  const lockedProvider = props.lockedProvider;
  const lockedContinuationGroupKey = props.lockedContinuationGroupKey;
  const canOpenProviderSetup = onOpenProviderSetup !== undefined;

  const entryByInstanceId = new Map(instanceEntries.map((entry) => [entry.instanceId, entry]));
  const matchesLockedProvider = (
    entry: Pick<ProviderInstanceEntry, "driverKind" | "continuationGroupKey">,
  ): boolean => {
    if (lockedProvider === null) return true;
    if (entry.driverKind !== lockedProvider) return false;
    if (!lockedContinuationGroupKey) return true;
    return entry.continuationGroupKey === lockedContinuationGroupKey;
  };

  const flatModels = (() => {
    const out: ModelPickerItem[] = [];
    const seenKeys = new Set<string>();
    for (const [instanceId, models] of modelOptionsByInstance) {
      const entry = entryByInstanceId.get(instanceId);
      if (!entry) {
        continue;
      }
      for (const model of models) {
        const key = modelPickerModelKey(instanceId, model.slug);
        if (
          seenKeys.has(key) ||
          !shouldIncludeModelPickerOption({
            entry,
            option: model,
            activeInstanceId: props.activeInstanceId,
            activeModel: activeModelSlug,
          })
        ) {
          continue;
        }
        seenKeys.add(key);
        out.push({
          slug: model.slug,
          name: model.name,
          ...(model.shortName ? { shortName: model.shortName } : {}),
          ...(model.subProvider ? { subProvider: model.subProvider } : {}),
          ...(model.badge ? { badge: model.badge } : {}),
          ...(model.isLegacy ? { isLegacy: true } : {}),
          ...(model.notice ? { notice: model.notice } : {}),
          ...(model.isUnavailable ? { isUnavailable: true } : {}),
          instanceId,
          driverKind: entry.driverKind,
          instanceDisplayName: entry.displayName,
          ...(entry.accentColor ? { instanceAccentColor: entry.accentColor } : {}),
          ...(entry.acpRegistryAgentId ? { acpRegistryAgentId: entry.acpRegistryAgentId } : {}),
          ...(entry.acpRegistryIconUrl ? { acpRegistryIconUrl: entry.acpRegistryIconUrl } : {}),
          ...(entry.continuationGroupKey
            ? { continuationGroupKey: entry.continuationGroupKey }
            : {}),
        });
      }
    }
    return out;
  })();

  const subProvidersByInstance = new Map(
    instanceEntries.flatMap((entry) =>
      entry.snapshot.subProviders?.length
        ? [[entry.instanceId, entry.snapshot.subProviders] as const]
        : [],
    ),
  );
  const isSearching = searchQuery.trim().length > 0;
  const instanceOrder = instanceEntries.map((entry) => entry.instanceId);
  const pickableModels = flatModels.filter((model) => matchesLockedProvider(model));
  const keyOf = (model: ModelPickerItem) => modelPickerModelKey(model.instanceId, model.slug);
  const isFavoriteModel = (model: ModelPickerItem) =>
    favoritesSet.has(providerModelKey(model.instanceId, model.slug));

  const subProviderSectionByKey = new Map<
    string,
    {
      key: string;
      name: string;
      unavailableReason: string | undefined;
      models: ReadonlyArray<ModelPickerItem>;
      isExpanded: boolean;
    }
  >();
  const legacySectionByKey = new Map<string, { key: string; count: number; isExpanded: boolean }>();

  /** Lays one provider's models out as its tab did: backends as collapsible headings, older models behind a toggle. */
  const buildProviderGroup = (entry: ProviderInstanceEntry): ModelPickerGroup => {
    const instanceId = entry.instanceId;
    const models = sortProviderModelItems(
      pickableModels.filter((model) => model.instanceId === instanceId && !isFavoriteModel(model)),
      { favoriteModelKeys: favoritesSet, groupFavorites: true, instanceOrder: [] },
    );
    const subProviders = subProvidersByInstance.get(instanceId);
    if (subProviders) {
      const { ungrouped, groups } = groupModelsBySubProvider(
        models,
        subProviders,
        (model) => model.subProvider,
      );
      const visible = [...ungrouped];
      const itemKeys = ungrouped.map(keyOf);
      for (const { subProvider, models: backendModels } of groups) {
        const key = modelPickerSubProviderSectionKey(instanceId, subProvider.name);
        const isExpanded = expandedSubProviderKeys.has(key);
        subProviderSectionByKey.set(key, {
          key,
          name: subProvider.name,
          unavailableReason: subProvider.unavailableReason,
          models: backendModels,
          isExpanded,
        });
        itemKeys.push(key);
        if (isExpanded) {
          visible.push(...backendModels);
          itemKeys.push(...backendModels.map(keyOf));
        }
      }
      return { id: instanceId, entry, itemKeys, models: visible };
    }
    const currentModels = models.filter((model) => !model.isLegacy);
    const legacyModels = models.filter((model) => model.isLegacy);
    if (legacyModels.length === 0) {
      return { id: instanceId, entry, itemKeys: models.map(keyOf), models };
    }
    const key = modelPickerLegacySectionKey(instanceId);
    const isExpanded = expandedLegacyInstances.has(instanceId);
    legacySectionByKey.set(key, { key, count: legacyModels.length, isExpanded });
    const visible = isExpanded ? [...currentModels, ...legacyModels] : currentModels;
    // The toggle trails the group, so expanding it reveals older models above it.
    return { id: instanceId, entry, itemKeys: [...visible.map(keyOf), key], models: visible };
  };

  // Searching ranks every model in one flat list; otherwise favorites lead, then each provider.
  const groups: ReadonlyArray<ModelPickerGroup> = (() => {
    if (isSearching) {
      const ranked = rankModelPickerSearch(pickableModels, searchQuery, (model) => ({
        name: model.name,
        slug: model.slug,
        ...(model.shortName ? { shortName: model.shortName } : {}),
        ...(model.subProvider ? { subProvider: model.subProvider } : {}),
        driverKind: model.driverKind,
        providerDisplayName: model.instanceDisplayName,
        isFavorite: isFavoriteModel(model),
      }));
      return [{ id: "favorites", entry: undefined, itemKeys: ranked.map(keyOf), models: ranked }];
    }
    const favoriteModels = sortProviderModelItems(pickableModels.filter(isFavoriteModel), {
      favoriteModelKeys: favoritesSet,
      groupFavorites: false,
      instanceOrder,
    });
    const providerGroups = instanceEntries
      .filter((entry) => isProviderInstancePickerVisible(entry) && matchesLockedProvider(entry))
      .map(buildProviderGroup)
      .filter((group) => group.itemKeys.length > 0);
    return [
      ...(favoriteModels.length > 0
        ? [
            {
              id: "favorites" as const,
              entry: undefined,
              itemKeys: favoriteModels.map(keyOf),
              models: favoriteModels,
            },
          ]
        : []),
      ...providerGroups,
    ];
  })();
  const showGroupHeaders = !isSearching;
  const groupIdByModelKey = new Map(
    groups.flatMap((group) => group.models.map((model) => [keyOf(model), group.id] as const)),
  );
  const visibleModels = groups.flatMap((group) => group.models);
  // The combobox sees only selectable keys; the list also draws a header above each group.
  const filteredItemKeys = groups.flatMap((group) => group.itemKeys);
  const listKeys = showGroupHeaders
    ? groups.flatMap((group) => [modelPickerGroupHeaderKey(group.id), ...group.itemKeys])
    : filteredItemKeys;
  const comboboxIndexByKey = new Map(filteredItemKeys.map((key, index) => [key, index] as const));
  const listIndexByKey = new Map(listKeys.map((key, index) => [key, index] as const));
  const groupByHeaderKey = new Map(
    showGroupHeaders
      ? groups.map(
          (group, index) => [modelPickerGroupHeaderKey(group.id), { group, index }] as const,
        )
      : [],
  );
  const listUnits =
    listKeys.length * ROW_UNITS + Math.max(0, listKeys.length - 1) * ROW_SEPARATOR_UNITS;

  const providerSetupEntries =
    !isSearching && canOpenProviderSetup
      ? instanceEntries.filter(
          (entry) =>
            matchesLockedProvider(entry) &&
            shouldOfferModelPickerSetup(entry, modelOptionsByInstance.get(entry.instanceId) ?? []),
        )
      : [];

  const updateRequiredNotices = instanceEntries.flatMap((entry) => {
    const notice = matchesLockedProvider(entry)
      ? formatProviderUpdateRequiredNotice(entry.snapshot, searchQuery, messages, locale)
      : null;
    return notice
      ? [
          {
            instanceId: entry.instanceId,
            notice,
            canUpdateInSettings: !providerUpdateChannelLags(entry.snapshot, searchQuery),
          },
        ]
      : [];
  });

  const modelJumpModelKeys = visibleModels
    .filter((model) => !getModelDisabledReason?.(model.instanceId, model.slug))
    .slice(0, MODEL_PICKER_JUMP_KEYBINDING_COMMANDS.length)
    .map(keyOf);
  const allItemKeys = ((): string[] => [
    ...flatModels.map(keyOf),
    ...new Set(
      flatModels
        .filter((model) => model.isLegacy)
        .map((model) => modelPickerLegacySectionKey(model.instanceId)),
    ),
    ...[...subProvidersByInstance].flatMap(([instanceId, subProviders]) =>
      subProviders.map((subProvider) =>
        modelPickerSubProviderSectionKey(instanceId, subProvider.name),
      ),
    ),
  ])();
  const filteredModelByKey = new Map(visibleModels.map((model) => [keyOf(model), model] as const));

  const modelJumpLabelByKey = modelJumpLabelsByKey(
    modelJumpModelKeys,
    keybindings,
    props.terminalOpen,
  );
  const badgedInstanceIds = new Set(
    instanceEntries
      .filter((entry) => shouldShowInstanceBadge(entry, instanceEntries))
      .map((entry) => entry.instanceId),
  );
  const badgeTextByInstanceId = new Map(
    instanceEntries
      .filter((entry) => badgedInstanceIds.has(entry.instanceId))
      .map(
        (entry) =>
          [entry.instanceId, resolveProviderInstanceInitials(entry, instanceEntries)] as const,
      ),
  );
  const modelListExtraData = {
    badgedInstanceIds,
    badgeTextByInstanceId,
    favoritesSet,
    modelJumpLabelByKey,
    activeModelKey,
    selectedModelKeySet,
    comboboxIndexByKey,
  };

  const groupLabel = (group: ModelPickerGroup) =>
    group.entry ? group.entry.displayName : gt`Favorites`;

  /** Provider shortcuts jump between groups, since every provider shares the one list. */
  const jumpToAdjacentGroup = (direction: 1 | -1) => {
    if (!showGroupHeaders || groups.length === 0) return;
    const highlighted = highlightedModelKeyRef.current;
    const highlightedListIndex = highlighted ? (listIndexByKey.get(highlighted) ?? -1) : -1;
    const headerIndices = groups.map(
      (group) => listIndexByKey.get(modelPickerGroupHeaderKey(group.id)) ?? 0,
    );
    const currentGroup = headerIndices.findLastIndex((index) => index <= highlightedListIndex);
    const nextGroup =
      currentGroup < 0
        ? direction === 1
          ? 0
          : groups.length - 1
        : (currentGroup + direction + groups.length) % groups.length;
    const target = groups[nextGroup]!;
    void modelListRef.current?.scrollToIndex({
      index: headerIndices[nextGroup]!,
      animated: false,
      viewPosition: 0,
    });
    announce(groupLabel(target), "model-picker");
  };

  const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.keyCode === 229 ||
      isCommandPaletteOpen(view)
    ) {
      return;
    }

    const command = resolveShortcutCommand(event, keybindings, {
      platform: navigator.platform,
      context: modelJumpShortcutContext,
    });
    if (command === "modelPicker.previousProvider" || command === "modelPicker.nextProvider") {
      event.preventDefault();
      event.stopPropagation();
      setSearchQuery("");
      jumpToAdjacentGroup(command === "modelPicker.nextProvider" ? 1 : -1);
      return;
    }
    const jumpIndex = modelPickerJumpIndexFromCommand(command ?? "");
    if (jumpIndex === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    const targetModelKey = modelJumpModelKeys[jumpIndex];
    if (!targetModelKey) {
      return;
    }
    const model = parseModelPickerModelKey(targetModelKey);
    if (!model) {
      return;
    }
    const selectedSlug = handleModelSelect(model.slug, model.instanceId);
    if (selectedSlug === null) return;
    const name = flatModels.find(
      (item) => item.slug === selectedSlug && item.instanceId === model.instanceId,
    )?.name;
    announce(gt`Model: ${{ name: name ?? selectedSlug }}`, "model-picker");
  };

  const searchInput = (
    <ComboboxSearchInput
      flush
      divider={false}
      ref={searchInputRef}
      placeholder={gt`Search models...`}
      value={searchQuery}
      onChange={(e) => {
        if (!isSearching) setSearchHeight(pickerContentRef.current?.offsetHeight ?? 0);
        setSearchQuery(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) {
          (e as typeof e & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
          e.stopPropagation();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onRequestClose?.();
          return;
        }
        if (
          props.onFocusEffort &&
          e.key === "ArrowRight" &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey &&
          e.currentTarget.selectionStart === searchQuery.length
        ) {
          e.preventDefault();
          e.stopPropagation();
          // The effort levels belong to the selected model, so a highlighted model is picked
          // first; the owning popup then moves focus to that model's levels.
          const highlighted = highlightedModelKeyRef.current
            ? parseModelPickerModelKey(highlightedModelKeyRef.current)
            : null;
          const pickedNew =
            highlighted !== null &&
            highlightedModelKeyRef.current !== activeModelKey &&
            handleModelSelect(highlighted.slug, highlighted.instanceId) !== null;
          if (!pickedNew) props.onFocusEffort();
          return;
        }
        if (e.key === "Enter" && highlightedModelKeyRef.current) {
          (e as typeof e & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
          e.preventDefault();
          e.stopPropagation();
          const legacyInstanceId = parseModelPickerLegacySectionKey(highlightedModelKeyRef.current);
          if (legacyInstanceId) {
            toggleLegacySection(legacyInstanceId);
            return;
          }
          if (subProviderSectionByKey.has(highlightedModelKeyRef.current)) {
            toggleSubProviderSection(highlightedModelKeyRef.current);
            return;
          }
          const model = parseModelPickerModelKey(highlightedModelKeyRef.current);
          if (model) {
            handleModelSelect(model.slug, model.instanceId, e.shiftKey);
          }
          return;
        }
        e.stopPropagation();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    />
  );

  const renderListItem = (modelKey: string, index: number) => {
    const header = groupByHeaderKey.get(modelKey);
    if (header) {
      return (
        <ModelPickerGroupHeader
          groupId={header.group.id}
          entry={header.group.entry}
          label={groupLabel(header.group)}
          first={header.index === 0}
        />
      );
    }
    const legacySection = legacySectionByKey.get(modelKey);
    if (legacySection) {
      return (
        <ComboboxItem
          hideIndicator
          index={index}
          value={modelKey}
          aria-expanded={legacySection.isExpanded}
          className="group w-full cursor-pointer"
        >
          <span className="min-w-0 flex-1 text-sm leading-snug text-muted-foreground group-hover:text-foreground group-data-highlighted:text-foreground">
            {legacySection.isExpanded
              ? gt({ context: "collapses the list of older models" })`Fewer models`
              : gt({
                  context: "expands the list of older models",
                })`More models (${{ count: legacySection.count }})`}
          </span>
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out-strong motion-reduce:transition-none",
              legacySection.isExpanded && "rotate-90",
            )}
          />
        </ComboboxItem>
      );
    }
    const subProviderSection = subProviderSectionByKey.get(modelKey);
    if (subProviderSection) {
      const unavailable = subProviderSection.unavailableReason !== undefined;
      return (
        <ComboboxItem
          hideIndicator
          index={index}
          value={modelKey}
          disabled={unavailable}
          aria-expanded={unavailable ? undefined : subProviderSection.isExpanded}
          className="group w-full cursor-pointer"
        >
          <div className="min-w-0 flex-1 text-left">
            <div className="flex min-w-0 items-center gap-2">
              <div className="min-w-0 truncate text-sm font-normal leading-snug">
                {subProviderSection.name}
              </div>
              {unavailable ? (
                <Badge variant="outline" size="sm">
                  {gt({ context: "backend cannot be used right now" })`Unavailable`}
                </Badge>
              ) : null}
            </div>
            <div className="mt-1 text-xs font-normal leading-snug text-muted-foreground">
              {subProviderSection.unavailableReason ??
                gt`${plural(
                  { count: subProviderSection.models.length },
                  {
                    one: part`${{ count: subProviderSection.models.length }} model`,
                    other: part`${{ count: subProviderSection.models.length }} models`,
                  },
                )}`}
            </div>
          </div>
          {unavailable ? null : (
            <ChevronRightIcon
              className={cn(
                "size-4 shrink-0 transition-transform duration-150 ease-out-strong motion-reduce:transition-none",
                subProviderSection.isExpanded && "rotate-90",
              )}
            />
          )}
        </ComboboxItem>
      );
    }
    const model = filteredModelByKey.get(modelKey);
    if (!model) {
      return null;
    }
    const disabledReason = getModelDisabledReason?.(model.instanceId, model.slug) ?? null;
    const inFavorites = groupIdByModelKey.get(modelKey) === "favorites";
    return (
      <ModelListRow
        key={modelKey}
        index={index}
        slug={model.slug}
        name={model.name}
        subProvider={model.subProvider}
        instanceId={model.instanceId}
        driverKind={model.driverKind}
        providerDisplayName={model.instanceDisplayName}
        providerAccentColor={model.instanceAccentColor}
        acpRegistryAgentId={model.acpRegistryAgentId}
        acpRegistryIconUrl={model.acpRegistryIconUrl}
        isFavorite={isFavoriteModel(model)}
        isSelected={
          selectedModelKeys !== undefined
            ? selectedModelKeySet.has(modelKey)
            : modelKey === activeModelKey
        }
        favoriteStarOnHover={inFavorites && !isSearching}
        showInstanceBadge={badgedInstanceIds.has(model.instanceId)}
        providerBadgeText={badgeTextByInstanceId.get(model.instanceId)}
        showNewBadge={model.badge === "new"}
        unavailable={model.isUnavailable === true}
        notice={model.notice}
        jumpLabel={modelJumpLabelByKey.get(modelKey) ?? null}
        plain
        // A provider group names its provider in the header; mixed lists need the logo.
        showProviderIcon={isSearching || inFavorites}
        disabledReason={disabledReason}
        onToggleFavorite={toggleFavorite}
      />
    );
  };

  return (
    <TooltipProvider>
      <WindowKeyDownListener onKeyDown={onWindowKeyDown} />
      <div
        ref={pickerContentRef}
        className={cn(
          "relative flex flex-col overflow-hidden",
          props.docked ? "min-w-0 flex-1" : "w-screen max-w-90 max-h-86.5 bg-muted/40",
        )}
        // Docked, the popup sets the height; a minimum here would overflow short windows.
        style={
          props.docked
            ? undefined
            : isSearching
              ? { height: searchHeight }
              : {
                  minHeight: `min(calc(var(--spacing) * ${listUnits + LIST_CHROME_UNITS} + 1px), calc(var(--spacing) * 86.5))`,
                }
        }
        data-model-picker-content="true"
      >
        <Combobox<string, boolean>
          inline
          items={allItemKeys}
          filteredItems={filteredItemKeys}
          inputValue={searchQuery}
          filter={null}
          autoHighlight
          open
          virtualized
          multiple={onToggleModel !== undefined}
          value={onToggleModel ? [...selectedModelKeySet] : activeModelKey}
          onItemHighlighted={(modelKey, eventDetails) => {
            highlightedModelKeyRef.current = typeof modelKey === "string" ? modelKey : null;
            if (eventDetails.reason === "keyboard" && typeof modelKey === "string") {
              const listIndex = listIndexByKey.get(modelKey);
              if (listIndex === undefined) return;
              // The first row of a group brings its header along.
              const previousKey = listKeys[listIndex - 1];
              const index =
                previousKey !== undefined && groupByHeaderKey.has(previousKey)
                  ? listIndex - 1
                  : listIndex;
              void modelListRef.current?.scrollIndexIntoView?.({ index, animated: false });
            }
          }}
          onValueChange={(value, details) => {
            const modelKey = Array.isArray(value)
              ? (value.find((key) => !selectedModelKeySet.has(key)) ??
                [...selectedModelKeySet].find((key) => !value.includes(key)))
              : value;
            if (typeof modelKey !== "string") {
              return;
            }
            const legacyInstanceId = parseModelPickerLegacySectionKey(modelKey);
            if (legacyInstanceId) {
              toggleLegacySection(legacyInstanceId);
              return;
            }
            if (subProviderSectionByKey.has(modelKey)) {
              toggleSubProviderSection(modelKey);
              return;
            }
            const model = parseModelPickerModelKey(modelKey);
            if (model) {
              handleModelSelect(
                model.slug,
                model.instanceId,
                "shiftKey" in details.event && details.event.shiftKey === true,
              );
            }
          }}
        >
          <div className="flex shrink-0 items-center gap-1 border-b border-border/70 pe-2 transition-colors has-[input:focus-visible]:border-ring">
            <div className="min-w-0 flex-1">{searchInput}</div>
            {props.searchAccessory ? (
              <div
                className="contents"
                onKeyDown={(event) => {
                  // Left past the first effort level returns to the search field.
                  if (
                    event.key !== "ArrowLeft" ||
                    event.defaultPrevented ||
                    event.shiftKey ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.metaKey
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  focusSearchInput();
                }}
              >
                {props.searchAccessory}
              </div>
            ) : null}
            {props.onAddProvider ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost-muted"
                      onClick={props.onAddProvider}
                      aria-label={messages(msg("Add provider"))}
                    >
                      <PlusIcon aria-hidden="true" />
                    </Button>
                  }
                />
                <TooltipPopup side="bottom" sideOffset={6} align="center">
                  <T>Add provider</T>
                </TooltipPopup>
              </Tooltip>
            ) : null}
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ModelPickerList
              listRef={modelListRef}
              itemKeys={listKeys}
              extraData={modelListExtraData}
              getItemType={(key) => (groupByHeaderKey.has(key) ? "header" : "row")}
              renderItem={({ item: key }) => renderListItem(key, comboboxIndexByKey.get(key) ?? -1)}
            />
            <ModelPickerProviderNotices
              setupEntries={providerSetupEntries}
              updateRequiredNotices={updateRequiredNotices}
              emptyLabel={
                workspaceModelsScanning ? gt`Searching project models...` : gt`No models found`
              }
              onRequestClose={onRequestClose}
              onOpenProviderSetup={onOpenProviderSetup}
            />
            {props.listFooter}
          </div>
        </Combobox>
      </div>
    </TooltipProvider>
  );
});
