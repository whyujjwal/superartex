"use client";

import * as React from "react";

import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  LinkIcon,
  PrinterIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { createPortal, flushSync } from "react-dom";
import { toast } from "sonner";

import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Toggle } from "@/components/ui/toggle";
import { api } from "@/lib/api";
import { getReportSectionNumber } from "@/lib/auth-redirects";
import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import { cn, copyText } from "@/lib/utils";
import {
  REPORT_FIND_SHORTCUT_KEY,
  REPORT_NEXT_SECTION_KEY,
  REPORT_PREVIOUS_SECTION_KEY,
} from "@/lib/workspace-shortcuts";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { ReportFind } from "./report-find";

type ReportSnapshot = { text: string; loadedAt: Date; markedPosition: ReportReadingMark | null };
type ReportState =
  | { status: "loading" | "error"; snapshot?: ReportSnapshot }
  | { status: "ready"; snapshot: ReportSnapshot; refreshMessage?: "Report updated." | "Report is unchanged." };
type ReportFormat = "markdown" | "plain text";
type ReportOutlineKind = "outline" | "matching-outline";
type ReportSection = {
  id: string;
  heading: HTMLHeadingElement;
  label: string;
  index: number;
  normalizedLabel: string;
  level: number;
  sourceLevel: number;
  parent: ReportSection | null;
  previousSibling: ReportSection | null;
  nextSibling: ReportSection | null;
};
type ReportBlock = {
  element: HTMLElement;
  index: number;
  kind: "Table" | "Code block";
  label: string;
  sizeLabel: string;
  section: ReportSection | null;
};
type ReportBlockTypeFilter = "all" | ReportBlock["kind"];
type ReportScrollPosition = { top: number; left: number };
type ReportReadingMark = ReportScrollPosition & { percentage: number | null; sectionLabel: string | null };
type ReportJumpHistory = { previous: readonly ReportScrollPosition[]; next: readonly ReportScrollPosition[] };
const reportIdleMinuteChoices = [1, 5, 15] as const;
type ReportIdleMinutes = (typeof reportIdleMinuteChoices)[number];
type ReportPrivacy = {
  hideByDefault: boolean;
  hideInBackground: boolean;
  hideOnWindowBlur: boolean;
  hideWhenIdle: boolean;
  idleMinutes: ReportIdleMinutes;
  plainTextLinks: boolean;
};
type ReportPrivacyUndo = { settings: ReportPrivacy; stored: ReportPrivacy | undefined };
type ReportPreviewHiddenReason = keyof typeof reportPreviewHiddenMessages | { idleMinutes: ReportIdleMinutes };
const reportPreviewHiddenMessages = {
  manual: undefined,
  default: "Your privacy settings hide report previews by default.",
  background: "This tab was hidden.",
  window: "This window was out of focus.",
};
const reportCopySuccess = {
  markdown: "Markdown copied",
  "plain text": "Plain text copied",
  "section text": "Section text copied",
  outline: "Report outline copied",
  "matching outline headings": "Matching outline headings copied",
};
const HIDE_REPORT_PREVIEWS_BY_DEFAULT_KEY = "superartex_hide_report_previews_by_default";
const HIDE_REPORT_PREVIEWS_IN_BACKGROUND_KEY = "superartex_hide_report_previews_in_background";
const HIDE_REPORT_PREVIEWS_ON_WINDOW_BLUR_KEY = "superartex_hide_report_previews_on_window_blur";
const HIDE_REPORT_PREVIEWS_WHEN_IDLE_KEY = "superartex_hide_report_previews_when_idle";
const REPORT_IDLE_TIMEOUT_MINUTES_KEY = "superartex_report_idle_timeout_minutes";
const REPORT_PLAIN_TEXT_LINKS_KEY = "superartex_report_plain_text_links";
const reportActivityEvents = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
const defaultReportPrivacy: ReportPrivacy = {
  hideByDefault: false,
  hideInBackground: false,
  hideOnWindowBlur: false,
  hideWhenIdle: false,
  idleMinutes: 5,
  plainTextLinks: false,
};
const REPORT_PREVIEW_FIRST_HEADING_LEVEL = 3;
const REPORT_JUMP_HISTORY_LIMIT = 20;
const emptyReportJumpHistory: ReportJumpHistory = { previous: [], next: [] };
const REPORT_PREVIEW_EXPANDED_KEY = "superartex_report_preview_expanded";
const REPORT_READING_CONTROLS_EXPANDED_KEY = "superartex_report_reading_controls_expanded";
const REPORT_OUTLINE_EXPANDED_KEY = "superartex_report_outline_expanded";
const REPORT_BLOCKS_EXPANDED_KEY = "superartex_report_blocks_expanded";
const REPORT_PRIVACY_CONTROLS_EXPANDED_KEY = "superartex_report_privacy_controls_expanded";
const REPORT_WRAP_CODE_LINES_KEY = "superartex_report_wrap_code_lines";
const REPORT_LIMIT_CODE_HEIGHT_KEY = "superartex_report_limit_code_height";
const REPORT_HIDE_CODE_BLOCKS_KEY = "superartex_report_hide_code_blocks";
const REPORT_KEEP_TABLE_HEADERS_KEY = "superartex_report_keep_table_headers";
const REPORT_KEEP_FIRST_TABLE_COLUMN_KEY = "superartex_report_keep_first_table_column";
const REPORT_SHADE_TABLE_ROWS_KEY = "superartex_report_shade_table_rows";
const REPORT_WRAP_TABLE_TEXT_KEY = "superartex_report_wrap_table_text";
const REPORT_WRAP_LONG_TEXT_KEY = "superartex_report_wrap_long_text";
const REPORT_TEXT_SIZE_KEY = "superartex_report_text_size";
const REPORT_SERIF_TEXT_KEY = "superartex_report_serif_text";
const REPORT_RIGHT_TO_LEFT_TEXT_KEY = "superartex_report_right_to_left_text";
const REPORT_LIMIT_LINE_WIDTH_KEY = "superartex_report_limit_line_width";
const REPORT_EXTRA_LINE_SPACING_KEY = "superartex_report_extra_line_spacing";
const REPORT_EXTRA_PARAGRAPH_SPACING_KEY = "superartex_report_extra_paragraph_spacing";
const REPORT_EXTRA_LETTER_SPACING_KEY = "superartex_report_extra_letter_spacing";
const REPORT_EMPHASIZE_HEADINGS_KEY = "superartex_report_emphasize_headings";
const REPORT_HIGH_CONTRAST_KEY = "superartex_report_high_contrast";
const reportHighContrastPalette = [
  "bg-white text-foreground dark:bg-black",
  "[--foreground:#000] [--muted-foreground:#000] [--muted:#f3f4f6] [--border:#646464] [--primary:#1e3a8a] [--ring:#1e3a8a]",
  "dark:[--foreground:#fff] dark:[--muted-foreground:#fff] dark:[--muted:#242424] dark:[--border:#a3a3a3] dark:[--primary:#bae6fd] dark:[--ring:#bae6fd]",
].join(" ");
const reportToggleChoices = [false, true] as const;
const sectionFilterJumpHint = "Press Enter for the first matching section or Shift+Enter for the last.";
const reportTextSizes = [
  { value: "standard", label: "Standard", className: "" },
  { value: "large", label: "Large", className: "[&_.text-xs]:text-sm [&_.text-sm]:text-base [&_.text-base]:text-lg" },
  {
    value: "extra-large",
    label: "Extra large",
    className: "[&_.text-xs]:text-base [&_.text-sm]:text-lg [&_.text-base]:text-xl",
  },
] as const;
const reportTextSizeValues = reportTextSizes.map(({ value }) => value);

type ReportReadingSettings = {
  expanded: boolean;
  wrapCode: boolean;
  limitCodeHeight: boolean;
  hideCodeBlocks: boolean;
  keepTableHeaders: boolean;
  keepFirstTableColumn: boolean;
  shadeTableRows: boolean;
  wrapTableText: boolean;
  wrapLongText: boolean;
  textSize: (typeof reportTextSizeValues)[number];
  serifText: boolean;
  rightToLeftText: boolean;
  limitLineWidth: boolean;
  extraLineSpacing: boolean;
  extraParagraphSpacing: boolean;
  extraLetterSpacing: boolean;
  emphasizeHeadings: boolean;
  highContrast: boolean;
};
const defaultReportReadingSettings: ReportReadingSettings = {
  expanded: false,
  wrapCode: false,
  limitCodeHeight: false,
  hideCodeBlocks: false,
  keepTableHeaders: false,
  keepFirstTableColumn: false,
  shadeTableRows: false,
  wrapTableText: false,
  wrapLongText: false,
  textSize: "standard",
  serifText: false,
  rightToLeftText: false,
  limitLineWidth: false,
  extraLineSpacing: false,
  extraParagraphSpacing: false,
  extraLetterSpacing: false,
  emphasizeHeadings: false,
  highContrast: false,
};
const reportReadingStorageKeys = [
  REPORT_PREVIEW_EXPANDED_KEY,
  REPORT_WRAP_CODE_LINES_KEY,
  REPORT_LIMIT_CODE_HEIGHT_KEY,
  REPORT_HIDE_CODE_BLOCKS_KEY,
  REPORT_KEEP_TABLE_HEADERS_KEY,
  REPORT_KEEP_FIRST_TABLE_COLUMN_KEY,
  REPORT_SHADE_TABLE_ROWS_KEY,
  REPORT_WRAP_TABLE_TEXT_KEY,
  REPORT_WRAP_LONG_TEXT_KEY,
  REPORT_TEXT_SIZE_KEY,
  REPORT_SERIF_TEXT_KEY,
  REPORT_RIGHT_TO_LEFT_TEXT_KEY,
  REPORT_LIMIT_LINE_WIDTH_KEY,
  REPORT_EXTRA_LINE_SPACING_KEY,
  REPORT_EXTRA_PARAGRAPH_SPACING_KEY,
  REPORT_EXTRA_LETTER_SPACING_KEY,
  REPORT_EMPHASIZE_HEADINGS_KEY,
  REPORT_HIGH_CONTRAST_KEY,
];
function normalizeStoredReportReadingSetting(key: string, stored: string | null) {
  if (key === REPORT_TEXT_SIZE_KEY) return reportTextSizeValues.find((size) => size === stored) ?? "standard";
  return stored === "true";
}

function readReportReadingSettingsStorage() {
  return reportReadingStorageKeys.map((key) => normalizeStoredReportReadingSetting(key, getLocalStorageValue(key)));
}

type ReportReadingSettingsUndo = {
  settings: ReportReadingSettings;
  storage: ReturnType<typeof readReportReadingSettingsStorage>;
};

type ReportTabProps = {
  taskId: string;
  sectionNumber?: number;
  onSectionLinkConsumed?: () => void;
};

export function ReportTab({ taskId, ...entry }: ReportTabProps) {
  return <TaskReport key={taskId} taskId={taskId} {...entry} />;
}

function readReportPrivacy(expectedStorage?: Storage): ReportPrivacy | undefined {
  try {
    const storage = window.localStorage;
    if (expectedStorage && storage !== expectedStorage) return;
    return {
      hideByDefault: storage.getItem(HIDE_REPORT_PREVIEWS_BY_DEFAULT_KEY) === "true",
      hideInBackground: storage.getItem(HIDE_REPORT_PREVIEWS_IN_BACKGROUND_KEY) === "true",
      hideOnWindowBlur: storage.getItem(HIDE_REPORT_PREVIEWS_ON_WINDOW_BLUR_KEY) === "true",
      hideWhenIdle: storage.getItem(HIDE_REPORT_PREVIEWS_WHEN_IDLE_KEY) === "true",
      idleMinutes:
        getReportIdleMinutes(storage.getItem(REPORT_IDLE_TIMEOUT_MINUTES_KEY)) ?? defaultReportPrivacy.idleMinutes,
      plainTextLinks: storage.getItem(REPORT_PLAIN_TEXT_LINKS_KEY) === "true",
    };
  } catch {
    // Keep the current choices when browser storage is unavailable.
    return undefined;
  }
}

function writeReportPrivacy(privacy: ReportPrivacy) {
  setLocalStorageValue(HIDE_REPORT_PREVIEWS_BY_DEFAULT_KEY, String(privacy.hideByDefault));
  setLocalStorageValue(HIDE_REPORT_PREVIEWS_IN_BACKGROUND_KEY, String(privacy.hideInBackground));
  setLocalStorageValue(HIDE_REPORT_PREVIEWS_ON_WINDOW_BLUR_KEY, String(privacy.hideOnWindowBlur));
  setLocalStorageValue(HIDE_REPORT_PREVIEWS_WHEN_IDLE_KEY, String(privacy.hideWhenIdle));
  setLocalStorageValue(REPORT_IDLE_TIMEOUT_MINUTES_KEY, String(privacy.idleMinutes));
  setLocalStorageValue(REPORT_PLAIN_TEXT_LINKS_KEY, String(privacy.plainTextLinks));
}

function sameReportPrivacy(left: ReportPrivacy, right: ReportPrivacy) {
  return (
    left.hideByDefault === right.hideByDefault &&
    left.hideInBackground === right.hideInBackground &&
    left.hideOnWindowBlur === right.hideOnWindowBlur &&
    left.hideWhenIdle === right.hideWhenIdle &&
    left.idleMinutes === right.idleMinutes &&
    left.plainTextLinks === right.plainTextLinks
  );
}

function getReportIdleMinutes(value: string | null) {
  return reportIdleMinuteChoices.find((minutes) => String(minutes) === value);
}

function formatReportIdleMinutes(minutes: ReportIdleMinutes) {
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

function isReportWindowUnfocused() {
  return document.visibilityState === "hidden" || !document.hasFocus();
}

function getBackgroundHideReason(privacy: ReportPrivacy) {
  if ((privacy.hideInBackground || privacy.hideOnWindowBlur) && document.visibilityState === "hidden") {
    return "background";
  }
  if (privacy.hideOnWindowBlur && !document.hasFocus()) return "window";
  return false;
}

function TaskReport({ taskId, sectionNumber, onSectionLinkConsumed }: ReportTabProps) {
  const [state, setState] = React.useState<ReportState>({ status: "loading" });
  const [copiedReport, setCopiedReport] = React.useState<string>();
  const [reportPrivacy, setReportPrivacy] = React.useState(defaultReportPrivacy);
  const [privacyResetUndo, setPrivacyResetUndo] = React.useState<ReportPrivacyUndo | null>(null);
  const currentReportPrivacy = React.useRef(reportPrivacy);
  const recheckIdleDeadline = React.useRef<(() => void) | null>(null);
  const [previewHiddenReason, setPreviewHiddenReason] = React.useState<ReportPreviewHiddenReason | false | null>(null);
  const [disclosureRevision, setDisclosureRevision] = React.useState(0);
  const [preservePrintOutlet, setPreservePrintOutlet] = React.useState(false);
  const mounted = React.useRef(false);
  const reportCard = React.useRef<HTMLDivElement>(null);
  const previewDisclosure = React.useRef<HTMLButtonElement>(null);
  const idleSwitch = React.useRef<HTMLButtonElement>(null);
  const idleTimeout = React.useRef<HTMLSelectElement>(null);
  const resetPrivacyButton = React.useRef<HTMLButtonElement>(null);
  const undoPrivacyButton = React.useRef<HTMLButtonElement>(null);
  const focusRecovery = React.useRef<{ waitForWindowFocus: boolean } | null>(null);
  const preview = React.useRef<HTMLElement>(null);
  const hiddenScrollPosition = React.useRef<ReportScrollPosition | null>(null);
  const copyGeneration = React.useRef(0);
  const copyTimeout = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const titleId = React.useId();
  const previewId = React.useId();
  const previewDisclosureId = React.useId();
  const previewPrivacyId = React.useId();
  const backgroundPrivacyId = React.useId();
  const windowBlurPrivacyId = React.useId();
  const idlePrivacyId = React.useId();
  const idleTimeoutId = React.useId();
  const plainTextLinksId = React.useId();
  const { snapshot } = state;
  const loading = state.status === "loading";
  const hasLoaded = snapshot !== undefined;
  const refreshMessage = state.status === "ready" ? state.refreshMessage : undefined;
  const refreshStatus = loading && hasLoaded ? "Refreshing report…" : refreshMessage;
  const report = snapshot?.text ?? "";
  const reportVisible = Boolean(report) && previewHiddenReason === false;
  const previewHiddenMessage =
    previewHiddenReason &&
    (typeof previewHiddenReason === "object"
      ? `There was no activity in this tab for ${formatReportIdleMinutes(previewHiddenReason.idleMinutes)}.`
      : reportPreviewHiddenMessages[previewHiddenReason]);
  const safeTaskId = taskId.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 80) || "unknown";
  const reportFileStem = `task-${safeTaskId}-report`;
  const canPrint = reportVisible || preservePrintOutlet;
  const releasePrintOutlet = React.useCallback(() => setPreservePrintOutlet(false), []);
  const { print, printText, cancelTextPrint, printTextOverride, isPrinting } = useReportPrint(
    canPrint ? reportFileStem : null,
    releasePrintOutlet,
  );

  React.useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    api.report(taskId, controller.signal).then(
      (text) => {
        if (controller.signal.aborted) return;
        cancelTextPrint();
        const loadedAt = new Date();
        setState(({ snapshot: previous }) => ({
          status: "ready",
          snapshot: { text, loadedAt, markedPosition: previous?.text === text ? previous.markedPosition : null },
          refreshMessage: previous && (previous.text === text ? "Report is unchanged." : "Report updated."),
        }));
      },
      () => {
        if (controller.signal.aborted) return;
        cancelTextPrint();
        setState((current) => ({ status: "error", snapshot: current.snapshot }));
      },
    );
    return () => controller.abort();
  }, [taskId, loading, cancelTextPrint]);

  React.useEffect(() => {
    if (sectionNumber !== undefined && state.status === "ready" && !report) onSectionLinkConsumed?.();
  }, [sectionNumber, state.status, report, onSectionLinkConsumed]);

  React.useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(copyTimeout.current);
    };
  }, []);

  React.useLayoutEffect(() => {
    if (!report) return;
    return () => {
      hiddenScrollPosition.current = null;
    };
  }, [report]);

  React.useLayoutEffect(() => {
    const container = preview.current;
    if (!reportVisible || !container || !hiddenScrollPosition.current) return;

    // Wait for the remounted reader settings to set the scroll dimensions.
    const frame = window.requestAnimationFrame(() => {
      const position = hiddenScrollPosition.current;
      if (!position || preview.current !== container) return;
      container.scrollTop = position.top;
      container.scrollLeft = position.left;
      hiddenScrollPosition.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reportVisible]);

  function getPreviewText() {
    const container = preview.current;
    const text = container && readCompleteReportText(container, () => container.innerText);
    return text?.trim() ? text : undefined;
  }

  async function copyReportText(
    text: string | undefined,
    kind: keyof typeof reportCopySuccess,
    trigger: HTMLButtonElement,
  ) {
    if (!reportVisible || !mounted.current) return;
    if (!text) {
      toast.error("No report text to copy");
      return;
    }
    const generation = copyGeneration.current;
    const ok = await copyText(text, trigger);
    if (!mounted.current || generation !== copyGeneration.current) return;
    if (!ok) {
      toast.error("Copy failed; please select the text and copy it manually");
      return;
    }
    if (kind === "markdown") {
      setCopiedReport(report);
      clearTimeout(copyTimeout.current);
      copyTimeout.current = setTimeout(() => setCopiedReport(undefined), 1500);
    }
    toast.success(reportCopySuccess[kind]);
  }

  async function copyReportLink(section?: { number: number; trigger: HTMLButtonElement }) {
    if (!taskId || !mounted.current) return;
    const ordinal = section ? getReportSectionNumber(String(section.number)) : null;
    if (section && (!reportVisible || ordinal === null)) return;

    const link = new URL(window.location.origin);
    link.pathname = window.location.pathname;
    link.searchParams.set("id", taskId);
    link.searchParams.set("tab", "report");
    if (ordinal !== null) link.searchParams.set("section", String(ordinal));

    const generation = copyGeneration.current;
    const ok = await copyText(link.href, section?.trigger);
    if (!mounted.current || (section && generation !== copyGeneration.current)) return;
    if (ok) {
      toast.success(section ? "Section link copied" : "Report link copied");
    } else {
      toast.error(section ? "Could not copy the section link" : "Could not copy the report link");
    }
  }

  function downloadReportText(text: string | undefined, format: ReportFormat, fileStem = reportFileStem) {
    if (!reportVisible || !mounted.current) return;

    if (!text) {
      toast.error("No report text to download");
      return;
    }
    const markdown = format === "markdown";
    const type = markdown ? "text/markdown" : "text/plain";
    const extension = markdown ? "md" : "txt";
    const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileStem}.${extension}`;
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function loadReport() {
    if (loading) return;
    cancelTextPrint();
    setState((current) => (current.status === "loading" ? current : { status: "loading", snapshot: current.snapshot }));
  }

  const hidePreview = React.useCallback((reason: ReportPreviewHiddenReason = "manual", keepPrintOutlet = false) => {
    const container = preview.current;
    if (container && !hiddenScrollPosition.current) {
      hiddenScrollPosition.current = { top: container.scrollTop, left: container.scrollLeft };
    }
    copyGeneration.current++;
    clearTimeout(copyTimeout.current);
    setCopiedReport(undefined);
    // A later concealment event can arrive before the native print finishes.
    if (keepPrintOutlet) setPreservePrintOutlet(true);
    setPreviewHiddenReason((current) => current || reason);
  }, []);

  const discardPrivacyResetUndo = React.useCallback(() => {
    const undo = undoPrivacyButton.current;
    if (undo && undo.ownerDocument.activeElement === undo) resetPrivacyButton.current?.focus({ preventScroll: true });
    setPrivacyResetUndo(null);
  }, []);

  const updateReportPrivacy = React.useCallback((next: ReportPrivacy) => {
    const previous = currentReportPrivacy.current;
    if (sameReportPrivacy(previous, next)) return;
    discardPrivacyResetUndo();
    const timeout = idleTimeout.current;
    if (!next.hideWhenIdle && timeout && timeout === timeout.ownerDocument.activeElement) {
      idleSwitch.current?.focus({ preventScroll: true });
    }
    const container = preview.current;
    if (
      next.plainTextLinks &&
      !previous.plainTextLinks &&
      container?.contains(container.ownerDocument.activeElement?.closest("a[href]") ?? null)
    ) {
      container.focus({ preventScroll: true });
    }
    currentReportPrivacy.current = next;
    setReportPrivacy(next);
    if (previous.idleMinutes !== next.idleMinutes) recheckIdleDeadline.current?.();
  }, [discardPrivacyResetUndo]);

  const restoreFocusWhenVisible = React.useCallback(() => {
    const recovery = focusRecovery.current;
    if (!recovery || document.visibilityState !== "visible" || (recovery.waitForWindowFocus && !document.hasFocus())) {
      return;
    }
    focusRecovery.current = null;
    const button = previewDisclosure.current;
    if (button?.getAttribute("aria-expanded") !== "false") return;
    const ownerDocument = button.ownerDocument;
    if (ownerDocument.activeElement === ownerDocument.body) button.focus({ preventScroll: true });
  }, []);

  const concealPreview = React.useCallback(
    (reason: ReportPreviewHiddenReason, windowUnfocused = false) => {
      const card = reportCard.current;
      const active = card?.ownerDocument.activeElement;
      const focusedInCard = active && card?.contains(active);
      const idle = typeof reason === "object";
      flushSync(() => {
        // An input that started on Hide must not activate Show after the deadline.
        if (idle) setDisclosureRevision((revision) => revision + 1);
        // Keep a native print already in progress available to the browser.
        hidePreview(reason, (windowUnfocused || idle) && isPrinting());
      });
      if (focusedInCard && !active.isConnected) {
        focusRecovery.current = { waitForWindowFocus: windowUnfocused };
      }
      restoreFocusWhenVisible();
    },
    [hidePreview, isPrinting, restoreFocusWhenVisible],
  );

  React.useLayoutEffect(() => {
    const initial = readReportPrivacy() ?? currentReportPrivacy.current;
    updateReportPrivacy(initial);
    setPreviewHiddenReason(initial.hideByDefault ? "default" : getBackgroundHideReason(initial));

    function syncPrivacy(expectedStorage?: Storage, restoredFromCache = false) {
      const previous = currentReportPrivacy.current;
      const next = readReportPrivacy(expectedStorage) ?? previous;
      const enabledDefault = next.hideByDefault && !previous.hideByDefault;
      const enabledWhileHidden = !previous.hideInBackground && document.visibilityState === "hidden";
      const windowUnfocused = next.hideOnWindowBlur && isReportWindowUnfocused();
      const hideForWindowBlur =
        next.hideOnWindowBlur && (restoredFromCache || (!previous.hideOnWindowBlur && windowUnfocused));
      const hideForBackground = next.hideInBackground && (restoredFromCache || enabledWhileHidden);
      if (enabledDefault) {
        concealPreview("default", windowUnfocused);
      } else if (hideForBackground || hideForWindowBlur) {
        const reason = restoredFromCache || document.visibilityState === "hidden" ? "background" : "window";
        concealPreview(reason, windowUnfocused);
      }
      updateReportPrivacy(next);
    }

    function onStorage({ key, storageArea }: StorageEvent) {
      if (
        key !== null &&
        key !== HIDE_REPORT_PREVIEWS_BY_DEFAULT_KEY &&
        key !== HIDE_REPORT_PREVIEWS_IN_BACKGROUND_KEY &&
        key !== HIDE_REPORT_PREVIEWS_ON_WINDOW_BLUR_KEY &&
        key !== HIDE_REPORT_PREVIEWS_WHEN_IDLE_KEY &&
        key !== REPORT_IDLE_TIMEOUT_MINUTES_KEY &&
        key !== REPORT_PLAIN_TEXT_LINKS_KEY
      ) {
        return;
      }
      if (!storageArea) return;
      try {
        if (storageArea !== window.localStorage) return;
      } catch {
        return;
      }
      discardPrivacyResetUndo();
      syncPrivacy(storageArea);
    }

    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      // A restored page has been in the background, even if it is visible now.
      syncPrivacy(undefined, true);
      restoreFocusWhenVisible();
    }

    function onVisibilityChange() {
      const { hideInBackground, hideOnWindowBlur } = currentReportPrivacy.current;
      if (document.visibilityState === "hidden" && (hideInBackground || hideOnWindowBlur)) {
        concealPreview("background", hideOnWindowBlur);
      } else restoreFocusWhenVisible();
    }

    function onWindowBlur(event: FocusEvent) {
      if (event.target === window && currentReportPrivacy.current.hideOnWindowBlur) concealPreview("window", true);
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("focus", restoreFocusWhenVisible);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("focus", restoreFocusWhenVisible);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [concealPreview, discardPrivacyResetUndo, restoreFocusWhenVisible, updateReportPrivacy]);

  React.useLayoutEffect(() => {
    if (!reportVisible || !reportPrivacy.hideWhenIdle) return;
    let lastActivity = Date.now();
    let timer: number | undefined;

    function clearIdleCheck() {
      window.clearTimeout(timer);
    }

    function checkIdleDeadline() {
      clearIdleCheck();
      const { hideWhenIdle, idleMinutes } = currentReportPrivacy.current;
      if (document.visibilityState === "hidden" || !preview.current || !hideWhenIdle) return;

      const remaining = lastActivity + idleMinutes * 60_000 - Date.now();
      if (remaining <= 0) {
        concealPreview({ idleMinutes }, !document.hasFocus());
        return;
      }
      timer = window.setTimeout(checkIdleDeadline, remaining);
    }

    function recordActivity(event: Event) {
      if (!event.isTrusted || document.visibilityState === "hidden") return;
      const now = Date.now();
      // An input may arrive before a throttled timer after the tab wakes up.
      if (now >= lastActivity + currentReportPrivacy.current.idleMinutes * 60_000) {
        checkIdleDeadline();
        return;
      }
      lastActivity = now;
    }

    for (const event of reportActivityEvents) {
      document.addEventListener(event, recordActivity, { capture: true, passive: true });
    }
    document.addEventListener("visibilitychange", checkIdleDeadline);
    window.addEventListener("pagehide", clearIdleCheck);
    window.addEventListener("pageshow", checkIdleDeadline);
    window.addEventListener("focus", checkIdleDeadline);
    recheckIdleDeadline.current = checkIdleDeadline;
    checkIdleDeadline();
    return () => {
      recheckIdleDeadline.current = null;
      clearIdleCheck();
      for (const event of reportActivityEvents) document.removeEventListener(event, recordActivity, true);
      document.removeEventListener("visibilitychange", checkIdleDeadline);
      window.removeEventListener("pagehide", clearIdleCheck);
      window.removeEventListener("pageshow", checkIdleDeadline);
      window.removeEventListener("focus", checkIdleDeadline);
    };
  }, [concealPreview, reportPrivacy.hideWhenIdle, reportVisible]);

  function togglePreview() {
    if (reportVisible) hidePreview();
    else if (!getBackgroundHideReason(reportPrivacy)) setPreviewHiddenReason(false);
  }

  function changeReadingMark(markedPosition: ReportReadingMark | null) {
    setState((current) => {
      const currentSnapshot = current.snapshot;
      if (!currentSnapshot || currentSnapshot.text !== report) return current;
      return { ...current, snapshot: { ...currentSnapshot, markedPosition } };
    });
  }

  function hidePreviewFromShortcut() {
    flushSync(hidePreview);
    previewDisclosure.current?.focus();
  }

  function skipToReportText() {
    const container = preview.current;
    if (container) focusReportPreview(container);
  }

  function changeHidePreviewsByDefault(next: boolean) {
    updateReportPrivacy({ ...currentReportPrivacy.current, hideByDefault: next });
    setLocalStorageValue(HIDE_REPORT_PREVIEWS_BY_DEFAULT_KEY, String(next));
    if (next) hidePreview("default");
  }

  function changeHidePreviewInBackground(next: boolean) {
    updateReportPrivacy({ ...currentReportPrivacy.current, hideInBackground: next });
    setLocalStorageValue(HIDE_REPORT_PREVIEWS_IN_BACKGROUND_KEY, String(next));
    if (next && document.visibilityState === "hidden") hidePreview("background");
  }

  function changeHidePreviewOnWindowBlur(next: boolean) {
    updateReportPrivacy({ ...currentReportPrivacy.current, hideOnWindowBlur: next });
    setLocalStorageValue(HIDE_REPORT_PREVIEWS_ON_WINDOW_BLUR_KEY, String(next));
    if (next && isReportWindowUnfocused()) {
      hidePreview(document.visibilityState === "hidden" ? "background" : "window", isPrinting());
    }
  }

  function changeHidePreviewWhenIdle(next: boolean) {
    updateReportPrivacy({ ...currentReportPrivacy.current, hideWhenIdle: next });
    setLocalStorageValue(HIDE_REPORT_PREVIEWS_WHEN_IDLE_KEY, String(next));
  }

  function changeIdleMinutes(value: string) {
    const idleMinutes = getReportIdleMinutes(value);
    if (!idleMinutes) return;
    updateReportPrivacy({ ...currentReportPrivacy.current, idleMinutes });
    setLocalStorageValue(REPORT_IDLE_TIMEOUT_MINUTES_KEY, value);
  }

  function changePlainTextLinks(next: boolean) {
    updateReportPrivacy({ ...currentReportPrivacy.current, plainTextLinks: next });
    setLocalStorageValue(REPORT_PLAIN_TEXT_LINKS_KEY, String(next));
  }

  function resetReportPrivacy() {
    const settings = currentReportPrivacy.current;
    if (sameReportPrivacy(settings, defaultReportPrivacy)) return;

    updateReportPrivacy(defaultReportPrivacy);
    writeReportPrivacy(defaultReportPrivacy);

    const saved = readReportPrivacy();
    setPrivacyResetUndo({ settings, stored: saved });
    if (saved && sameReportPrivacy(saved, defaultReportPrivacy)) {
      toast.success("Report preview privacy defaults restored.");
    } else {
      toast.info("Privacy defaults restored in this tab.");
    }
  }

  function undoReportPrivacyReset() {
    if (!privacyResetUndo) return;
    discardPrivacyResetUndo();

    const { settings, stored } = privacyResetUndo;
    const saved = readReportPrivacy();
    const storageUnchanged = saved && stored ? sameReportPrivacy(saved, stored) : saved === stored;
    if (!sameReportPrivacy(currentReportPrivacy.current, defaultReportPrivacy) || !storageUnchanged) {
      toast.info("Privacy settings changed before they could be restored.");
      return;
    }

    const reason = settings.hideByDefault ? "default" : getBackgroundHideReason(settings);
    if (reason) concealPreview(reason, settings.hideOnWindowBlur && isReportWindowUnfocused());
    updateReportPrivacy(settings);
    writeReportPrivacy(settings);

    const restored = readReportPrivacy();
    if (restored && sameReportPrivacy(restored, settings)) {
      toast.success("Previous report preview privacy settings restored.");
    } else {
      toast.info("Previous privacy settings restored in this tab.");
    }
  }

  const { hideByDefault, hideInBackground, hideOnWindowBlur, hideWhenIdle, plainTextLinks } = reportPrivacy;
  const enabledPrivacySettings = [hideByDefault, hideInBackground, hideOnWindowBlur, hideWhenIdle].filter(
    Boolean,
  ).length;
  const hideSettingsSummary = `${enabledPrivacySettings} automatic hide ${enabledPrivacySettings === 1 ? "setting" : "settings"} on`;

  return (
    <Card ref={reportCard}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm">
          <h2 id={titleId} className="flex items-center gap-2">
            <FileTextIcon aria-hidden="true" className="size-4 shrink-0" /> Penetration test report (Markdown)
          </h2>
        </CardTitle>
        <div className="flex flex-wrap gap-2">
          {reportVisible && (
            <>
              <button
                type="button"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:font-medium focus:text-primary-foreground focus:text-sm focus:outline-2 focus:outline-ring focus:outline-offset-2"
                aria-controls={previewId}
                onClick={skipToReportText}
              >
                Skip to report text
              </button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => void copyReportText(report, "markdown", event.currentTarget)}
              >
                {copiedReport === report ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />} Copy
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => void copyReportText(getPreviewText(), "plain text", event.currentTarget)}
              >
                Copy plain text
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => downloadReportText(report, "markdown")}>
                <DownloadIcon aria-hidden="true" /> Download
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadReportText(getPreviewText(), "plain text")}
              >
                Download plain text
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={print}>
                <PrinterIcon aria-hidden="true" /> Print
              </Button>
            </>
          )}
          {report && (
            <Button
              key={disclosureRevision}
              type="button"
              size="sm"
              variant="outline"
              ref={previewDisclosure}
              aria-controls={previewDisclosureId}
              aria-expanded={reportVisible}
              onClick={togglePreview}
            >
              {reportVisible ? "Hide report preview" : "Show report preview"}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => void copyReportLink()} disabled={!taskId}>
            <LinkIcon aria-hidden="true" /> Copy report link
          </Button>
          {hasLoaded && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-disabled={loading}
              className="aria-disabled:opacity-50"
              onClick={loadReport}
            >
              <RefreshCwIcon aria-hidden="true" /> Refresh
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex flex-wrap items-center gap-2 [&>div]:basis-full">
          <ReportControlsDisclosure
            storageKey={REPORT_PRIVACY_CONTROLS_EXPANDED_KEY}
            label="Report preview privacy"
            collapsedSummary={
              plainTextLinks ? `${hideSettingsSummary} · Links shown as plain text` : hideSettingsSummary
            }
          >
            <div className="flex items-center gap-2">
              <Switch
                id={previewPrivacyId}
                checked={reportPrivacy.hideByDefault}
                onCheckedChange={changeHidePreviewsByDefault}
              />
              <label htmlFor={previewPrivacyId} className="font-medium text-sm">
                Hide report previews by default
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id={backgroundPrivacyId}
                checked={reportPrivacy.hideInBackground}
                onCheckedChange={changeHidePreviewInBackground}
              />
              <label htmlFor={backgroundPrivacyId} className="font-medium text-sm">
                Hide report preview when this tab is hidden
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id={windowBlurPrivacyId}
                checked={reportPrivacy.hideOnWindowBlur}
                onCheckedChange={changeHidePreviewOnWindowBlur}
              />
              <label htmlFor={windowBlurPrivacyId} className="font-medium text-sm">
                Hide report preview when this window loses focus
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id={idlePrivacyId}
                ref={idleSwitch}
                checked={reportPrivacy.hideWhenIdle}
                onCheckedChange={changeHidePreviewWhenIdle}
              />
              <label htmlFor={idlePrivacyId} className="font-medium text-sm">
                Hide report preview after {formatReportIdleMinutes(reportPrivacy.idleMinutes)} of inactivity
              </label>
            </div>
            {reportPrivacy.hideWhenIdle && (
              <div className="flex items-center gap-2">
                <label htmlFor={idleTimeoutId} className="font-medium text-sm">
                  Idle timeout
                </label>
                <NativeSelect
                  id={idleTimeoutId}
                  ref={idleTimeout}
                  size="sm"
                  value={String(reportPrivacy.idleMinutes)}
                  onChange={(event) => changeIdleMinutes(event.currentTarget.value)}
                >
                  {reportIdleMinuteChoices.map((minutes) => (
                    <NativeSelectOption key={minutes} value={minutes}>
                      {formatReportIdleMinutes(minutes)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Switch id={plainTextLinksId} checked={plainTextLinks} onCheckedChange={changePlainTextLinks} />
              <label htmlFor={plainTextLinksId} className="font-medium text-sm">
                Show report links as plain text
              </label>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-disabled={sameReportPrivacy(reportPrivacy, defaultReportPrivacy)}
              className="aria-disabled:opacity-50"
              onClick={resetReportPrivacy}
              ref={resetPrivacyButton}
            >
              Restore preview privacy defaults
            </Button>
            {privacyResetUndo && (
              <Button ref={undoPrivacyButton} type="button" size="sm" variant="outline" onClick={undoReportPrivacyReset}>
                Undo privacy reset
              </Button>
            )}
          </ReportControlsDisclosure>
        </div>
        {snapshot && (
          <p className="mb-2 text-muted-foreground text-xs">
            Last loaded{" "}
            <time dateTime={snapshot.loadedAt.toISOString()}>
              {snapshot.loadedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}
            </time>
          </p>
        )}
        <p role="status" className={refreshStatus ? "mb-2 text-muted-foreground text-sm" : "sr-only"}>
          {refreshStatus}
        </p>
        {hasLoaded && state.status === "error" && (
          <p role="alert" className="mb-2 text-destructive text-sm">
            Unable to refresh the report.{reportVisible && " Showing the previous report."}
          </p>
        )}
        {report ? (
          <div id={previewDisclosureId}>
            {reportVisible ? (
              <ReportPreview
                report={report}
                allowLinks={!plainTextLinks}
                titleId={titleId}
                preview={preview}
                previewId={previewId}
                sectionNumber={sectionNumber}
                onSectionLinkConsumed={onSectionLinkConsumed}
                onHidePreview={hidePreviewFromShortcut}
                onFocusPreview={skipToReportText}
                markedPosition={snapshot?.markedPosition ?? null}
                onReadingMarkChange={changeReadingMark}
                onCopySection={(text, trigger) => void copyReportText(text, "section text", trigger)}
                onCopyOutline={(text, trigger, kind) => void copyReportText(text, kind, trigger)}
                onDownloadOutline={(text, kind) => downloadReportText(text, "plain text", `${reportFileStem}-${kind}`)}
                onPrintOutline={(text, kind) => {
                  if (reportVisible && mounted.current && text) printText(text, `${reportFileStem}-${kind}`);
                }}
                onCopySectionLink={(number, trigger) => void copyReportLink({ number, trigger })}
                onDownloadSection={(text, sectionNumber) =>
                  downloadReportText(text, "plain text", `${reportFileStem}-section-${sectionNumber}`)
                }
                onPrintSection={(text, sectionNumber) => printText(text, `${reportFileStem}-section-${sectionNumber}`)}
              />
            ) : (
              <p role="status" className="rounded-md border border-dashed p-4 text-muted-foreground text-sm">
                <span className="block">Report preview is hidden.</span>
                {previewHiddenMessage && <span className="block">{previewHiddenMessage}</span>}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed py-16 text-muted-foreground text-sm">
            <FileTextIcon aria-hidden="true" className="size-8 opacity-40" />
            {!hasLoaded && loading && <p role="status">Loading…</p>}
            {!hasLoaded && state.status === "error" && (
              <>
                <p role="alert" className="text-destructive">
                  Unable to load the report
                </p>
                <Button type="button" size="sm" variant="outline" onClick={loadReport}>
                  Try again
                </Button>
              </>
            )}
            {hasLoaded && <p>No report yet</p>}
          </div>
        )}
      </CardContent>
      {canPrint &&
        createPortal(
          <article data-print-root="task-report">
            {printTextOverride === null ? (
              <Markdown text={report} allowImages={false} allowLinks={!plainTextLinks} firstHeadingLevel={1} />
            ) : (
              <div className="whitespace-pre-wrap">{printTextOverride}</div>
            )}
          </article>,
          document.body,
        )}
    </Card>
  );
}

function useReportPrint(title: string | null, onPrintComplete?: () => void) {
  const [printTextOverride, setPrintTextOverride] = React.useState<string | null>(null);
  const actions = React.useRef<{
    open: (textPrint?: { text: string; title: string }) => void;
    cancelTextPrint: () => void;
    isPrinting: () => boolean;
  } | null>(null);
  const cancelTextPrint = React.useCallback(() => actions.current?.cancelTextPrint(), []);
  const isPrinting = React.useCallback(() => actions.current?.isPrinting() ?? false, []);

  React.useLayoutEffect(() => {
    if (title === null) return;
    const reportTitle = title;
    let printTitle = reportTitle;
    let originalTitle: string | undefined;
    let previewStarted = false;
    let printingText = false;

    function prepareTitle(nextTitle: string) {
      if (originalTitle !== undefined) return;
      originalTitle = document.title;
      printTitle = nextTitle;
      document.title = printTitle;
    }

    function beforePrint() {
      previewStarted = true;
      prepareTitle(reportTitle);
    }

    function restorePrint() {
      if (originalTitle !== undefined && document.title === printTitle) document.title = originalTitle;
      originalTitle = undefined;
      if (printingText) {
        printingText = false;
        setPrintTextOverride(null);
      }
    }

    function afterPrint() {
      if (printingText) flushSync(restorePrint);
      else restorePrint();
      onPrintComplete?.();
    }

    actions.current = {
      open(textPrint) {
        if (originalTitle !== undefined) return;
        if (textPrint && document.readyState !== "complete") {
          toast.error("Wait for the page to finish loading before printing");
          return;
        }
        previewStarted = false;
        prepareTitle(textPrint?.title ?? reportTitle);
        try {
          if (textPrint) {
            printingText = true;
            // The browser reads the print outlet synchronously from this user gesture.
            flushSync(() => setPrintTextOverride(textPrint.text));
          }
          window.print();
        } catch {
          afterPrint();
          toast.error("Could not open the print dialog");
          return;
        }
        // A started print preview can outlast print(). Its afterprint event restores the outlet.
        if (!previewStarted) afterPrint();
      },
      cancelTextPrint() {
        if (printingText) afterPrint();
      },
      isPrinting: () => originalTitle !== undefined,
    };

    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      actions.current = null;
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      restorePrint();
    };
  }, [title, onPrintComplete]);

  return {
    isPrinting,
    print: () => actions.current?.open(),
    printText: (text: string, title: string) => actions.current?.open({ text, title }),
    cancelTextPrint,
    printTextOverride,
  };
}

function useReportReaderChoice<Value extends string | boolean>(
  key: string,
  defaultValue: Value,
  choices: readonly Value[],
  beforeChange?: (next: Value) => void,
) {
  const [choice, setChoice] = React.useState(defaultValue);

  React.useLayoutEffect(() => {
    function syncChoice() {
      const saved = getLocalStorageValue(key);
      const next = choices.find((value) => String(value) === saved) ?? defaultValue;
      beforeChange?.(next);
      setChoice(next);
    }

    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== key) return;
      try {
        if (event.storageArea === window.localStorage) syncChoice();
      } catch {
        // Access to localStorage can be blocked for this document.
      }
    }

    syncChoice();
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [key, defaultValue, choices, beforeChange]);

  function update(next: Value) {
    beforeChange?.(next);
    setChoice(next);
    setLocalStorageValue(key, String(next));
  }

  return [choice, update] as const;
}

function ReportControlsDisclosure({
  storageKey,
  label,
  collapsedSummary,
  triggerRef,
  children,
}: {
  storageKey: string;
  label: string;
  collapsedSummary?: string;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  children: React.ReactNode;
}) {
  const id = React.useId();
  const localTrigger = React.useRef<HTMLButtonElement>(null);
  const trigger = triggerRef ?? localTrigger;
  const panel = React.useRef<HTMLDivElement>(null);
  const focusBeforeCollapse = React.useCallback((nextExpanded: boolean) => {
    const button = trigger.current;
    if (!nextExpanded && button && panel.current?.contains(button.ownerDocument.activeElement)) {
      button.focus({ preventScroll: true });
    }
  }, [trigger]);
  const [expanded, setExpanded] = useReportReaderChoice(storageKey, true, reportToggleChoices, focusBeforeCollapse);
  const summaryId = !expanded && collapsedSummary ? `${id}-summary` : undefined;

  return (
    <>
      <Button
        ref={trigger}
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={expanded}
        aria-controls={id}
        aria-describedby={summaryId}
        onClick={() => setExpanded(!expanded)}
      >
        {label}
        <ChevronDownIcon aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
      </Button>
      {summaryId && (
        <span id={summaryId} className="wrap-anywhere min-w-0 text-muted-foreground text-xs">
          {collapsedSummary}
        </span>
      )}
      <div
        id={id}
        ref={panel}
        hidden={!expanded}
        className={expanded ? "flex flex-wrap items-center gap-2" : undefined}
      >
        {children}
      </div>
    </>
  );
}

function ReportPreview({
  report,
  allowLinks,
  titleId,
  preview,
  previewId,
  sectionNumber,
  onSectionLinkConsumed,
  onHidePreview,
  onFocusPreview,
  markedPosition,
  onReadingMarkChange,
  onCopySection,
  onCopyOutline,
  onDownloadOutline,
  onPrintOutline,
  onCopySectionLink,
  onDownloadSection,
  onPrintSection,
}: {
  report: string;
  allowLinks: boolean;
  titleId: string;
  preview: React.RefObject<HTMLElement | null>;
  previewId: string;
  sectionNumber?: number;
  onSectionLinkConsumed?: () => void;
  onHidePreview: () => void;
  onFocusPreview: () => void;
  markedPosition: ReportReadingMark | null;
  onReadingMarkChange: (position: ReportReadingMark | null) => void;
  onCopySection: (text: string, trigger: HTMLButtonElement) => void;
  onCopyOutline: (text: string, trigger: HTMLButtonElement, kind: "outline" | "matching outline headings") => void;
  onDownloadOutline: (text: string, kind: ReportOutlineKind) => void;
  onPrintOutline: (text: string, kind: ReportOutlineKind) => void;
  onCopySectionLink: (number: number, trigger: HTMLButtonElement) => void;
  onDownloadSection: (text: string, sectionNumber: number) => void;
  onPrintSection: (text: string, sectionNumber: number) => void;
}) {
  const selectId = React.useId();
  const blockSelectId = React.useId();
  const blockTypeSelectId = React.useId();
  const sectionFilterId = React.useId();
  const sectionFilterJumpHintId = React.useId();
  const readingMarkDescriptionId = React.useId();
  const subsectionsHintId = React.useId();
  const textSizeId = React.useId();
  const findShortcutDescriptionId = React.useId();
  const hideShortcutDescriptionId = React.useId();
  const sectionShortcutDescriptionId = React.useId();
  const tableScrollHintId = React.useId();
  const outlineTrigger = React.useRef<HTMLButtonElement>(null);
  const outlineReturnButton = React.useRef<HTMLButtonElement>(null);
  const sectionFilterInput = React.useRef<HTMLInputElement>(null);
  const sectionSelect = React.useRef<HTMLSelectElement>(null);
  const queryInput = React.useRef<HTMLInputElement>(null);
  const blockPicker = React.useRef<HTMLDivElement>(null);
  const blockSelect = React.useRef<HTMLSelectElement>(null);
  const blockTypeSelect = React.useRef<HTMLSelectElement>(null);
  const blockNavigation = React.useRef<HTMLDivElement>(null);
  const showCodeBlocksButton = React.useRef<HTMLButtonElement>(null);
  const resetReadingButton = React.useRef<HTMLButtonElement>(null);
  const undoReadingButton = React.useRef<HTMLButtonElement>(null);
  const markReadingButton = React.useRef<HTMLButtonElement>(null);
  const undoReadingMarkButton = React.useRef<HTMLButtonElement>(null);
  const workspaceShortcutsEnabled = usePreferencesStore((state) => state.workspaceShortcutsEnabled);
  const singleKeyShortcutsEnabled = usePreferencesStore((state) => state.singleKeyShortcutsEnabled);
  const shortcutHintId = workspaceShortcutsEnabled && singleKeyShortcutsEnabled ? findShortcutDescriptionId : undefined;
  const [findExpanded, setFindExpanded] = React.useState(true);
  const [expanded, setExpanded] = useReportReaderChoice(REPORT_PREVIEW_EXPANDED_KEY, false, reportToggleChoices);
  const [wrapCode, setWrapCode] = useReportReaderChoice(REPORT_WRAP_CODE_LINES_KEY, false, reportToggleChoices);
  const [limitCodeHeight, setLimitCodeHeight] = useReportReaderChoice(
    REPORT_LIMIT_CODE_HEIGHT_KEY,
    false,
    reportToggleChoices,
  );
  const focusBeforeCodeVisibilityChange = React.useCallback(
    (next: boolean) => {
      const container = preview.current;
      if (!container) return;
      const focused = container.ownerDocument.activeElement;
      if (!next) {
        if (showCodeBlocksButton.current && focused === showCodeBlocksButton.current) {
          container.focus({ preventScroll: true });
        }
        return;
      }
      if (container.contains(focused?.closest("pre") ?? null)) {
        container.focus({ preventScroll: true });
      } else if (blockPicker.current?.contains(focused)) {
        const visibleTables = container.querySelectorAll("[data-report-table-scroll]").length;
        if (visibleTables === 0) container.focus({ preventScroll: true });
        else if (
          focused === blockTypeSelect.current ||
          (visibleTables === 1 && blockNavigation.current?.contains(focused))
        ) {
          blockSelect.current?.focus({ preventScroll: true });
        }
      }
    },
    [preview],
  );
  const [hideCodeBlocks, setHideCodeBlocks] = useReportReaderChoice(
    REPORT_HIDE_CODE_BLOCKS_KEY,
    false,
    reportToggleChoices,
    focusBeforeCodeVisibilityChange,
  );
  const [keepTableHeaders, setKeepTableHeaders] = useReportReaderChoice(
    REPORT_KEEP_TABLE_HEADERS_KEY,
    false,
    reportToggleChoices,
  );
  const [keepFirstTableColumn, setKeepFirstTableColumn] = useReportReaderChoice(
    REPORT_KEEP_FIRST_TABLE_COLUMN_KEY,
    false,
    reportToggleChoices,
  );
  const [shadeTableRows, setShadeTableRows] = useReportReaderChoice(
    REPORT_SHADE_TABLE_ROWS_KEY,
    false,
    reportToggleChoices,
  );
  const [wrapTableText, setWrapTableText] = useReportReaderChoice(
    REPORT_WRAP_TABLE_TEXT_KEY,
    false,
    reportToggleChoices,
  );
  const [wrapLongText, setWrapLongText] = useReportReaderChoice(REPORT_WRAP_LONG_TEXT_KEY, false, reportToggleChoices);
  const [textSize, setTextSize] = useReportReaderChoice(REPORT_TEXT_SIZE_KEY, "standard", reportTextSizeValues);
  const [serifText, setSerifText] = useReportReaderChoice(REPORT_SERIF_TEXT_KEY, false, reportToggleChoices);
  const [rightToLeftText, setRightToLeftText] = useReportReaderChoice(
    REPORT_RIGHT_TO_LEFT_TEXT_KEY,
    false,
    reportToggleChoices,
  );
  const [limitLineWidth, setLimitLineWidth] = useReportReaderChoice(
    REPORT_LIMIT_LINE_WIDTH_KEY,
    false,
    reportToggleChoices,
  );
  const [extraLineSpacing, setExtraLineSpacing] = useReportReaderChoice(
    REPORT_EXTRA_LINE_SPACING_KEY,
    false,
    reportToggleChoices,
  );
  const [extraParagraphSpacing, setExtraParagraphSpacing] = useReportReaderChoice(
    REPORT_EXTRA_PARAGRAPH_SPACING_KEY,
    false,
    reportToggleChoices,
  );
  const [extraLetterSpacing, setExtraLetterSpacing] = useReportReaderChoice(
    REPORT_EXTRA_LETTER_SPACING_KEY,
    false,
    reportToggleChoices,
  );
  const [emphasizeHeadings, setEmphasizeHeadings] = useReportReaderChoice(
    REPORT_EMPHASIZE_HEADINGS_KEY,
    false,
    reportToggleChoices,
  );
  const [highContrast, setHighContrast] = useReportReaderChoice(REPORT_HIGH_CONTRAST_KEY, false, reportToggleChoices);
  const [reportBlocks, setReportBlocks] = React.useState<ReportBlock[]>([]);
  const [hasWideTable, setHasWideTable] = React.useState(false);
  const [blockTypeFilter, setBlockTypeFilter] = React.useState<ReportBlockTypeFilter>("all");
  const [selectedBlockIndex, setSelectedBlockIndex] = React.useState("");
  const [blockJumpStatus, setBlockJumpStatus] = React.useState("");
  const [outline, setOutline] = React.useState<ReportSection[] | null>(null);
  const sections = outline ?? [];
  const [sectionFilter, setSectionFilter] = React.useState("");
  const [matchSectionPhrase, setMatchSectionPhrase] = React.useState(false);
  const [includeParentHeadings, setIncludeParentHeadings] = React.useState(false);
  const [topLevelOnly, setTopLevelOnly] = React.useState(false);
  const [selectedSection, setSelectedSection] = React.useState("");
  const [includeSubsections, setIncludeSubsections] = React.useState(false);
  const [jumpHistory, setJumpHistory] = React.useState(emptyReportJumpHistory);
  const [readingMarkStatus, setReadingMarkStatus] = React.useState("");
  const [readingMarkUndo, setReadingMarkUndo] = React.useState<{ previous: ReportReadingMark | null } | null>(null);
  const readingMarkDescription = markedPosition ? formatReadingMark(markedPosition) : undefined;
  const [readingSettingsUndo, setReadingSettingsUndo] = React.useState<ReportReadingSettingsUndo | null>(null);
  const codeBlockCount = reportBlocks.filter(({ kind }) => kind === "Code block").length;
  const hasCodeBlocks = codeBlockCount > 0;
  const hasTables = reportBlocks.some(({ kind }) => kind === "Table");
  const hasVisibleCodeBlocks = hasCodeBlocks && !hideCodeBlocks;
  const canFilterBlocks = hasTables && hasVisibleCodeBlocks;
  const activeBlockType = canFilterBlocks ? blockTypeFilter : "all";
  const visibleBlocks = hideCodeBlocks ? reportBlocks.filter(({ kind }) => kind === "Table") : reportBlocks;
  const filteredBlocks =
    activeBlockType === "all" ? visibleBlocks : visibleBlocks.filter(({ kind }) => kind === activeBlockType);
  const blockGroups = new Map<ReportSection | null, ReportBlock[]>();
  for (const block of filteredBlocks) {
    const group = blockGroups.get(block.section);
    if (group) group.push(block);
    else blockGroups.set(block.section, [block]);
  }
  const filteredBlockIndex = filteredBlocks.findIndex(({ index }) => String(index) === selectedBlockIndex);
  const selectedBlock = filteredBlocks[filteredBlockIndex];
  const previousBlock = filteredBlocks[filteredBlockIndex - 1];
  const nextBlock = filteredBlocks[filteredBlockIndex + 1];
  const blockPickerCount =
    filteredBlocks.length === visibleBlocks.length
      ? `${visibleBlocks.length} ${visibleBlocks.length === 1 ? "block" : "blocks"}`
      : `${filteredBlocks.length} of ${visibleBlocks.length} blocks`;
  const blockPickerSummary = selectedBlock ? `${blockPickerCount} · ${selectedBlock.label} selected` : blockPickerCount;
  const selectedIndex = selectedSection === "" ? -1 : Number(selectedSection);
  const filterTerms = getSectionFilterTerms(sectionFilter, matchSectionPhrase);
  const hasSectionFilter = filterTerms.length > 0;
  // Skip a leading Markdown H1 when finding the section level. Another H1 still makes that level eligible.
  const sectionHeadings = sections[0]?.level === REPORT_PREVIEW_FIRST_HEADING_LEVEL ? sections.slice(1) : sections;
  const topLevel = sectionHeadings.reduce((shallowest, section) => Math.min(shallowest, section.level), 6);
  const hasNestedSections = sectionHeadings.some((section) => section.level > topLevel);
  const hasParentHeadings = sections.some(({ parent }) => parent !== null);
  const topLevelFilter = topLevelOnly && hasNestedSections;
  const isOutlineFiltered = hasSectionFilter || topLevelFilter;
  const filteredSections = isOutlineFiltered
    ? sections.filter(
        (section) =>
          (!topLevelFilter || section.level === topLevel) &&
          matchesSectionFilter(section, filterTerms, includeParentHeadings),
      )
    : sections;
  const noSectionsMatch = filteredSections.length === 0;
  const canJumpToFilteredSection = hasSectionFilter && !noSectionsMatch;
  let sectionFilterStatus = "";
  if (isOutlineFiltered) {
    sectionFilterStatus = noSectionsMatch
      ? "No sections match."
      : `${filteredSections.length} of ${sections.length} sections`;
  }
  const selected = sections[selectedIndex];
  const visibleIndex = filteredSections.findIndex((section) => section.index === selectedIndex);
  const visibleSelection = filteredSections[visibleIndex];
  const selectedHeading = visibleSelection?.heading;
  const followingSection = sections[selectedIndex + 1];
  const canIncludeSubsections = Boolean(
    visibleSelection && followingSection && followingSection.sourceLevel > visibleSelection.sourceLevel,
  );
  let sectionEndHeading = visibleSelection ? followingSection?.heading : undefined;
  if (visibleSelection && includeSubsections && canIncludeSubsections) {
    sectionEndHeading = sections.find(
      ({ index, sourceLevel }) => index > selectedIndex && sourceLevel <= visibleSelection.sourceLevel,
    )?.heading;
  }
  const previousSection = visibleIndex > 0 ? filteredSections[visibleIndex - 1] : undefined;
  const nextSection = filteredSections[visibleIndex + 1];
  const sectionShortcutsEnabled = Boolean(shortcutHintId && sections.length > 1 && filteredSections.length);
  const previewShortcutHints =
    [
      shortcutHintId,
      workspaceShortcutsEnabled && hideShortcutDescriptionId,
      sectionShortcutsEnabled && sectionShortcutDescriptionId,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const previewShortcutKeys =
    [
      workspaceShortcutsEnabled && "Escape",
      sectionShortcutsEnabled && REPORT_PREVIOUS_SECTION_KEY,
      sectionShortcutsEnabled && REPORT_NEXT_SECTION_KEY,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const hasCustomReadingSettings =
    expanded ||
    wrapCode ||
    limitCodeHeight ||
    hideCodeBlocks ||
    keepTableHeaders ||
    keepFirstTableColumn ||
    shadeTableRows ||
    wrapTableText ||
    wrapLongText ||
    textSize !== "standard" ||
    serifText ||
    rightToLeftText ||
    limitLineWidth ||
    extraLineSpacing ||
    extraParagraphSpacing ||
    extraLetterSpacing ||
    emphasizeHeadings ||
    highContrast;

  const discardReadingSettingsUndo = React.useCallback(() => {
    const undo = undoReadingButton.current;
    if (undo && undo.ownerDocument.activeElement === undo) resetReadingButton.current?.focus({ preventScroll: true });
    setReadingSettingsUndo(null);
  }, []);

  const discardReadingMarkUndo = React.useCallback(() => {
    const undo = undoReadingMarkButton.current;
    if (undo && undo.ownerDocument.activeElement === undo) markReadingButton.current?.focus({ preventScroll: true });
    setReadingMarkUndo(null);
  }, []);

  React.useLayoutEffect(() => {
    if (!readingSettingsUndo) return;
    if (hasCustomReadingSettings) {
      discardReadingSettingsUndo();
      return;
    }

    function handleStorage(event: StorageEvent) {
      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }

      const changed = reportReadingStorageKeys.some(
        (key, index) =>
          (event.key === null || event.key === key) &&
          normalizeStoredReportReadingSetting(key, event.newValue) !== readingSettingsUndo?.storage[index],
      );
      if (changed) discardReadingSettingsUndo();
    }

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [readingSettingsUndo, hasCustomReadingSettings, discardReadingSettingsUndo]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Read the rendered report again when its content changes.
  React.useLayoutEffect(() => {
    const container = preview.current;
    if (!container) return;
    const headings = container.querySelectorAll<HTMLHeadingElement>("h1, h2, h3, h4, h5, h6");
    const visibleHeadings: Pick<ReportSection, "heading" | "label">[] = [];
    const counts = new Map<string, number>();
    for (const heading of headings) {
      const label = heading.textContent.trim().replace(/\s+/g, " ");
      if (!label || heading.closest('[hidden], [aria-hidden="true"], .sr-only')) continue;
      visibleHeadings.push({ heading, label });
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    const occurrences = new Map<string, number>();
    const ancestors: ReportSection[] = [];
    const nextSections = visibleHeadings.map(({ heading, label }, index) => {
      const count = counts.get(label) ?? 0;
      const occurrence = (occurrences.get(label) ?? 0) + 1;
      occurrences.set(label, occurrence);
      const optionLabel = count > 1 ? `${label} (${occurrence} of ${count})` : label;
      const level = Number(heading.tagName.slice(1));
      const sourceLevel = Number(heading.dataset?.markdownHeadingLevel ?? level);
      let previousSibling: ReportSection | undefined;
      while (ancestors.length && ancestors[ancestors.length - 1].sourceLevel >= sourceLevel) {
        const ancestor = ancestors.pop();
        if (ancestor?.sourceLevel === sourceLevel) previousSibling = ancestor;
      }
      const section: ReportSection = {
        id: `${occurrence}:${label}`,
        heading,
        label: optionLabel,
        index,
        normalizedLabel: normalizeSectionFilter(optionLabel),
        level,
        sourceLevel,
        parent: ancestors.at(-1) ?? null,
        previousSibling: null,
        nextSibling: null,
      };
      if (previousSibling && previousSibling.parent === section.parent) {
        previousSibling.nextSibling = section;
        section.previousSibling = previousSibling;
      }
      ancestors.push(section);
      return section;
    });

    const blockCounts = { Table: 0, "Code block": 0 };
    const blocks: ReportBlock[] = [];
    let sectionIndex = -1;
    for (const element of container.querySelectorAll<HTMLElement>("pre, [data-report-table-scroll]")) {
      // Headings and blocks are in document order, so each heading only needs to be passed once.
      while (
        sectionIndex + 1 < nextSections.length &&
        (nextSections[sectionIndex + 1].heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      ) {
        sectionIndex += 1;
      }
      const kind = element.tagName === "PRE" ? "Code block" : "Table";
      blockCounts[kind] += 1;
      blocks.push({
        element,
        index: blocks.length,
        kind,
        label: `${kind} ${blockCounts[kind]}`,
        sizeLabel: getReportBlockSizeLabel(element, kind),
        section: nextSections[sectionIndex] ?? null,
      });
    }
    const focused = container.ownerDocument.activeElement;
    const filterWillHide = blockCounts.Table === 0 || blockCounts["Code block"] === 0;
    const visibleBlockCount = hideCodeBlocks ? blockCounts.Table : blocks.length;
    if (
      (visibleBlockCount === 0 && blockPicker.current?.contains(focused)) ||
      (filterWillHide && focused && focused === blockTypeSelect.current) ||
      (visibleBlockCount < 2 && blockNavigation.current?.contains(focused))
    ) {
      const focusTarget = visibleBlockCount > 0 ? (blockSelect.current ?? container) : container;
      focusTarget.focus({ preventScroll: true });
    } else if (blockCounts["Code block"] === 0 && focused && focused === showCodeBlocksButton.current) {
      container.focus({ preventScroll: true });
    }
    if (nextSections.length === 0 && focused && focused === outlineReturnButton.current) {
      container.focus({ preventScroll: true });
    }
    setReportBlocks(blocks);
    setSelectedBlockIndex("");
    setBlockJumpStatus("");
    setOutline(nextSections);
    setSectionFilter("");
    setSelectedSection("");
    setIncludeSubsections(false);
    setJumpHistory(emptyReportJumpHistory);
    setReadingMarkStatus("");
    discardReadingMarkUndo();
  }, [preview, report, discardReadingMarkUndo]);

  React.useLayoutEffect(() => {
    if (blockTypeFilter !== activeBlockType) setBlockTypeFilter(activeBlockType);
    if (selectedBlockIndex !== "" && !selectedBlock) {
      setSelectedBlockIndex("");
      setBlockJumpStatus("");
    }
  }, [activeBlockType, blockTypeFilter, selectedBlock, selectedBlockIndex]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The rendered scroll regions can change when the report does.
  React.useLayoutEffect(() => {
    const container = preview.current;
    if (container) {
      return observeReportScrollRegions(container, limitCodeHeight && !hideCodeBlocks, keepFirstTableColumn, {
        id: tableScrollHintId,
        onChange: setHasWideTable,
      });
    }
  }, [preview, report, limitCodeHeight, hideCodeBlocks, keepFirstTableColumn, tableScrollHintId]);

  function chooseSection(next: string) {
    if (next !== selectedSection) setIncludeSubsections(false);
    setSelectedSection(next);
  }

  function changeSectionFilter(next: string, matchPhrase = matchSectionPhrase, includeParents = includeParentHeadings) {
    setSectionFilter(next);
    if (selected && !matchesSectionFilter(selected, getSectionFilterTerms(next, matchPhrase), includeParents)) {
      chooseSection("");
    }
  }

  function changeSectionPhrase(next: boolean) {
    setMatchSectionPhrase(next);
    changeSectionFilter(sectionFilter, next);
  }

  function changeIncludeParentHeadings(next: boolean) {
    setIncludeParentHeadings(next);
    changeSectionFilter(sectionFilter, matchSectionPhrase, next);
  }

  function changeTopLevelOnly(next: boolean) {
    setTopLevelOnly(next);
    if (next && selected && selected.level !== topLevel) chooseSection("");
  }

  function clearSectionFilter() {
    sectionFilterInput.current?.focus({ preventScroll: true });
    setSectionFilter("");
  }

  function focusReportOutline() {
    const trigger = outlineTrigger.current;
    if (!trigger) return;
    const target =
      trigger.getAttribute("aria-expanded") === "true"
        ? (sectionFilterInput.current ?? sectionSelect.current ?? trigger)
        : trigger;
    target.focus();
  }

  function handleSectionFilterKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
    const clearFilter = event.key === "Escape" && !event.shiftKey && Boolean(sectionFilter);
    let section: ReportSection | undefined;
    if (event.key === "Enter" && !event.repeat && canJumpToFilteredSection) {
      section = event.shiftKey ? filteredSections.at(-1) : filteredSections[0];
    }
    if (!clearFilter && !section) return;

    event.preventDefault();
    event.stopPropagation();
    if (section) navigateToSection(section);
    else clearSectionFilter();
  }

  function jumpToHeading(heading: HTMLHeadingElement | undefined, from?: ReportScrollPosition) {
    const container = preview.current;
    if (!container || !heading || !container.contains(heading)) return;

    if (from) container.scrollLeft = from.left;
    const offset = heading.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientTop;
    jumpPreviewTo(container, container.scrollTop + offset, from);
    heading.tabIndex = -1;
    focusReportPreview(container, heading);
  }

  function navigateToSection(section: ReportSection | undefined, onNavigate?: () => void) {
    const container = preview.current;
    if (!container || !section || !container.contains(section.heading)) return;

    const from = { top: container.scrollTop, left: container.scrollLeft };
    // A scoped Find may scroll while applying the new section. Align the heading after it updates.
    flushSync(() => {
      if (!matchesSectionFilter(section, filterTerms, includeParentHeadings)) setSectionFilter("");
      if (topLevelFilter && section.level !== topLevel) setTopLevelOnly(false);
      chooseSection(String(section.index));
      onNavigate?.();
    });
    jumpToHeading(section.heading, from);
  }

  const followSectionLink = React.useEffectEvent((section: ReportSection | undefined) => {
    if (section) navigateToSection(section, onSectionLinkConsumed);
    else onSectionLinkConsumed?.();
  });

  React.useLayoutEffect(() => {
    if (sectionNumber === undefined || outline === null) return;
    const frame = window.requestAnimationFrame(() => followSectionLink(outline[sectionNumber - 1]));
    return () => window.cancelAnimationFrame(frame);
  }, [outline, sectionNumber]);

  function getSelectedSectionText() {
    const container = preview.current;
    const heading = selectedHeading;
    if (!container || !heading || !container.contains(heading)) return;
    if (
      sectionEndHeading &&
      (!container.contains(sectionEndHeading) ||
        !(heading.compareDocumentPosition(sectionEndHeading) & Node.DOCUMENT_POSITION_FOLLOWING))
    ) {
      return;
    }

    return readCompleteReportText(container, () => readSectionText(container, heading, sectionEndHeading));
  }

  function copySection(trigger: HTMLButtonElement) {
    const text = getSelectedSectionText();
    if (text !== undefined) onCopySection(text, trigger);
  }

  function getOutlineText(outlineSections = sections) {
    const baseLevel = sections.reduce((shallowest, section) => Math.min(shallowest, section.level), 6);
    return outlineSections.map(({ label, level }) => `${"  ".repeat(level - baseLevel)}${label}`).join("\n");
  }

  function downloadSection() {
    const text = getSelectedSectionText();
    if (text !== undefined) onDownloadSection(text, selectedIndex + 1);
  }

  function printSection() {
    const text = getSelectedSectionText();
    if (text) onPrintSection(text, selectedIndex + 1);
  }

  function jumpToPreviewEdge(edge: "top" | "end") {
    const container = preview.current;
    if (!container) return;
    const destination = edge === "top" ? 0 : Math.max(0, container.scrollHeight - container.clientHeight);
    jumpPreviewTo(container, destination);
    focusReportPreview(container);
  }

  function jumpToBlock(block: ReportBlock | undefined, stayInPicker = false) {
    const container = preview.current;
    if (!container || !block || !container.contains(block.element)) return;

    const from = { top: container.scrollTop, left: container.scrollLeft };
    if (block !== selectedBlock) {
      // Let block-scoped Find update before aligning the block and recording the original position.
      flushSync(() => setSelectedBlockIndex(String(block.index)));
    }
    const offset =
      block.element.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientTop;
    container.scrollLeft = 0;
    jumpPreviewTo(container, container.scrollTop + offset, from);
    if (!stayInPicker) focusReportPreview(container);
    setBlockJumpStatus(`At ${block.label.toLowerCase()}.`);
  }

  function jumpToReadingPercentage(percentage: number) {
    const container = preview.current;
    if (!container) return;
    const scrollRange = container.scrollHeight - container.clientHeight;
    if (scrollRange <= 0) return;

    jumpPreviewTo(container, (scrollRange * percentage) / 100);
    focusReportPreview(container);
  }

  function jumpPreviewTo(
    container: HTMLElement,
    top: number,
    position: ReportScrollPosition = { top: container.scrollTop, left: container.scrollLeft },
  ) {
    container.scrollTop = top;
    if (container.scrollTop !== position.top || container.scrollLeft !== position.left) {
      setJumpHistory(({ previous }) => ({
        previous: [...previous, position].slice(-REPORT_JUMP_HISTORY_LIMIT),
        next: [],
      }));
    }
  }

  function returnToRecordedPosition(direction: keyof ReportJumpHistory) {
    const container = preview.current;
    const positions = jumpHistory[direction];
    const position = positions.at(-1);
    if (!container || !position) return;

    const from = { top: container.scrollTop, left: container.scrollLeft };
    const otherDirection = direction === "previous" ? "next" : "previous";
    container.scrollTop = position.top;
    container.scrollLeft = position.left;
    setJumpHistory({
      ...jumpHistory,
      [direction]: positions.slice(0, -1),
      [otherDirection]: [...jumpHistory[otherDirection], from],
    });
    focusReportPreview(container);
  }

  function recordReadingMarkChange(next: ReportReadingMark | null, message: string) {
    setReadingMarkUndo({ previous: markedPosition });
    onReadingMarkChange(next);
    setReadingMarkStatus(message);
  }

  function markReadingPosition() {
    const container = preview.current;
    if (!container) return;
    const percentage = getReportReadingPercentage(container);
    const section = percentage === null ? null : getReportReadingSection(container, sections);
    const next = {
      top: container.scrollTop,
      left: container.scrollLeft,
      percentage,
      sectionLabel: section?.label ?? null,
    };
    if (
      markedPosition?.top === next.top &&
      markedPosition.left === next.left &&
      markedPosition.percentage === next.percentage &&
      markedPosition.sectionLabel === next.sectionLabel
    ) {
      return;
    }
    recordReadingMarkChange(next, markedPosition ? "Reading mark updated." : "Reading position marked.");
  }

  function returnToMarkedPosition() {
    const container = preview.current;
    if (!container || !markedPosition) return;
    const from = { top: container.scrollTop, left: container.scrollLeft };
    container.scrollLeft = markedPosition.left;
    jumpPreviewTo(container, markedPosition.top, from);
    focusReportPreview(container);
  }

  function clearReadingMark() {
    if (!markedPosition) return;
    recordReadingMarkChange(null, "Reading mark cleared.");
  }

  function undoReadingMarkChange() {
    if (!readingMarkUndo) return;
    discardReadingMarkUndo();
    onReadingMarkChange(readingMarkUndo.previous);
    setReadingMarkStatus(readingMarkUndo.previous ? "Reading mark restored." : "Reading mark removed.");
  }

  function handlePreviewShortcut(event: React.KeyboardEvent<HTMLElement>) {
    const container = event.currentTarget;
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      container.isContentEditable ||
      container.ownerDocument.activeElement !== event.target
    ) {
      return;
    }

    if (
      sectionShortcutsEnabled &&
      !event.shiftKey &&
      (event.key === REPORT_PREVIOUS_SECTION_KEY || event.key === REPORT_NEXT_SECTION_KEY)
    ) {
      const selection = container.ownerDocument.getSelection();
      if (
        selection &&
        !selection.isCollapsed &&
        (container.contains(selection.anchorNode) || container.contains(selection.focusNode))
      ) {
        return;
      }

      const fromPreview = event.target === container;
      const current = fromPreview
        ? getReportReadingSection(container, sections)
        : sections.find(({ heading }) => heading === event.target && !heading.isContentEditable);
      if (!fromPreview && !current) return;

      const index = current?.index ?? -1;
      const destination =
        event.key === REPORT_PREVIOUS_SECTION_KEY
          ? filteredSections.findLast((section) => section.index < index)
          : filteredSections.find((section) => section.index > index);
      if (!destination) return;

      event.preventDefault();
      event.stopPropagation();
      navigateToSection(destination);
      return;
    }

    if (event.target !== container) return;
    if (event.key === "Escape" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      onHidePreview();
      return;
    }

    const input = queryInput.current;
    if (event.key !== REPORT_FIND_SHORTCUT_KEY || !shortcutHintId || !input) return;
    event.preventDefault();
    if (!findExpanded) flushSync(() => setFindExpanded(true));
    input.focus();
  }

  function applyReadingSettings(settings: ReportReadingSettings) {
    setExpanded(settings.expanded);
    setWrapCode(settings.wrapCode);
    setLimitCodeHeight(settings.limitCodeHeight);
    setHideCodeBlocks(settings.hideCodeBlocks);
    setKeepTableHeaders(settings.keepTableHeaders);
    setKeepFirstTableColumn(settings.keepFirstTableColumn);
    setShadeTableRows(settings.shadeTableRows);
    setWrapTableText(settings.wrapTableText);
    setWrapLongText(settings.wrapLongText);
    setTextSize(settings.textSize);
    setSerifText(settings.serifText);
    setRightToLeftText(settings.rightToLeftText);
    setLimitLineWidth(settings.limitLineWidth);
    setExtraLineSpacing(settings.extraLineSpacing);
    setExtraParagraphSpacing(settings.extraParagraphSpacing);
    setExtraLetterSpacing(settings.extraLetterSpacing);
    setEmphasizeHeadings(settings.emphasizeHeadings);
    setHighContrast(settings.highContrast);
  }

  function resetReadingSettings() {
    if (!hasCustomReadingSettings) return;
    const settings = {
      expanded,
      wrapCode,
      limitCodeHeight,
      hideCodeBlocks,
      keepTableHeaders,
      keepFirstTableColumn,
      shadeTableRows,
      wrapTableText,
      wrapLongText,
      textSize,
      serifText,
      rightToLeftText,
      limitLineWidth,
      extraLineSpacing,
      extraParagraphSpacing,
      extraLetterSpacing,
      emphasizeHeadings,
      highContrast,
    };
    applyReadingSettings(defaultReportReadingSettings);
    setReadingSettingsUndo({ settings, storage: readReportReadingSettingsStorage() });
  }

  function undoReadingSettingsReset() {
    if (!readingSettingsUndo) return;
    discardReadingSettingsUndo();
    if (
      hasCustomReadingSettings ||
      readReportReadingSettingsStorage().some((value, index) => value !== readingSettingsUndo.storage[index])
    ) {
      toast.info("Reading settings changed before they could be restored.");
      return;
    }

    applyReadingSettings(readingSettingsUndo.settings);
    toast.success("Reading settings restored.");
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {sections.length > 0 && (
          <ReportControlsDisclosure
            storageKey={REPORT_OUTLINE_EXPANDED_KEY}
            label="Report outline"
            triggerRef={outlineTrigger}
          >
            {sections.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={sectionFilterId} className="font-medium text-sm">
                  Filter sections
                </label>
                <div className="relative w-36 min-w-0 max-w-full">
                  <Input
                    id={sectionFilterId}
                    ref={sectionFilterInput}
                    type="search"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full appearance-none pe-8 [&::-webkit-search-cancel-button]:hidden"
                    value={sectionFilter}
                    aria-controls={selectId}
                    aria-describedby={canJumpToFilteredSection ? sectionFilterJumpHintId : undefined}
                    aria-keyshortcuts={canJumpToFilteredSection ? "Enter Shift+Enter" : undefined}
                    title={canJumpToFilteredSection ? sectionFilterJumpHint : undefined}
                    onChange={(event) => changeSectionFilter(event.currentTarget.value)}
                    onKeyDown={handleSectionFilterKeyDown}
                  />
                  {sectionFilter && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="absolute end-1 top-1/2 -translate-y-1/2 text-muted-foreground"
                      aria-label="Clear section filter"
                      title="Clear section filter"
                      onClick={clearSectionFilter}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  )}
                </div>
                {canJumpToFilteredSection && (
                  <span id={sectionFilterJumpHintId} className="sr-only">
                    {sectionFilterJumpHint}
                  </span>
                )}
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={selectId}
                  pressed={matchSectionPhrase}
                  onPressedChange={changeSectionPhrase}
                >
                  Match section phrase
                </Toggle>
                {hasParentHeadings && (
                  <Toggle
                    size="sm"
                    variant="outline"
                    aria-controls={selectId}
                    aria-description="Matches words in each section heading or any of its parent headings."
                    pressed={includeParentHeadings}
                    onPressedChange={changeIncludeParentHeadings}
                  >
                    Include parent headings
                  </Toggle>
                )}
                {hasNestedSections && (
                  <Toggle
                    size="sm"
                    variant="outline"
                    aria-controls={selectId}
                    pressed={topLevelFilter}
                    onPressedChange={changeTopLevelOnly}
                  >
                    Top-level sections only
                  </Toggle>
                )}
                <output
                  aria-live="polite"
                  className={sectionFilterStatus ? "text-muted-foreground text-xs" : "sr-only"}
                >
                  {sectionFilterStatus}
                </output>
              </div>
            )}
            <label htmlFor={selectId} className="font-medium text-sm">
              Jump to section
            </label>
            <NativeSelect
              ref={sectionSelect}
              id={selectId}
              size="sm"
              className="w-56 min-w-0 max-w-full"
              value={selectedSection}
              disabled={noSectionsMatch}
              onChange={(event) => chooseSection(event.currentTarget.value)}
            >
              <NativeSelectOption value="" disabled>
                Select a section
              </NativeSelectOption>
              {filteredSections.map(({ id, label, index }) => (
                <NativeSelectOption key={id} value={String(index)}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!selectedHeading}
              onClick={() => jumpToHeading(selectedHeading)}
            >
              Go
            </Button>
            {sections.length > 1 && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  disabled={!previousSection}
                  onClick={() => navigateToSection(previousSection)}
                >
                  Previous section
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  disabled={!nextSection}
                  onClick={() => navigateToSection(nextSection)}
                >
                  Next section
                </Button>
              </>
            )}
            {canIncludeSubsections && (
              <>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-describedby={subsectionsHintId}
                  pressed={includeSubsections}
                  onPressedChange={setIncludeSubsections}
                >
                  Include subsections
                </Toggle>
                <span id={subsectionsHintId} className="sr-only">
                  Applies to section copy, download, print, and section-only Find.
                </span>
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!selectedHeading}
              onClick={(event) => copySection(event.currentTarget)}
            >
              Copy section text
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={!selectedHeading} onClick={downloadSection}>
              Download section text
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={!selectedHeading} onClick={printSection}>
              Print section
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!selectedHeading}
              onClick={(event) => {
                if (selectedHeading && preview.current?.contains(selectedHeading)) {
                  onCopySectionLink(selectedIndex + 1, event.currentTarget);
                }
              }}
            >
              Copy section link
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={(event) => onCopyOutline(getOutlineText(), event.currentTarget, "outline")}
            >
              Copy report outline
            </Button>
            {filteredSections.length < sections.length && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={noSectionsMatch}
                  onClick={(event) =>
                    onCopyOutline(getOutlineText(filteredSections), event.currentTarget, "matching outline headings")
                  }
                >
                  Copy matching outline headings
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={noSectionsMatch}
                  onClick={() => onDownloadOutline(getOutlineText(filteredSections), "matching-outline")}
                >
                  Download matching outline headings
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={noSectionsMatch}
                  onClick={() => onPrintOutline(getOutlineText(filteredSections), "matching-outline")}
                >
                  Print matching outline headings
                </Button>
              </>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => onDownloadOutline(getOutlineText(), "outline")}>
              Download report outline
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => onPrintOutline(getOutlineText(), "outline")}>
              Print report outline
            </Button>
          </ReportControlsDisclosure>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <ReportControlsDisclosure
            storageKey={REPORT_READING_CONTROLS_EXPANDED_KEY}
            label="Reading controls"
            collapsedSummary={readingMarkDescription}
          >
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={textSizeId} className="font-medium text-sm">
                Report text size
              </label>
              <NativeSelect
                id={textSizeId}
                size="sm"
                className="w-28 min-w-0 max-w-full"
                aria-controls={previewId}
                value={textSize}
                onChange={(event) => {
                  const next = reportTextSizeValues.find((value) => value === event.currentTarget.value);
                  if (next) setTextSize(next);
                }}
              >
                {reportTextSizes.map(({ label, value }) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={serifText}
              onPressedChange={setSerifText}
            >
              Serif report text
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={rightToLeftText}
              onPressedChange={setRightToLeftText}
            >
              Right-to-left report text
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={extraLineSpacing}
              onPressedChange={setExtraLineSpacing}
            >
              Extra line spacing
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={extraParagraphSpacing}
              onPressedChange={setExtraParagraphSpacing}
            >
              Extra paragraph spacing
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={extraLetterSpacing}
              onPressedChange={setExtraLetterSpacing}
            >
              Extra letter spacing
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={emphasizeHeadings}
              onPressedChange={setEmphasizeHeadings}
            >
              Emphasize report headings
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={highContrast}
              onPressedChange={setHighContrast}
            >
              High contrast report text
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={limitLineWidth}
              onPressedChange={setLimitLineWidth}
            >
              Limit line width
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={wrapLongText}
              onPressedChange={setWrapLongText}
            >
              Wrap long report text
            </Toggle>
            {hasCodeBlocks && (
              <>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  pressed={wrapCode}
                  onPressedChange={setWrapCode}
                >
                  Wrap code lines
                </Toggle>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  pressed={limitCodeHeight}
                  onPressedChange={setLimitCodeHeight}
                >
                  Limit code block height
                </Toggle>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  pressed={hideCodeBlocks}
                  onPressedChange={setHideCodeBlocks}
                >
                  Hide code blocks in preview
                </Toggle>
              </>
            )}
            {hasTables && (
              <>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  pressed={keepTableHeaders}
                  onPressedChange={setKeepTableHeaders}
                >
                  Keep table headers visible
                </Toggle>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  aria-description="In wide tables, pins the first column when there is room beside it to read other columns."
                  pressed={keepFirstTableColumn}
                  onPressedChange={setKeepFirstTableColumn}
                >
                  Keep first table column visible
                </Toggle>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  pressed={shadeTableRows}
                  onPressedChange={setShadeTableRows}
                >
                  Shade alternate table rows
                </Toggle>
                <Toggle
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  pressed={wrapTableText}
                  onPressedChange={setWrapTableText}
                >
                  Wrap table text
                </Toggle>
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-controls={previewId}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Compact preview" : "Expand preview"}
            </Button>
            <Button
              ref={resetReadingButton}
              type="button"
              size="sm"
              variant="ghost"
              className="aria-disabled:opacity-50"
              aria-controls={previewId}
              aria-disabled={!hasCustomReadingSettings}
              onClick={resetReadingSettings}
            >
              Reset reading settings
            </Button>
            {readingSettingsUndo && (
              <Button
                ref={undoReadingButton}
                type="button"
                size="sm"
                variant="outline"
                aria-controls={previewId}
                onClick={undoReadingSettingsReset}
              >
                Undo reading settings reset
              </Button>
            )}
            <Button
              ref={markReadingButton}
              type="button"
              size="sm"
              variant="outline"
              aria-controls={previewId}
              onClick={markReadingPosition}
            >
              Mark reading position
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="aria-disabled:opacity-50"
              aria-controls={previewId}
              aria-disabled={markedPosition === null}
              aria-describedby={readingMarkDescription ? readingMarkDescriptionId : undefined}
              onClick={returnToMarkedPosition}
            >
              Return to marked position
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="aria-disabled:opacity-50"
              aria-disabled={markedPosition === null}
              onClick={clearReadingMark}
            >
              Clear reading mark
            </Button>
            {readingMarkUndo && (
              <Button
                ref={undoReadingMarkButton}
                type="button"
                size="sm"
                variant="outline"
                onClick={undoReadingMarkChange}
              >
                Undo reading mark change
              </Button>
            )}
            {readingMarkDescription && (
              <p id={readingMarkDescriptionId} className="wrap-anywhere min-w-0 basis-full text-muted-foreground text-xs">
                {readingMarkDescription}
              </p>
            )}
            <p role="status" className="sr-only">
              {readingMarkStatus}
            </p>
          </ReportControlsDisclosure>
          {visibleBlocks.length > 0 && (
            <div ref={blockPicker} className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <ReportControlsDisclosure
                storageKey={REPORT_BLOCKS_EXPANDED_KEY}
                label="Report blocks"
                collapsedSummary={blockPickerSummary}
              >
                {canFilterBlocks && (
                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    <label htmlFor={blockTypeSelectId} className="font-medium text-sm">
                      Report block type
                    </label>
                    <NativeSelect
                      ref={blockTypeSelect}
                      id={blockTypeSelectId}
                      aria-controls={blockSelectId}
                      size="sm"
                      className="w-32 min-w-0 max-w-full"
                      value={activeBlockType}
                      onChange={(event) => setBlockTypeFilter(event.currentTarget.value as ReportBlockTypeFilter)}
                    >
                      <NativeSelectOption value="all">All</NativeSelectOption>
                      <NativeSelectOption value="Table">Tables</NativeSelectOption>
                      <NativeSelectOption value="Code block">Code blocks</NativeSelectOption>
                    </NativeSelect>
                  </div>
                )}
                <label htmlFor={blockSelectId} className="font-medium text-sm">
                  Jump to report block
                </label>
                <NativeSelect
                  ref={blockSelect}
                  id={blockSelectId}
                  title="Choose a table or code block to jump to it or limit Find results."
                  size="sm"
                  className="w-52 min-w-0 max-w-full"
                  value={selectedBlock ? selectedBlockIndex : ""}
                  onChange={(event) => {
                    setSelectedBlockIndex(event.currentTarget.value);
                    setBlockJumpStatus("");
                  }}
                >
                  <NativeSelectOption value="" disabled>
                    Select a block
                  </NativeSelectOption>
                  {Array.from(blockGroups, ([section, blocks]) => {
                    const options = blocks.map(({ index, label, sizeLabel }) => (
                      <NativeSelectOption key={label} value={String(index)}>
                        {label} · {sizeLabel}
                      </NativeSelectOption>
                    ));
                    return section ? (
                      <NativeSelectOptGroup key={section.id} label={section.label}>
                        {options}
                      </NativeSelectOptGroup>
                    ) : (
                      <React.Fragment key="before-first-section">{options}</React.Fragment>
                    );
                  })}
                </NativeSelect>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-controls={previewId}
                  disabled={!selectedBlock}
                  onClick={() => jumpToBlock(selectedBlock)}
                >
                  Go to block
                </Button>
                {visibleBlocks.length > 1 && (
                  <div ref={blockNavigation} className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="aria-disabled:opacity-50"
                      aria-controls={previewId}
                      aria-disabled={!previousBlock}
                      onClick={() => jumpToBlock(previousBlock, true)}
                    >
                      Previous block
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="aria-disabled:opacity-50"
                      aria-controls={previewId}
                      aria-disabled={!nextBlock}
                      onClick={() => jumpToBlock(nextBlock, true)}
                    >
                      Next block
                    </Button>
                  </div>
                )}
                <p role="status" className="sr-only">
                  {blockJumpStatus}
                </p>
              </ReportControlsDisclosure>
            </div>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-controls={previewId}
            onClick={() => jumpToPreviewEdge("top")}
          >
            Back to top
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-controls={previewId}
            onClick={() => jumpToPreviewEdge("end")}
          >
            Go to end
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="aria-disabled:opacity-50"
            aria-controls={previewId}
            aria-disabled={jumpHistory.previous.length === 0}
            onClick={() => returnToRecordedPosition("previous")}
          >
            Return to previous position
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="aria-disabled:opacity-50"
            aria-controls={previewId}
            aria-disabled={jumpHistory.next.length === 0}
            onClick={() => returnToRecordedPosition("next")}
          >
            Return to next position
          </Button>
        </div>
      </div>
      <ReportFind
        preview={preview}
        previewId={previewId}
        report={report}
        queryInput={queryInput}
        expanded={findExpanded}
        onExpandedChange={setFindExpanded}
        shortcutHintId={shortcutHintId}
        previewShortcutsEnabled={workspaceShortcutsEnabled}
        onFocusPreview={onFocusPreview}
        sections={sections}
        selectedHeading={selectedHeading}
        nextHeading={sectionEndHeading}
        selectedBlock={selectedBlock?.element}
        hideCodeBlocks={hideCodeBlocks}
      />
      <ReportReadingProgress
        preview={preview}
        previewId={previewId}
        sections={outline}
        onNavigateToSection={navigateToSection}
        onCopySectionLink={onCopySectionLink}
        onJumpToPercentage={jumpToReadingPercentage}
      />
      {hideCodeBlocks && hasCodeBlocks && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <p id={`${previewId}-hidden-code`} role="status">
            {codeBlockCount} {codeBlockCount === 1 ? "code block is" : "code blocks are"} hidden in this preview.
          </p>
          <Button
            ref={showCodeBlocksButton}
            type="button"
            size="xs"
            variant="outline"
            aria-controls={previewId}
            aria-describedby={`${previewId}-hidden-code`}
            onClick={() => setHideCodeBlocks(false)}
          >
            Show code blocks
          </Button>
        </div>
      )}
      {workspaceShortcutsEnabled && (
        <p id={hideShortcutDescriptionId} className="sr-only">
          Press Escape to hide the report preview.
        </p>
      )}
      {sectionShortcutsEnabled && (
        <p id={sectionShortcutDescriptionId} className="sr-only">
          Press the left bracket key for the previous section or the right bracket key for the next section.
        </p>
      )}
      {hasWideTable && (
        <p id={tableScrollHintId} className="mb-2 text-muted-foreground text-xs">
          Scroll wide tables sideways to see more columns.
          <span className="sr-only"> Use the Left and Right Arrow keys when the table has focus.</span>
        </p>
      )}
      <section
        id={previewId}
        ref={preview}
        dir={rightToLeftText ? "rtl" : undefined}
        data-keep-table-headers={keepTableHeaders || undefined}
        data-report-hide-code={hideCodeBlocks || undefined}
        aria-labelledby={titleId}
        aria-describedby={previewShortcutHints}
        aria-keyshortcuts={previewShortcutKeys}
        onKeyDown={workspaceShortcutsEnabled ? handlePreviewShortcut : undefined}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The independently scrollable preview needs keyboard focus for scrolling.
        tabIndex={0}
        className={cn(
          expanded ? "max-h-[85dvh]" : "max-h-[60vh]",
          "overflow-auto rounded-md border bg-muted/20 p-4 focus-visible:outline-2 focus-visible:outline-ring",
          "[&[data-report-hide-code]_pre]:hidden",
          highContrast && reportHighContrastPalette,
          "[&::highlight(superartex-report-match)]:bg-amber-200 [&::highlight(superartex-report-match)]:text-black [&::highlight(superartex-report-match)]:underline",
          "[&::highlight(superartex-report-matches)]:bg-sky-200 [&::highlight(superartex-report-matches)]:text-slate-950",
          "[&_[data-report-match]]:outline-2 [&_[data-report-match]]:outline-ring [&_[data-report-matches]:not([data-report-match])]:bg-sky-500/20",
          serifText && "[&>div]:font-serif",
          rightToLeftText && [
            "[&_:is(ul,ol)]:pr-5 [&_:is(ul,ol)]:pl-0",
            "[&_blockquote]:border-r-2 [&_blockquote]:border-l-0 [&_blockquote]:pr-2.5 [&_blockquote]:pl-0",
            "[&_th]:text-right",
            "[&_pre]:text-left",
            "[&_:is(pre,code)]:[direction:ltr] [&_:is(pre,code)]:[unicode-bidi:isolate]",
          ],
          limitLineWidth && "[&>div]:wrap-break-word [&>div]:mx-auto [&>div]:max-w-[74ch]",
          wrapLongText && [
            "[&_:is(p,li,h1,h2,h3,h4,h5,h6,a):not(:is(pre,table)_*)]:wrap-anywhere",
            // Keep nested fences and table regions from inheriting the new wrap behavior from a list item.
            limitLineWidth
              ? "[&_:where(li_:is(pre,[data-report-table-scroll]))]:wrap-break-word"
              : "[&_:where(li_:is(pre,[data-report-table-scroll]))]:wrap-normal",
          ],
          wrapCode && "[&_pre]:whitespace-pre-wrap [&_pre]:wrap-anywhere",
          limitCodeHeight && [
            "[&_pre]:max-h-[min(15rem,45dvh)]",
            "[&_pre:focus-visible]:outline-2",
            "[&_pre:focus-visible]:outline-ring",
          ],
          keepTableHeaders && [
            "[&_[data-report-table-scroll]]:max-h-[min(20rem,50dvh)]",
            "[&_[data-report-table-scroll]]:overflow-y-auto",
            "[&_[data-report-sticky-table-header]>table>thead]:sticky",
            "[&_[data-report-sticky-table-header]>table>thead]:top-0",
            "[&_[data-report-sticky-table-header]>table>thead]:z-10",
            "[&_[data-report-sticky-table-header]>table>thead]:bg-muted",
          ],
          keepFirstTableColumn && [
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:sticky",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:start-0",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:z-1",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:after:pointer-events-none",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:after:absolute",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:after:inset-y-0",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:after:end-0",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:after:w-px",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child]:after:bg-border",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child[data-report-matches]:not([data-report-match])]:before:pointer-events-none",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child[data-report-matches]:not([data-report-match])]:before:absolute",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child[data-report-matches]:not([data-report-match])]:before:inset-0",
            "[&_[data-report-sticky-first-column]>table>:is(thead,tbody)>tr>:first-child[data-report-matches]:not([data-report-match])]:before:bg-sky-500/20",
            "[&_[data-report-sticky-first-column]>table>thead>tr>:first-child]:bg-muted",
            "[&_[data-report-sticky-first-column]>table>thead>tr>:first-child]:z-2",
            highContrast
              ? "[&_[data-report-sticky-first-column]>table>tbody>tr>:first-child]:bg-white dark:[&_[data-report-sticky-first-column]>table>tbody>tr>:first-child]:bg-black"
              : "[&_[data-report-sticky-first-column]>table>tbody>tr>:first-child]:bg-background",
            shadeTableRows &&
              "[&_[data-report-sticky-first-column]>table>tbody>tr:nth-child(even)>:first-child]:bg-muted",
          ],
          shadeTableRows && "[&_[data-report-table-scroll]>table>tbody>tr:nth-child(even)]:bg-muted",
          wrapTableText && "[&_[data-report-table-scroll]_:is(th,td)]:wrap-anywhere",
          extraLineSpacing && "[&_:is(p,li,pre,code,th,td)]:leading-[1.9]",
          extraParagraphSpacing && "[&_p+p]:mt-[2em]",
          extraLetterSpacing && [
            "[&_:is(h1,h2,h3,h4,h5,h6,p,li,th,td)]:tracking-[0.08em]",
            "[&_:is(pre,code)]:[letter-spacing:normal]",
          ],
          emphasizeHeadings && [
            "[&_[data-markdown-heading-level]]:border-primary",
            "[&_[data-markdown-heading-level]]:border-s-2",
            "[&_[data-markdown-heading-level]]:ps-2",
            "[&_[data-markdown-heading-level]]:font-semibold",
          ],
          reportTextSizes.find(({ value }) => value === textSize)?.className,
        )}
      >
        <Markdown
          text={report}
          allowImages={false}
          allowLinks={allowLinks}
          firstHeadingLevel={REPORT_PREVIEW_FIRST_HEADING_LEVEL}
          reportTableRegions
        />
      </section>
      {sections.length > 0 && (
        <Button
          ref={outlineReturnButton}
          type="button"
          size="xs"
          variant="outline"
          className="mt-2"
          onClick={focusReportOutline}
        >
          Back to report outline
        </Button>
      )}
    </>
  );
}

function ReportReadingProgress({
  preview,
  previewId,
  sections,
  onNavigateToSection,
  onCopySectionLink,
  onJumpToPercentage,
}: {
  preview: React.RefObject<HTMLElement | null>;
  previewId: string;
  sections: ReportSection[] | null;
  onNavigateToSection: (section: ReportSection) => void;
  onCopySectionLink: (number: number, trigger: HTMLButtonElement) => void;
  onJumpToPercentage: (percentage: number) => void;
}) {
  const [percent, setPercent] = React.useState<number | null>(null);
  const [currentSection, setCurrentSection] = React.useState<ReportSection | null>(null);
  const [sectionPercent, setSectionPercent] = React.useState<number | null>(null);
  const [targetPercentage, setTargetPercentage] = React.useState("");
  const [invalidPercentage, setInvalidPercentage] = React.useState(false);
  const sectionStartButton = React.useRef<HTMLButtonElement>(null);
  const parentSectionButton = React.useRef<HTMLButtonElement>(null);
  const previousSiblingSectionButton = React.useRef<HTMLButtonElement>(null);
  const nextSiblingSectionButton = React.useRef<HTMLButtonElement>(null);
  const sectionPath = React.useRef<HTMLDetailsElement>(null);
  const sectionLinkButton = React.useRef<HTMLButtonElement>(null);
  const percentageControls = React.useRef<HTMLDivElement>(null);
  const percentageInput = React.useRef<HTMLInputElement>(null);
  const parentSection = currentSection?.parent;
  const previousSiblingSection = currentSection?.previousSibling;
  const nextSiblingSection = currentSection?.nextSibling;
  const hasRelatedSection = Boolean(parentSection || previousSiblingSection || nextSiblingSection);
  const ancestors = getReportSectionAncestors(currentSection);
  const percentageId = `${previewId}-jump-percentage`;
  const percentageErrorId = `${percentageId}-error`;

  // Resolve refreshed headings before the button can use a stale outline index.
  React.useLayoutEffect(() => {
    const container = preview.current;
    if (!container) return;

    const updateReadingSection = (section: ReportSection | null, progress: number | null = null) => {
      const focused = container.ownerDocument.activeElement;
      const focusedAncestorId = focused?.getAttribute("data-report-ancestor") ?? null;
      const losingSectionPathFocus =
        sectionPath.current?.contains(focused) &&
        (!section?.parent?.parent ||
          (focusedAncestorId !== null &&
            !getReportSectionAncestors(section).some(({ id }) => id === focusedAncestorId)));
      if (
        focused &&
        ((!section && (focused === sectionStartButton.current || focused === sectionLinkButton.current)) ||
          (!section?.parent && focused === parentSectionButton.current) ||
          (!section?.previousSibling && focused === previousSiblingSectionButton.current) ||
          (!section?.nextSibling && focused === nextSiblingSectionButton.current) ||
          losingSectionPathFocus)
      ) {
        container.focus({ preventScroll: true });
      }
      setCurrentSection(section);
      setSectionPercent(progress);
    };

    const updateProgress = () => {
      const percentage = getReportReadingPercentage(container);
      if (percentage === null) {
        if (percentageControls.current?.contains(container.ownerDocument.activeElement)) {
          container.focus({ preventScroll: true });
        }
        setPercent(null);
        updateReadingSection(null);
        setTargetPercentage("");
        setInvalidPercentage(false);
        return;
      }
      setPercent(percentage);
      const readingLine = getReportReadingLine(container);
      const section = getReportReadingSection(container, sections, readingLine);
      if (!section) {
        updateReadingSection(null);
        return;
      }
      const nextHeading = sections?.[section.index + 1]?.heading;
      updateReadingSection(section, getReportSectionPercentage(container, section.heading, nextHeading, readingLine));
    };

    const observer = new ResizeObserver(updateProgress);
    observer.observe(container);
    if (container.firstElementChild) observer.observe(container.firstElementChild);
    container.addEventListener("scroll", updateProgress, { passive: true });
    updateProgress();
    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", updateProgress);
    };
  }, [preview, sections]);

  if (percent === null) return null;

  function submitPercentageJump() {
    const value = targetPercentage.trim();
    const percentage = Number(value);
    if (!/^\d{1,3}$/.test(value) || percentage > 100) {
      setInvalidPercentage(true);
      percentageInput.current?.focus({ preventScroll: true });
      return;
    }

    setTargetPercentage("");
    setInvalidPercentage(false);
    onJumpToPercentage(percentage);
  }

  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground text-xs">
      {currentSection && (
        <div
          className={cn(
            "flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1",
            !hasRelatedSection && "sm:flex-1",
          )}
        >
          <p className="flex min-w-0 basis-full items-center gap-1 whitespace-nowrap sm:flex-1 sm:basis-32">
            <span className="shrink-0">Current section</span>{" "}
            <span
              id={`${previewId}-current-section`}
              className="min-w-0 truncate font-medium text-foreground"
              title={currentSection.label}
            >
              {currentSection.label}
            </span>
          </p>
          {sectionPercent !== null && (
            <label className="flex shrink-0 items-center gap-2 whitespace-nowrap">
              Section progress
              <progress
                className="h-2 w-8 accent-primary sm:w-12"
                value={sectionPercent}
                max={100}
                aria-describedby={`${previewId}-current-section`}
              />
              <span aria-hidden="true" className="min-w-8 text-right tabular-nums">
                {sectionPercent}%
              </span>
            </label>
          )}
          <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1", hasRelatedSection && "basis-full")}>
            <Button
              ref={sectionStartButton}
              type="button"
              size="xs"
              variant="outline"
              aria-controls={previewId}
              onClick={() => onNavigateToSection(currentSection)}
            >
              Go to section start
            </Button>
            {[
              {
                section: parentSection,
                button: parentSectionButton,
                label: "Go to parent section",
                destinationId: `${previewId}-parent-section`,
              },
              {
                section: previousSiblingSection,
                button: previousSiblingSectionButton,
                label: "Go to previous sibling section",
                destinationId: `${previewId}-previous-sibling-section`,
              },
              {
                section: nextSiblingSection,
                button: nextSiblingSectionButton,
                label: "Go to next sibling section",
                destinationId: `${previewId}-next-sibling-section`,
              },
            ].map(
              ({ section, button, label, destinationId }) =>
                section && (
                  <Button
                    key={destinationId}
                    ref={button}
                    type="button"
                    size="xs"
                    variant="outline"
                    className="min-w-0 max-w-full"
                    aria-label={label}
                    aria-describedby={destinationId}
                    aria-controls={previewId}
                    onClick={() => {
                      if (sections?.[section.index] === section) onNavigateToSection(section);
                    }}
                  >
                    {label}
                    <span aria-hidden="true">·</span>
                    <span
                      id={destinationId}
                      title={section.label}
                      className="min-w-0 max-w-32 truncate font-normal text-muted-foreground"
                    >
                      {section.label}
                    </span>
                  </Button>
                ),
            )}
            {ancestors.length > 1 && (
              <details ref={sectionPath} className="min-w-0 max-w-full rounded-md border px-2 py-1 text-foreground">
                <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-ring">
                  Section path
                </summary>
                <ol className="mt-1 space-y-1">
                  {ancestors.map((ancestor) => (
                    <li key={ancestor.id}>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="wrap-anywhere h-auto w-full min-w-0 justify-start whitespace-normal"
                        aria-controls={previewId}
                        data-report-ancestor={ancestor.id}
                        onClick={() => {
                          if (sections?.[ancestor.index] === ancestor) onNavigateToSection(ancestor);
                        }}
                      >
                        <bdi className="min-w-0 text-start">{ancestor.label}</bdi>
                      </Button>
                    </li>
                  ))}
                  <li aria-current="location" className="wrap-anywhere px-2 font-medium">
                    <bdi>{currentSection.label}</bdi>
                  </li>
                </ol>
              </details>
            )}
            <Button
              ref={sectionLinkButton}
              type="button"
              size="xs"
              variant="outline"
              onClick={(event) => {
                if (
                  sections?.[currentSection.index] === currentSection &&
                  preview.current?.contains(currentSection.heading)
                ) {
                  onCopySectionLink(currentSection.index + 1, event.currentTarget);
                }
              }}
            >
              Copy current section link
            </Button>
          </div>
        </div>
      )}
      <label className="ms-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
        Report progress
        <progress className="h-2 w-8 accent-primary sm:w-20" value={percent} max={100} />
        <span aria-hidden="true" className="min-w-8 text-right tabular-nums">
          {percent}%
        </span>
      </label>
      <div ref={percentageControls} className="flex flex-wrap items-center gap-2">
        <label htmlFor={percentageId} className="font-medium">
          Reading percentage
        </label>
        <Input
          ref={percentageInput}
          id={percentageId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="h-7 w-14"
          value={targetPercentage}
          aria-controls={previewId}
          aria-invalid={invalidPercentage || undefined}
          aria-describedby={invalidPercentage ? percentageErrorId : undefined}
          onChange={(event) => {
            setTargetPercentage(event.currentTarget.value);
            setInvalidPercentage(false);
          }}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              event.repeat ||
              event.defaultPrevented ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey
            ) {
              return;
            }

            event.preventDefault();
            event.stopPropagation();
            submitPercentageJump();
          }}
        />
        <Button type="button" size="xs" variant="outline" aria-controls={previewId} onClick={submitPercentageJump}>
          Go to percentage
        </Button>
        <p
          id={percentageErrorId}
          role="status"
          className={invalidPercentage ? "basis-full text-destructive" : "sr-only"}
        >
          {invalidPercentage ? "Enter a whole number from 0 to 100." : ""}
        </p>
      </div>
    </div>
  );
}

function getReportBlockSizeLabel(element: HTMLElement, kind: ReportBlock["kind"]) {
  if (kind === "Table") {
    const rows = element.querySelectorAll(":scope > table > tbody > tr").length;
    return `${rows} ${rows === 1 ? "row" : "rows"}`;
  }

  const code = element.textContent ?? "";
  // The Markdown renderer appends one newline to each nonempty code block.
  let lines = code.length > 0 && !code.endsWith("\n") ? 1 : 0;
  for (let newline = code.indexOf("\n"); newline !== -1; newline = code.indexOf("\n", newline + 1)) {
    lines++;
  }
  return `${lines} ${lines === 1 ? "line" : "lines"}`;
}

function focusReportPreview(preview: HTMLElement, target = preview) {
  target.focus({ preventScroll: true });
  preview.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function getReportReadingPercentage(container: HTMLElement) {
  const scrollRange = container.scrollHeight - container.clientHeight;
  if (scrollRange <= 0) return null;
  const fraction = Math.min(1, Math.max(0, container.scrollTop / scrollRange));
  return Math.round(fraction * 100);
}

function getReportReadingLine(container: HTMLElement) {
  const paddingTop = Number.parseFloat(window.getComputedStyle(container).paddingTop) || 0;
  return container.getBoundingClientRect().top + container.clientTop + paddingTop;
}

function getReportReadingSection(
  container: HTMLElement,
  sections: ReportSection[] | null,
  readingLine = getReportReadingLine(container),
) {
  if (!sections?.length) return null;
  const scrollRange = container.scrollHeight - container.clientHeight;
  // At the bottom, the last heading may be visible below the reading line.
  const section =
    scrollRange > 0 && scrollRange - container.scrollTop <= 1
      ? sections.at(-1)
      : findSectionAtReadingLine(sections, readingLine);
  return section && container.contains(section.heading) ? section : null;
}

function getReportSectionPercentage(
  container: HTMLElement,
  heading: HTMLHeadingElement,
  nextHeading: HTMLHeadingElement | undefined,
  readingLine: number,
) {
  const remainingScroll = container.scrollHeight - container.clientHeight - container.scrollTop;
  if (remainingScroll <= 1) return 100;
  const start = heading.getBoundingClientRect().top;
  const end = nextHeading?.getBoundingClientRect().top ?? readingLine + remainingScroll;
  if (end <= start) return 100;
  return Math.round(Math.min(1, Math.max(0, (readingLine - start) / (end - start))) * 100);
}

function formatReadingMark({ percentage, sectionLabel }: ReportReadingMark) {
  const position = percentage === null ? "the start of the report" : `${percentage}%`;
  return sectionLabel ? `Reading mark at ${position} · ${sectionLabel}` : `Reading mark at ${position}`;
}

function findSectionAtReadingLine(sections: ReportSection[], readingLine: number) {
  let low = 0;
  let high = sections.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sections[middle].heading.getBoundingClientRect().top <= readingLine) low = middle + 1;
    else high = middle;
  }
  return sections[low - 1];
}

function getReportSectionAncestors(section: ReportSection | null) {
  const ancestors: ReportSection[] = [];
  for (let ancestor = section?.parent; ancestor; ancestor = ancestor.parent) {
    ancestors.push(ancestor);
  }
  return ancestors.reverse();
}

function normalizeSectionFilter(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function getSectionFilterTerms(value: string, matchPhrase: boolean) {
  const normalized = normalizeSectionFilter(value);
  if (!normalized) return [];
  return matchPhrase ? [normalized] : normalized.split(" ");
}

function matchesSectionFilter(section: ReportSection, terms: readonly string[], includeParents: boolean) {
  return terms.every((term) => {
    for (let current: ReportSection | null = section; current; current = includeParents ? current.parent : null) {
      if (current.normalizedLabel.includes(term)) return true;
    }
    return false;
  });
}

function readCompleteReportText(container: HTMLElement, read: () => string) {
  const hiddenCode = container.getAttribute("data-report-hide-code");
  if (hiddenCode === null) return read();

  const { scrollTop, scrollLeft } = container;
  // Read the complete rendered text before starting any export or allowing a paint.
  container.removeAttribute("data-report-hide-code");
  try {
    return read();
  } finally {
    container.setAttribute("data-report-hide-code", hiddenCode);
    if (container.scrollTop !== scrollTop) container.scrollTop = scrollTop;
    if (container.scrollLeft !== scrollLeft) container.scrollLeft = scrollLeft;
  }
}

function readSectionText(container: HTMLElement, heading: HTMLHeadingElement, nextHeading?: HTMLHeadingElement) {
  const chunks = [heading.innerText];
  let current: Node | null = heading;
  while (current && current !== container) {
    const sibling: ChildNode | null = current.nextSibling;
    if (!sibling) {
      current = current.parentNode;
      continue;
    }

    current = sibling;
    // Read a partial subtree one sibling at a time so it cannot include the next heading.
    while (nextHeading && current !== nextHeading && current.firstChild && current.contains(nextHeading)) {
      current = current.firstChild;
    }
    if (current === nextHeading) break;
    chunks.push(current instanceof HTMLElement ? current.innerText : (current.textContent ?? ""));
  }
  return chunks.join("").trim();
}

function observeReportScrollRegions(
  preview: HTMLElement,
  limitCodeHeight: boolean,
  keepFirstTableColumn: boolean,
  tableScrollHint: { id: string; onChange: (hasWideTable: boolean) => void },
) {
  const tables = Array.from(preview.querySelectorAll<HTMLElement>("[data-report-table-scroll]"), (region) => ({
    region,
    firstColumn: keepFirstTableColumn
      ? region.querySelector<HTMLElement>(":scope > table > thead > tr > :first-child")
      : null,
  }));
  const codeBlocks = limitCodeHeight ? preview.querySelectorAll<HTMLElement>("pre") : [];
  if (!tables.length && !codeBlocks.length) {
    tableScrollHint.onChange(false);
    return;
  }

  function restorePreviewFocus(region: HTMLElement) {
    if (region === preview.ownerDocument.activeElement && preview.isConnected) preview.focus({ preventScroll: true });
  }

  function clearCodeRegion(region: HTMLElement) {
    if (!region.hasAttribute("role")) return;
    restorePreviewFocus(region);
    region.removeAttribute("tabindex");
    region.removeAttribute("role");
    region.removeAttribute("aria-label");
  }

  function updateRegions() {
    const keepTableHeaders = preview.dataset?.keepTableHeaders === "true";
    let hasWideTable = false;
    tables.forEach(({ region, firstColumn }, index) => {
      const overflowsVertically = region.scrollHeight > region.clientHeight;
      const overflowsHorizontally = region.scrollWidth > region.clientWidth;
      if (overflowsHorizontally) {
        hasWideTable = true;
        region.setAttribute("aria-describedby", tableScrollHint.id);
      } else {
        region.removeAttribute("aria-describedby");
      }
      const header =
        keepTableHeaders && overflowsVertically ? region.querySelector<HTMLElement>(":scope > table > thead") : null;
      // A tall header should not cover the entire scrollable table body.
      if (header && header.offsetHeight + 24 < region.clientHeight) {
        region.setAttribute("data-report-sticky-table-header", "");
      } else {
        region.removeAttribute("data-report-sticky-table-header");
      }
      // A pinned column must leave at least half the scrollable width available for the other columns.
      region.toggleAttribute(
        "data-report-sticky-first-column",
        Boolean(firstColumn && overflowsHorizontally && firstColumn.offsetWidth * 2 <= region.clientWidth),
      );
      if (overflowsHorizontally || overflowsVertically) {
        region.tabIndex = 0;
        region.setAttribute("aria-label", `Scrollable report table ${index + 1}`);
      } else {
        restorePreviewFocus(region);
        region.removeAttribute("tabindex");
        region.removeAttribute("aria-label");
      }
    });
    tableScrollHint.onChange(hasWideTable);
    codeBlocks.forEach((region, index) => {
      if (region.scrollHeight > region.clientHeight) {
        region.tabIndex = 0;
        region.setAttribute("role", "region");
        region.setAttribute("aria-label", `Scrollable report code block ${index + 1}`);
      } else {
        clearCodeRegion(region);
      }
    });
  }

  updateRegions();
  const observer = new ResizeObserver(updateRegions);
  for (const region of [...tables.map(({ region }) => region), ...codeBlocks]) {
    observer.observe(region);
    if (region.firstElementChild) observer.observe(region.firstElementChild);
  }
  for (const { firstColumn } of tables) {
    if (firstColumn) observer.observe(firstColumn);
  }
  return () => {
    observer.disconnect();
    codeBlocks.forEach(clearCodeRegion);
  };
}
