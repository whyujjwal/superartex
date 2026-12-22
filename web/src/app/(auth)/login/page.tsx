"use client";

import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  Keyboard,
  Printer,
  ShieldCheck,
  Undo2,
  XIcon,
} from "lucide-react";
import { flushSync } from "react-dom";

import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { PasswordInput } from "@/components/ui/password-input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, LoginError } from "@/lib/api";
import { auth } from "@/lib/auth";
import { getLoginDestination } from "@/lib/auth-redirects";
import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import { cn, copyText } from "@/lib/utils";

import styles from "../auth.module.css";

type StatusCheck = "checking" | "retrying" | "unavailable" | "ready";
type LoginCooldown = { deadline: number; seconds: number };
type CredentialError = { message: string; focusRevision: number | null };
const PASSWORD_ERROR_ID = "login-password-error";
const TERMS_TITLE = "SUPERARTEX Terms of Use and Disclaimer";
const TERMS_VERSION = "Version v1.1 · Effective 2026-10-11";
const TERMS_TEXT_SIZE_KEY = "superartex_terms_text_size";
const TERMS_LARGE_TEXT_KEY = "superartex_terms_large_text";
const TERMS_EXTRA_LINE_SPACING_KEY = "superartex_terms_extra_line_spacing";
const TERMS_HIGH_CONTRAST_KEY = "superartex_terms_high_contrast";
const TERMS_TEXT_ID = "login-terms-text";
const TERMS_ARTICLE_ID_PREFIX = `${TERMS_TEXT_ID}-article-`;
const TERMS_CURRENT_ARTICLE_ID = "login-terms-current-article";
const TERMS_SECTION_SHORTCUTS_ID = "login-terms-section-shortcuts";
const TERMS_PREVIOUS_SECTION_KEY = "[";
const TERMS_NEXT_SECTION_KEY = "]";
const TERMS_TEXT_SIZE_ID = "login-terms-text-size";
const TERMS_TEXT_SETTINGS_ID = "login-terms-text-settings";
const TERMS_FIND_ID = "login-terms-find";
const TERMS_FIND_OPTIONS_KEY = "superartex_terms_find_options";
const TERMS_ARTICLE_BOOKMARK_KEY = "superartex_terms_article_bookmark";
const TERMS_FIND_MAX_LENGTH = 256;
const TERMS_FIND_ALL_HIGHLIGHT = "superartex-terms-matches";
const TERMS_FIND_HIGHLIGHT = "superartex-terms-match";
const TERMS_END_TOLERANCE = 8;
const termsTextSizes = {
  standard: { label: "Standard", className: "text-sm" },
  large: { label: "Large", className: "text-lg" },
  "extra-large": { label: "Extra large", className: "text-2xl" },
};
type TermsTextSize = keyof typeof termsTextSizes;
const defaultTermsFindOptions = { wholeWords: false, matchCase: false };
type TermsFindOptions = typeof defaultTermsFindOptions;
type TermsMatch = { range: Range; preview: string };
const TERMS_ARTICLES = [
  "Article 1 · Definitions and Open-Source License",
  "Article 2 · Permitted Scope of Use",
  "Article 3 · Prohibited Conduct",
  "Article 4 · Intellectual Property",
  "Article 5 · Data and Privacy",
  "Article 6 · Compliance and Legal Liability",
  "Article 7 · Disclaimer and Limitation of Liability",
  "Article 8 · Changes to the Terms and Final Interpretation",
];

function isTermsTextSize(value: string | null): value is TermsTextSize {
  return value !== null && Object.hasOwn(termsTextSizes, value);
}

function readTermsTextSize(): TermsTextSize {
  const saved = getLocalStorageValue(TERMS_TEXT_SIZE_KEY);
  if (isTermsTextSize(saved)) return saved;
  return getLocalStorageValue(TERMS_LARGE_TEXT_KEY) === "true" ? "large" : "standard";
}

function readTermsFindOptions(): TermsFindOptions | null {
  const text = getLocalStorageValue(TERMS_FIND_OPTIONS_KEY);
  if (!text) return null;
  try {
    const options: unknown = JSON.parse(text);
    if (
      options &&
      typeof options === "object" &&
      Object.keys(options).length === 2 &&
      "wholeWords" in options &&
      typeof options.wholeWords === "boolean" &&
      "matchCase" in options &&
      typeof options.matchCase === "boolean"
    ) {
      return { wholeWords: options.wholeWords, matchCase: options.matchCase };
    }
  } catch {
    // Older or malformed values should not enable remembering.
  }
  return null;
}

function writeTermsFindOptions(options: TermsFindOptions | null) {
  try {
    if (options) window.localStorage.setItem(TERMS_FIND_OPTIONS_KEY, JSON.stringify(options));
    else window.localStorage.removeItem(TERMS_FIND_OPTIONS_KEY);
    return true;
  } catch {
    return false;
  }
}

function parseTermsArticleBookmark(saved: string | null): number | null {
  if (!saved) return null;
  try {
    const bookmark: unknown = JSON.parse(saved);
    if (
      bookmark &&
      typeof bookmark === "object" &&
      "version" in bookmark &&
      bookmark.version === TERMS_VERSION &&
      "article" in bookmark &&
      typeof bookmark.article === "number" &&
      Number.isInteger(bookmark.article) &&
      bookmark.article >= 1 &&
      bookmark.article <= TERMS_ARTICLES.length
    ) {
      return bookmark.article;
    }
  } catch {
    // A malformed or outdated bookmark cannot identify an article.
  }
  return null;
}

function scrollTermsTo(terms: HTMLElement, top: number, readToEnd: boolean) {
  const range = Math.max(0, terms.scrollHeight - terms.clientHeight);
  // Reading actions must leave room to scroll when their destination is near the end.
  const limit = readToEnd ? range : Math.max(0, range - TERMS_END_TOLERANCE - 2);
  terms.scrollTop = Math.min(top, limit);
}

function getTermsSelection(reader: HTMLElement) {
  const selection = reader.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;

  const node = selection.getRangeAt(0).commonAncestorContainer;
  const element = node instanceof Element ? node : node.parentElement;
  if (!reader.contains(node) || !element?.closest("h4, p, li") || element.closest('[aria-hidden="true"]')) return;

  const text = selection.toString().trim();
  if (text && text.length <= TERMS_FIND_MAX_LENGTH && !/[\r\n]/.test(text)) return text;
}

function findTermsMatches(
  terms: HTMLElement | null,
  query: string,
  { wholeWords, matchCase, headingsOnly }: TermsFindOptions & { headingsOnly: boolean },
): TermsMatch[] {
  const literal = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!terms || !literal) return [];

  const source = wholeWords ? String.raw`(?<![\p{L}\p{N}\p{M}_])${literal}(?![\p{L}\p{N}\p{M}_])` : literal;
  const pattern = new RegExp(source, matchCase ? "gu" : "giu");
  const doc = terms.ownerDocument;
  const matches: TermsMatch[] = [];
  for (const block of terms.querySelectorAll(headingsOnly ? "h4" : "h4, p, li")) {
    const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const segments: { node: Text; offset: number }[] = [];
    let text = "";
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!node.length || node.parentElement?.closest('[aria-hidden="true"]')) continue;
      segments.push({ node, offset: text.length });
      text += node.data;
    }

    for (const result of text.matchAll(pattern)) {
      const end = result.index + result[0].length;
      const first = segments.findLast(({ offset }) => offset <= result.index);
      const last = segments.findLast(({ offset }) => offset < end);
      if (!first || !last) continue;
      const range = doc.createRange();
      range.setStart(first.node, result.index - first.offset);
      range.setEnd(last.node, end - last.offset);
      const previewStart = Math.max(0, result.index - 24);
      const previewEnd = Math.min(text.length, end + 40, previewStart + 112);
      const preview = text.slice(previewStart, previewEnd).replace(/\s+/g, " ").trim();
      matches.push({
        range,
        preview: `${previewStart > 0 ? "…" : ""}${preview}${previewEnd < text.length ? "…" : ""}`,
      });
    }
  }
  return matches;
}

function TermsArticleHeading({ number, warning }: { number: number; warning?: boolean }) {
  return (
    <h4
      id={`${TERMS_ARTICLE_ID_PREFIX}${number}`}
      tabIndex={-1}
      className={cn(
        "flex items-center gap-2 font-medium focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
        warning ? "text-destructive" : "text-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-5 items-center justify-center rounded-md font-semibold text-xs",
          warning ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
        )}
      >
        {number}
      </span>
      {warning && <AlertTriangle className="size-4" aria-hidden="true" />}
      {TERMS_ARTICLES[number - 1]}
    </h4>
  );
}

const termsKeyboardShortcuts = [
  { keys: "Ctrl+F or Command+F", action: "Open Find in Terms. Select a phrase in the reader first to search for it." },
  { keys: "Enter / Shift+Enter", action: "Go to the next or previous match from the search field." },
  { keys: "Alt+Enter or Option+Enter", action: "Focus the current match from the search field." },
  { keys: "Escape", action: "Clear a nonempty search from the search field." },
  { keys: "[ / ]", action: "Go to the previous or next section while reading the text." },
];

function isTermsFindShortcut(event: ReactKeyboardEvent<HTMLDivElement>) {
  return (
    !event.defaultPrevented &&
    event.ctrlKey !== event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.nativeEvent.isComposing &&
    event.nativeEvent.keyCode !== 229 &&
    event.key.toLowerCase() === "f" &&
    event.currentTarget.contains(event.target as Node)
  );
}

function TermsKeyboardHelp({ onFind }: { onFind: () => void }) {
  const [open, setOpen] = useState(false);
  const findOnClose = useRef(false);

  function openFind() {
    findOnClose.current = true;
    setOpen(false);
  }

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label="Terms keyboard shortcuts"
          title="Terms keyboard shortcuts"
        >
          <Keyboard aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Terms keyboard shortcuts"
        className="max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] overflow-y-auto"
        onKeyDown={(event) => {
          if (!isTermsFindShortcut(event)) return;
          event.preventDefault();
          if (!event.repeat) openFind();
        }}
        onCloseAutoFocus={(event) => {
          if (!findOnClose.current) return;
          findOnClose.current = false;
          event.preventDefault();
          onFind();
        }}
      >
        <dl className="space-y-2 text-xs">
          {termsKeyboardShortcuts.map(({ keys, action }) => (
            <div key={keys}>
              <dt>
                <kbd className="font-medium">{keys}</kbd>
              </dt>
              <dd className="text-muted-foreground">{action}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
            Close shortcut guide
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={openFind}>
            Find in Terms
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [passwordFieldVersion, setPasswordFieldVersion] = useState(0);
  const [error, setError] = useState("");
  const [credentialError, setCredentialError] = useState<CredentialError | null>(null);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState<LoginCooldown | null>(null);
  const [status, setStatus] = useState<StatusCheck>("checking");
  const [agreed, setAgreed] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsExpanded, setTermsExpanded] = useState(false);
  const [termsTextSettingsOpen, setTermsTextSettingsOpen] = useState(false);
  const [temporaryTermsTextSettings, setTemporaryTermsTextSettings] = useState(false);
  const [termsTextSize, setTermsTextSize] = useState<TermsTextSize>("standard");
  const [termsExtraLineSpacing, setTermsExtraLineSpacing] = useState(false);
  const [termsHighContrast, setTermsHighContrast] = useState(false);
  const [readToEnd, setReadToEnd] = useState(false);
  const [termsAtStart, setTermsAtStart] = useState(true);
  const [termsScrollProgress, setTermsScrollProgress] = useState(0);
  const [termsResumePosition, setTermsResumePosition] = useState<number | null>(null);
  const [currentTermsArticle, setCurrentTermsArticle] = useState(0);
  const [selectedTermsArticle, setSelectedTermsArticle] = useState(0);
  const [bookmarkedTermsArticle, setBookmarkedTermsArticle] = useState<number | null>(null);
  const [termsActionStatus, setTermsActionStatus] = useState("");
  const [termsFindOpen, setTermsFindOpen] = useState(false);
  const [termsArticleOnly, setTermsArticleOnly] = useState(false);
  const [termsHeadingsOnly, setTermsHeadingsOnly] = useState(false);
  const [termsFindOptions, setTermsFindOptions] = useState(defaultTermsFindOptions);
  const [rememberTermsFind, setRememberTermsFind] = useState(false);
  const [termsQuery, setTermsQuery] = useState("");
  const [termsMatches, setTermsMatches] = useState<TermsMatch[]>([]);
  const [termsMatchIndex, setTermsMatchIndex] = useState<number | null>(null);
  const [termsFindOrigin, setTermsFindOrigin] = useState<number | null>(null);
  const termsBodyRef = useRef<HTMLElement>(null);
  const termsBookmarkActions = useRef<HTMLDivElement>(null);
  const refreshTermsProgress = useRef<(() => void) | null>(null);
  const termsArticleJump = useRef<{ article: number; heading: HTMLElement; top: number } | null>(null);
  const termsFindInputRef = useRef<HTMLInputElement>(null);
  const termsCopyRequest = useRef(0);
  const termsPrintCleanup = useRef<(() => void) | null>(null);
  const termsTriggerRef = useRef<HTMLButtonElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const passwordRevision = useRef(0);
  const focusRevision = useRef(0);
  const retrying = status === "retrying";
  const cooldownDeadline = cooldown?.deadline;
  const secondsLeft = cooldown?.seconds ?? 0;
  const canClearPassword = !loading && password.length > 0;
  const termsTextCustomized = termsTextSize !== "standard" || termsExtraLineSpacing || termsHighContrast;
  const termsFindCustomized =
    termsArticleOnly || termsHeadingsOnly || termsFindOptions.wholeWords || termsFindOptions.matchCase;
  const currentTermsArticleLabel = TERMS_ARTICLES[currentTermsArticle - 1] ?? "Introduction";

  function clearPassword() {
    if (!canClearPassword) return;

    passwordRevision.current++;
    flushSync(() => {
      setPassword("");
      setCredentialError(null);
      setPasswordFieldVersion((version) => version + 1);
    });
    passwordRef.current?.focus();
  }

  const attachTermsBody = useCallback((terms: HTMLElement | null) => {
    termsBodyRef.current = terms;
    if (!terms) return;

    const children = Array.from(terms.children);
    const headings = children.flatMap(({ firstElementChild: heading }) =>
      heading?.id.startsWith(TERMS_ARTICLE_ID_PREFIX) ? [heading] : [],
    );
    let previousRange: number | undefined;
    let reachedEnd = false;

    const updateProgress = () => {
      if (termsPrintCleanup.current) return;
      const range = terms.scrollHeight - terms.clientHeight;
      if (
        previousRange !== undefined &&
        range !== previousRange &&
        range > TERMS_END_TOLERANCE &&
        !reachedEnd &&
        range - terms.scrollTop <= TERMS_END_TOLERANCE
      ) {
        // A reflow can clamp the scroll position to the new bottom after a reading jump.
        scrollTermsTo(terms, terms.scrollTop, false);
      }
      previousRange = range;

      const top = Math.max(0, terms.scrollTop);
      // A zoomed scroll offset can be fractional even though the height measurements are rounded.
      const atEnd = range <= 0 || (top > 0 && range - top <= 1);
      setTermsAtStart(top <= 0);
      setTermsScrollProgress(atEnd ? 100 : Math.floor((top / range) * 100));

      const jump = termsArticleJump.current;
      if (jump) {
        const start = terms.getBoundingClientRect().top + terms.clientTop;
        const { top: headingTop, bottom: headingBottom } = jump.heading.getBoundingClientRect();
        if (Math.abs(top - jump.top) > 1 || headingTop >= start + terms.clientHeight || headingBottom <= start) {
          termsArticleJump.current = null;
        }
      }
      let currentArticle = termsArticleJump.current?.article ?? 0;
      if (!termsArticleJump.current && top > 0 && headings.length) {
        const readingLine = terms.getBoundingClientRect().top + terms.clientTop + TERMS_END_TOLERANCE;
        // The final heading may never reach the reading line, even after a jump to the final article.
        const heading =
          range - top <= TERMS_END_TOLERANCE + 2
            ? headings.at(-1)
            : headings.findLast((candidate) => candidate.getBoundingClientRect().top <= readingLine);
        if (heading) currentArticle = Number(heading.id.slice(TERMS_ARTICLE_ID_PREFIX.length));
      }
      setCurrentTermsArticle(currentArticle);

      // Reaching the bottom unlocks agreement even after the reader scrolls back up.
      if (!reachedEnd && range - terms.scrollTop <= TERMS_END_TOLERANCE) {
        reachedEnd = true;
        setReadToEnd(true);
      }
    };

    refreshTermsProgress.current = updateProgress;
    terms.addEventListener("scroll", updateProgress, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateProgress);
    observer?.observe(terms);
    for (const child of children) observer?.observe(child);
    updateProgress();

    return () => {
      observer?.disconnect();
      terms.removeEventListener("scroll", updateProgress);
      termsBodyRef.current = null;
      refreshTermsProgress.current = null;
      termsArticleJump.current = null;
    };
  }, []);

  function changeTermsTextSize(size: string) {
    if (!isTermsTextSize(size)) return;
    resizeTermsReader(() => {
      setTermsActionStatus("");
      setTermsTextSize(size);
    });
    if (!temporaryTermsTextSettings) setLocalStorageValue(TERMS_TEXT_SIZE_KEY, size);
  }

  function toggleTermsLineSpacing() {
    const next = !termsExtraLineSpacing;
    resizeTermsReader(() => {
      setTermsActionStatus("");
      setTermsExtraLineSpacing(next);
    });
    if (!temporaryTermsTextSettings) setLocalStorageValue(TERMS_EXTRA_LINE_SPACING_KEY, String(next));
  }

  function toggleTermsContrast() {
    const next = !termsHighContrast;
    resizeTermsReader(() => {
      setTermsActionStatus("");
      setTermsHighContrast(next);
    });
    if (!temporaryTermsTextSettings) setLocalStorageValue(TERMS_HIGH_CONTRAST_KEY, String(next));
  }

  function resetTermsText() {
    if (!termsTextCustomized) return;
    termsCopyRequest.current++;
    resizeTermsReader(() => {
      setTermsTextSize("standard");
      setTermsExtraLineSpacing(false);
      setTermsHighContrast(false);
      setTermsActionStatus("Terms text settings reset.");
    });
    if (!temporaryTermsTextSettings) {
      setLocalStorageValue(TERMS_TEXT_SIZE_KEY, "standard");
      setLocalStorageValue(TERMS_EXTRA_LINE_SPACING_KEY, "false");
      setLocalStorageValue(TERMS_HIGH_CONTRAST_KEY, "false");
    }
  }

  function restoreSavedTermsTextSettings() {
    setTermsTextSize(readTermsTextSize());
    setTermsExtraLineSpacing(getLocalStorageValue(TERMS_EXTRA_LINE_SPACING_KEY) === "true");
    setTermsHighContrast(getLocalStorageValue(TERMS_HIGH_CONTRAST_KEY) === "true");
  }

  function toggleTemporaryTermsTextSettings() {
    if (!temporaryTermsTextSettings) {
      setTemporaryTermsTextSettings(true);
      return;
    }

    resizeTermsReader(() => {
      setTemporaryTermsTextSettings(false);
      setTermsActionStatus("");
      restoreSavedTermsTextSettings();
    });
  }

  function resizeTermsReader(update: () => void, position?: number) {
    const terms = termsBodyRef.current;
    const top = position ?? terms?.scrollTop ?? 0;

    flushSync(update);
    if (terms) scrollTermsTo(terms, top, readToEnd);
  }

  function resumeTermsReading() {
    const terms = termsBodyRef.current;
    if (!terms || termsResumePosition === null) return;

    resizeTermsReader(() => {
      setTermsResumePosition(null);
      setTermsFindOrigin(null);
    }, termsResumePosition);
    terms.focus({ preventScroll: true });
  }

  function returnToTermsStart() {
    const terms = termsBodyRef.current;
    if (!terms || (terms.scrollTop <= 0 && currentTermsArticle === 0)) return;

    setTermsResumePosition(null);
    setTermsFindOrigin(null);
    termsArticleJump.current = null;
    scrollTermsTo(terms, 0, readToEnd);
    setCurrentTermsArticle(0);
    terms.focus({ preventScroll: true });
  }

  function getTermsArticleHeading(article: number) {
    return termsBodyRef.current?.querySelector<HTMLElement>(`#${TERMS_ARTICLE_ID_PREFIX}${article}`);
  }

  function jumpToTermsArticle(article: number) {
    const terms = termsBodyRef.current;
    const heading = getTermsArticleHeading(article);
    if (!terms || !heading) return;

    setTermsFindOrigin(null);
    const destination = heading.offsetTop;
    scrollTermsTo(terms, destination, readToEnd);
    // Several late headings can share the same scroll position in a tall reader.
    termsArticleJump.current =
      destination - terms.scrollTop > 1 ? { article, heading, top: terms.scrollTop } : null;
    setCurrentTermsArticle(article);
    heading.focus({ preventScroll: true });
  }

  const updateTermsArticleBookmark = useCallback((article: number | null) => {
    const actions = termsBookmarkActions.current;
    if (article === null && actions?.contains(actions.ownerDocument.activeElement)) {
      termsBodyRef.current?.focus({ preventScroll: true });
    }
    setBookmarkedTermsArticle(article);
  }, []);

  useEffect(() => {
    if (!termsOpen) return;

    function refreshBookmark() {
      try {
        updateTermsArticleBookmark(parseTermsArticleBookmark(window.localStorage.getItem(TERMS_ARTICLE_BOOKMARK_KEY)));
      } catch {
        // Keep the current bookmark when access to storage is blocked.
      }
    }

    function handleStorage(event: StorageEvent) {
      if (event.key !== TERMS_ARTICLE_BOOKMARK_KEY && event.key !== null) return;
      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }
      refreshBookmark();
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) refreshBookmark();
    }

    refreshBookmark();
    window.addEventListener("storage", handleStorage);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [termsOpen, updateTermsArticleBookmark]);

  function changeTermsArticleBookmark(article: number | null) {
    termsCopyRequest.current++;
    setTermsActionStatus("");
    const removing = article === null;
    try {
      if (removing) {
        const latest = parseTermsArticleBookmark(window.localStorage.getItem(TERMS_ARTICLE_BOOKMARK_KEY));
        if (latest !== bookmarkedTermsArticle) {
          updateTermsArticleBookmark(latest);
          return;
        }
        window.localStorage.removeItem(TERMS_ARTICLE_BOOKMARK_KEY);
      } else {
        window.localStorage.setItem(
          TERMS_ARTICLE_BOOKMARK_KEY,
          JSON.stringify({ version: TERMS_VERSION, article }),
        );
      }
      updateTermsArticleBookmark(article);
      setTermsActionStatus(removing ? "Terms bookmark removed." : `Article ${article} bookmarked.`);
    } catch {
      setTermsActionStatus(removing ? "Could not remove the Terms bookmark." : "Could not save the Terms bookmark.");
    }
  }

  function toggleTermsArticleBookmark() {
    if (!currentTermsArticle) return;
    changeTermsArticleBookmark(currentTermsArticle === bookmarkedTermsArticle ? null : currentTermsArticle);
  }

  function jumpToAdjacentTermsSection(direction: -1 | 1) {
    const article = currentTermsArticle + direction;
    if (article < 0 || article > TERMS_ARTICLES.length) return false;
    if (article === 0) returnToTermsStart();
    else jumpToTermsArticle(article);
    return true;
  }

  function handleTermsSectionShortcut(event: ReactKeyboardEvent<HTMLElement>) {
    const reader = event.currentTarget;
    const target = event.target as HTMLElement;
    if (
      (event.key !== TERMS_PREVIOUS_SECTION_KEY && event.key !== TERMS_NEXT_SECTION_KEY) ||
      event.defaultPrevented ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      reader.ownerDocument.activeElement !== target ||
      target.isContentEditable ||
      (target !== reader &&
        (!reader.contains(target) || (target !== activeTermsBlock && !target.id.startsWith(TERMS_ARTICLE_ID_PREFIX))))
    ) {
      return;
    }

    const selection = reader.ownerDocument.getSelection();
    if (
      selection &&
      !selection.isCollapsed &&
      (reader.contains(selection.anchorNode) || reader.contains(selection.focusNode))
    ) {
      return;
    }

    if (jumpToAdjacentTermsSection(event.key === TERMS_PREVIOUS_SECTION_KEY ? -1 : 1)) event.preventDefault();
  }

  function changeTermsQuery(
    query: string,
    {
      article = termsArticleOnly ? selectedTermsArticle : 0,
      headingsOnly = termsHeadingsOnly,
      wholeWords = termsFindOptions.wholeWords,
      matchCase = termsFindOptions.matchCase,
    } = {},
  ) {
    const root = article ? (getTermsArticleHeading(article)?.parentElement ?? null) : termsBodyRef.current;
    setTermsQuery(query);
    setTermsMatches(findTermsMatches(root, query, { wholeWords, matchCase, headingsOnly }));
    setTermsMatchIndex(null);
  }

  function changeSelectedTermsArticle(article: number) {
    setSelectedTermsArticle(article);
    if (!termsArticleOnly) return;
    if (!article) setTermsArticleOnly(false);
    changeTermsQuery(termsQuery, { article });
  }

  function toggleTermsArticleScope() {
    if (!selectedTermsArticle) return;
    const next = !termsArticleOnly;
    setTermsArticleOnly(next);
    changeTermsQuery(termsQuery, { article: next ? selectedTermsArticle : 0 });
  }

  function toggleTermsHeadingsOnly() {
    const next = !termsHeadingsOnly;
    setTermsHeadingsOnly(next);
    changeTermsQuery(termsQuery, { headingsOnly: next });
  }

  function changeTermsFindOptions(changes: Partial<TermsFindOptions>, scope?: { article: number; headingsOnly: boolean }) {
    const next = { ...termsFindOptions, ...changes };
    setTermsFindOptions(next);
    changeTermsQuery(termsQuery, { ...next, ...scope });
    if (!rememberTermsFind) return;

    const saved = readTermsFindOptions();
    if (!saved) setRememberTermsFind(false);
    else if (!writeTermsFindOptions({ ...saved, ...changes })) {
      setTermsActionStatus("Could not save Terms Find options.");
    }
  }

  function resetTermsFindOptions() {
    if (!termsFindCustomized) return;
    setTermsArticleOnly(false);
    setTermsHeadingsOnly(false);
    changeTermsFindOptions(defaultTermsFindOptions, { article: 0, headingsOnly: false });
  }

  function toggleRememberTermsFind() {
    const enabled = !rememberTermsFind;
    if (writeTermsFindOptions(enabled ? termsFindOptions : null)) {
      setRememberTermsFind(enabled);
      setTermsActionStatus("");
    } else {
      setTermsActionStatus(enabled ? "Could not save Terms Find options." : "Could not clear saved Terms Find options.");
    }
  }

  function clearTermsSearch() {
    changeTermsQuery("");
    termsFindInputRef.current?.focus({ preventScroll: true });
  }

  function handleTermsFindEscape(event: KeyboardEvent) {
    if (event.defaultPrevented || event.target !== termsFindInputRef.current) return;
    if (event.repeat || event.isComposing || event.keyCode === 229) {
      event.preventDefault();
      return;
    }
    if (!termsQuery || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    event.preventDefault();
    clearTermsSearch();
  }

  function closeTermsFind() {
    setTermsFindOpen(false);
    setTermsArticleOnly(false);
    setTermsHeadingsOnly(false);
    setTermsFindOptions(defaultTermsFindOptions);
    setRememberTermsFind(false);
    changeTermsQuery("");
    setTermsFindOrigin(null);
  }

  function toggleTermsFind() {
    if (termsFindOpen) resizeTermsReader(closeTermsFind);
    else openTermsFind();
  }

  function openTermsFind(query?: string) {
    const remembered = readTermsFindOptions();
    const options = remembered ?? defaultTermsFindOptions;
    resizeTermsReader(() => {
      setTermsFindOptions(options);
      setRememberTermsFind(remembered !== null);
      setTermsFindOpen(true);
      if (query) changeTermsQuery(query, options);
    });
    termsFindInputRef.current?.focus({ preventScroll: true });
  }

  function returnFromTermsFind() {
    if (termsFindOrigin === null) return;
    resizeTermsReader(closeTermsFind, termsFindOrigin);
    termsBodyRef.current?.focus({ preventScroll: true });
  }

  function handleTermsFindShortcut(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!isTermsFindShortcut(event)) return;

    event.preventDefault();
    if (event.repeat) return;

    const reader = termsBodyRef.current;
    const query = reader?.contains(event.target as Node) ? getTermsSelection(reader) : undefined;
    focusTermsFind(query);
  }

  function focusTermsFind(query?: string) {
    if (!termsOpen) return;
    if (!termsFindOpen) openTermsFind(query);
    else {
      if (query && query !== termsQuery) resizeTermsReader(() => changeTermsQuery(query));
      termsFindInputRef.current?.focus({ preventScroll: true });
      termsFindInputRef.current?.select();
    }
  }

  function navigateTermsMatch(step: 1 | -1) {
    const terms = termsBodyRef.current;
    if (!terms || !termsMatches.length) return;

    const count = termsMatches.length;
    const firstIndex = step === 1 ? 0 : count - 1;
    const index = termsMatchIndex === null ? firstIndex : (termsMatchIndex + step + count) % count;
    const match = termsMatches[index].range;
    if (!terms.contains(match.commonAncestorContainer)) return;

    const origin = terms.scrollTop;
    setTermsFindOrigin((previous) => previous ?? origin);
    resizeTermsReader(() => setTermsMatchIndex(index), origin);
    scrollToTermsMatch(terms, match);
  }

  function scrollToTermsMatch(terms: HTMLElement, match: Range) {
    const offset = match.getBoundingClientRect().top - terms.getBoundingClientRect().top - terms.clientTop;
    termsArticleJump.current = null;
    scrollTermsTo(terms, terms.scrollTop + offset, readToEnd);
    refreshTermsProgress.current?.();
  }

  const currentTermsMatch = termsMatchIndex === null ? undefined : termsMatches[termsMatchIndex];
  const activeTermsRange = currentTermsMatch?.range;
  const activeTermsBlock = activeTermsRange?.startContainer.parentElement?.closest<HTMLElement>("h4, p, li");

  function readCurrentTermsMatch() {
    const terms = termsBodyRef.current;
    const block = activeTermsBlock;
    if (!terms || !activeTermsRange || !block || !terms.contains(block)) return;

    scrollToTermsMatch(terms, activeTermsRange);
    if (!block.hasAttribute("tabindex")) {
      block.tabIndex = -1;
      block.addEventListener("blur", () => block.removeAttribute("tabindex"), { once: true });
    }
    block.focus({ preventScroll: true });
  }

  const termsMatchCount = `${termsMatches.length} ${termsMatches.length === 1 ? "match" : "matches"}`;
  const termsFindStatus =
    termsMatchIndex === null ? termsMatchCount : `Match ${termsMatchIndex + 1} of ${termsMatches.length}`;
  const termsMatchesByArticle = useMemo(() => {
    const counts = new Map<string, number>();
    if (!termsArticleOnly) {
      for (const { range } of termsMatches) {
        const article = range.startContainer.parentElement?.closest("section")?.firstElementChild?.id;
        if (article?.startsWith(TERMS_ARTICLE_ID_PREFIX)) counts.set(article, (counts.get(article) ?? 0) + 1);
      }
    }
    return counts;
  }, [termsArticleOnly, termsMatches]);

  useEffect(() => {
    if (!termsFindOpen || typeof window === "undefined") return;

    function followTermsFindStorage({ key, storageArea }: StorageEvent) {
      if (key !== null && key !== TERMS_FIND_OPTIONS_KEY) return;
      try {
        if (storageArea !== window.localStorage) return;
      } catch {
        return;
      }
      setRememberTermsFind(readTermsFindOptions() !== null);
    }

    window.addEventListener("storage", followTermsFindStorage);
    return () => window.removeEventListener("storage", followTermsFindStorage);
  }, [termsFindOpen]);

  useEffect(() => {
    if (!termsMatches.length || typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") {
      return;
    }

    CSS.highlights.set(TERMS_FIND_ALL_HIGHLIGHT, new Highlight(...termsMatches.map(({ range }) => range)));
    return () => {
      CSS.highlights.delete(TERMS_FIND_ALL_HIGHLIGHT);
    };
  }, [termsMatches]);

  useEffect(() => {
    if (!activeTermsRange || typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") {
      return;
    }

    const highlight = new Highlight(activeTermsRange);
    highlight.priority = 1;
    CSS.highlights.set(TERMS_FIND_HIGHLIGHT, highlight);
    return () => {
      CSS.highlights.delete(TERMS_FIND_HIGHLIGHT);
    };
  }, [activeTermsRange]);

  function getTermsText() {
    const text = termsBodyRef.current?.innerText.trim();
    return text ? [TERMS_TITLE, TERMS_VERSION, "", text, ""].join("\n") : "";
  }

  function getTermsArticleText(article: number) {
    const heading = TERMS_ARTICLES[article - 1];
    const section = getTermsArticleHeading(article)?.parentElement;
    if (!heading || !section) return "";
    const body = Array.from(section.querySelectorAll<HTMLElement>(":scope > p, :scope > ol"), (part) => {
      if (part.tagName !== "OL") return part.innerText.trim();
      return Array.from(part.querySelectorAll<HTMLElement>(":scope > li"), (item, index) =>
        `${index + 1}. ${item.innerText.trim()}`,
      ).join("\n");
    }).join("\n\n");
    return body ? [TERMS_TITLE, TERMS_VERSION, "", "Excerpt", heading, "", body, ""].join("\n") : "";
  }

  async function copyTerms(trigger: HTMLButtonElement, article?: number) {
    if (article === 0) return;
    const request = ++termsCopyRequest.current;
    const label = article === undefined ? "Terms" : `Article ${article}`;
    const failure = article === undefined ? "Could not copy the terms." : `Could not copy article ${article}.`;
    const documentText = article === undefined ? getTermsText() : getTermsArticleText(article);
    setTermsActionStatus("");
    const copied = documentText ? await copyText(documentText, trigger) : false;
    if (request === termsCopyRequest.current && trigger.isConnected) {
      setTermsActionStatus(copied ? `${label} copied.` : failure);
    }
  }

  function downloadTerms(scope: "document" | "article") {
    const articleOnly = scope === "article";
    const documentText = articleOnly ? getTermsArticleText(selectedTermsArticle) : getTermsText();
    if (!documentText) return;
    const url = URL.createObjectURL(new Blob([documentText], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = articleOnly
      ? `superartex-terms-of-use-article-${selectedTermsArticle}.txt`
      : "superartex-terms-of-use.txt";
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function printTerms(trigger: HTMLButtonElement, scope: "document" | "article") {
    const articleOnly = scope === "article";
    const documentText = articleOnly ? getTermsArticleText(selectedTermsArticle) : getTermsText();
    if (!documentText || termsPrintCleanup.current) return;

    termsCopyRequest.current++;
    if (document.readyState !== "complete") {
      setTermsActionStatus("Wait for the page to finish loading before printing.");
      return;
    }
    setTermsActionStatus("");

    const terms = termsBodyRef.current;
    const readingPosition = terms?.scrollTop ?? 0;
    const article = document.createElement("article");
    article.dataset.printRoot = "sign-in-terms";
    article.textContent = documentText;
    const originalTitle = document.title;
    const printTitle = articleOnly ? `${TERMS_TITLE} · Article ${selectedTermsArticle}` : TERMS_TITLE;
    let printStarted = false;

    function beforePrint() {
      printStarted = true;
    }

    function finishPrint() {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", finishPrint);
      article.remove();
      if (document.title === printTitle) document.title = originalTitle;
      termsPrintCleanup.current = null;
      if (terms?.isConnected && termsBodyRef.current === terms) {
        scrollTermsTo(terms, readingPosition, readToEnd);
        if (trigger.isConnected && document.activeElement === document.body) trigger.focus({ preventScroll: true });
      }
    }

    termsPrintCleanup.current = finishPrint;
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", finishPrint);
    document.body.appendChild(article);
    document.title = printTitle;
    try {
      window.print();
    } catch {
      finishPrint();
      setTermsActionStatus(articleOnly ? `Could not print article ${selectedTermsArticle}.` : "Could not print the terms.");
      return;
    }
    if (!printStarted) finishPrint();
  }

  useEffect(() => () => termsPrintCleanup.current?.(), []);

  useEffect(() => {
    if (status !== "checking" && status !== "retrying") return;

    // Already signed in — go straight to the main UI (static export has no middleware to do this redirect).
    const token = auth.getToken();
    if (token) {
      // localStorage may still hold credentials while the cookie is gone. Sync first, then start a fresh request,
      // so a server-side guard or route cache cannot bounce the redirect back to the login page still in its checking state.
      auth.setToken(token);
      window.location.replace(getLoginDestination(window.location.search));
      return;
    }
    let active = true;
    api
      .authStatus()
      .then(({ initialized }) => {
        if (!active) return;
        if (!initialized) {
          router.replace("/setup");
          return;
        }
        if (retryButtonRef.current && document.activeElement === retryButtonRef.current) passwordRef.current?.focus();
        setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("unavailable");
      });
    return () => {
      active = false;
    };
  }, [router, status]);

  useEffect(() => {
    if (status !== "unavailable" || loading) return;

    function retryStatusOnReconnect() {
      setStatus("retrying");
    }

    window.addEventListener("online", retryStatusOnReconnect);
    return () => window.removeEventListener("online", retryStatusOnReconnect);
  }, [loading, status]);

  useEffect(() => {
    if (cooldownDeadline === undefined) return;

    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((cooldownDeadline - Date.now()) / 1000));
      setCooldown((current) =>
        current?.deadline === cooldownDeadline && current.seconds !== seconds ? { ...current, seconds } : current,
      );
      if (seconds === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownDeadline]);

  useEffect(() => {
    function trackFocus(event: FocusEvent) {
      // A disabled submit button can leave focus on the body while sign-in is pending.
      if (event.target !== document.body) focusRevision.current++;
    }

    document.addEventListener("focusin", trackFocus);
    return () => document.removeEventListener("focusin", trackFocus);
  }, []);

  useEffect(() => {
    if (credentialError?.focusRevision === focusRevision.current && document.hasFocus()) {
      passwordRef.current?.focus();
    }
  }, [credentialError]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || retrying || (cooldownDeadline !== undefined && cooldownDeadline > Date.now())) return;
    setCooldown(null);
    setCredentialError(null);
    if (!agreed) {
      setError("Please read and agree to the Terms of Use first");
      return;
    }
    setLoading(true);
    setError("");
    const submittedPasswordRevision = passwordRevision.current;
    const active = document.activeElement;
    const canRestoreFocus =
      active === document.body || active === passwordRef.current || active === submitButtonRef.current;
    const submittedFocusRevision = canRestoreFocus ? focusRevision.current : null;
    try {
      const { token } = await api.login("SUPERARTEX", password);
      auth.setToken(token);
      window.location.replace(getLoginDestination(window.location.search));
    } catch (error) {
      if (error instanceof LoginError && error.reason === "invalid-credentials") {
        if (passwordRevision.current === submittedPasswordRevision) {
          setCredentialError({ message: error.message, focusRevision: submittedFocusRevision });
        }
      } else if (error instanceof LoginError && error.retryAfterSeconds !== undefined) {
        const seconds = error.retryAfterSeconds;
        setCooldown({ deadline: Date.now() + seconds * 1000, seconds });
        setError("Too many login attempts.");
      } else {
        setError(error instanceof LoginError ? error.message : "Unable to connect to the backend service");
      }
    } finally {
      setLoading(false);
    }
  }

  if (status === "checking") {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        Checking login state…
      </p>
    );
  }

  return (
    <>
      <header className={styles.intro}>
        <h1 className={styles.title}>Sign in</h1>
      </header>
      {(retrying || status === "unavailable") && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
          {retrying ? (
            <p role="status" className="grow text-muted-foreground">
              Checking sign-in state…
            </p>
          ) : (
            <p role="alert" className="grow text-destructive">
              Unable to check sign-in state.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            ref={retryButtonRef}
            aria-disabled={retrying || loading}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (!loading && status === "unavailable") setStatus("retrying");
            }}
          >
            Retry status check
          </Button>
        </div>
      )}
      <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="space-y-2">
          <Label htmlFor="username">Username</Label>
          <Input
            id="username"
            name="username"
            autoComplete="username"
            value="SUPERARTEX"
            readOnly
            className="h-11 bg-muted font-mono text-muted-foreground"
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="password">Password</Label>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-controls="password"
              disabled={!canClearPassword}
              onClick={clearPassword}
            >
              Clear password
            </Button>
          </div>
          <PasswordInput
            key={passwordFieldVersion}
            id="password"
            name="password"
            ref={passwordRef}
            value={password}
            onChange={(e) => {
              passwordRevision.current++;
              setPassword(e.target.value);
              setCredentialError(null);
            }}
            placeholder="Enter your password"
            autoFocus={passwordFieldVersion === 0}
            autoComplete="current-password"
            aria-invalid={credentialError ? true : undefined}
            aria-describedby={credentialError ? PASSWORD_ERROR_ID : undefined}
            className="h-11 bg-card"
          />
          {credentialError && (
            <p id={PASSWORD_ERROR_ID} role="alert" className="text-destructive text-sm">
              {credentialError.message}
            </p>
          )}
        </div>
        <div className="flex items-start gap-2.5 border-t border-b py-3">
          <Checkbox
            id="agree-terms"
            aria-labelledby="agree-terms-label agree-terms-link"
            checked={agreed}
            onCheckedChange={(v) => setAgreed(v === true)}
            className="mt-0.5"
          />
          <div className="text-muted-foreground text-sm leading-5">
            <Label id="agree-terms-label" htmlFor="agree-terms" className="inline font-normal leading-5">
              I have read and agree to
            </Label>{" "}
            <button
              id="agree-terms-link"
              ref={termsTriggerRef}
              type="button"
              onClick={() => {
                setReadToEnd(false);
                setTermsAtStart(true);
                setTermsScrollProgress(0);
                setCurrentTermsArticle(0);
                setSelectedTermsArticle(0);
                setBookmarkedTermsArticle(parseTermsArticleBookmark(getLocalStorageValue(TERMS_ARTICLE_BOOKMARK_KEY)));
                if (!temporaryTermsTextSettings) restoreSavedTermsTextSettings();
                setTermsExpanded(false);
                setTermsOpen(true);
              }}
              className="cursor-pointer font-medium text-primary underline decoration-primary/45 underline-offset-4 hover:decoration-primary"
            >
              Terms of Use
            </button>
          </div>
        </div>
        {error && (!cooldown || secondsLeft > 0) && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        {secondsLeft > 0 && (
          <p className="text-muted-foreground text-sm">
            Try again in {secondsLeft} {secondsLeft === 1 ? "second" : "seconds"}.
          </p>
        )}
        {cooldown && (
          <p role="status" className={secondsLeft > 0 ? "sr-only" : "text-muted-foreground text-sm"}>
            {secondsLeft === 0 ? "You can try signing in again." : ""}
          </p>
        )}
        <Button
          ref={submitButtonRef}
          type="submit"
          className="h-11 w-full justify-between px-4"
          disabled={loading || retrying || secondsLeft > 0 || !password || !agreed}
        >
          {loading ? "Signing in..." : "Sign in"}
          <ArrowRight aria-hidden="true" />
        </Button>
      </form>

      <Dialog
        open={termsOpen}
        onOpenChange={(open) => {
          if (!open) {
            const readingPosition = termsBodyRef.current?.scrollTop ?? 0;
            if (readToEnd) setTermsResumePosition(null);
            else if (readingPosition > 0) setTermsResumePosition(readingPosition);
            termsCopyRequest.current++;
            setTermsActionStatus("");
            closeTermsFind();
          }
          setTermsOpen(open);
        }}
      >
        <DialogContent
          data-expanded={termsExpanded}
          onEscapeKeyDown={handleTermsFindEscape}
          onKeyDown={handleTermsFindShortcut}
          className={cn(
            "grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 transition-none sm:max-w-2xl",
            termsExpanded && "h-dvh max-h-dvh max-w-none grid-rows-[auto_minmax(6rem,1fr)_auto] rounded-none sm:max-w-4xl",
          )}
          onOpenAutoFocus={(event) => {
            const terms = termsBodyRef.current;
            if (!terms) return;
            event.preventDefault();
            terms.scrollTop = 0;
            terms.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            if (!termsTriggerRef.current) return;
            event.preventDefault();
            termsTriggerRef.current.focus({ preventScroll: true });
          }}
        >
          <DialogHeader className="flex-row items-center gap-3 border-b px-6 py-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <DialogTitle className="text-base">{TERMS_TITLE}</DialogTitle>
              <DialogDescription className="text-xs">
                {TERMS_VERSION} · Please read all the following terms in full before signing in
              </DialogDescription>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="flex max-w-full flex-wrap items-center gap-2">
                  <NativeSelect
                    className="min-w-32 max-w-52"
                    size="sm"
                    aria-label="Jump to article"
                    aria-controls={TERMS_TEXT_ID}
                    value={selectedTermsArticle || ""}
                    onChange={(event) => changeSelectedTermsArticle(Number(event.currentTarget.value))}
                  >
                    <NativeSelectOption value="" disabled>
                      Jump to article
                    </NativeSelectOption>
                    {TERMS_ARTICLES.map((article, index) => {
                      const number = index + 1;
                      const count = termsMatchesByArticle.get(`${TERMS_ARTICLE_ID_PREFIX}${number}`);
                      const label = count ? `${article} (${count} ${count === 1 ? "match" : "matches"})` : article;
                      return (
                        <NativeSelectOption key={article} value={number}>
                          {label}
                        </NativeSelectOption>
                      );
                    })}
                  </NativeSelect>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label="Go to selected article"
                    aria-controls={TERMS_TEXT_ID}
                    disabled={!selectedTermsArticle}
                    onClick={() => jumpToTermsArticle(selectedTermsArticle)}
                  >
                    Go
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label="Copy selected article"
                    title="Copy selected article"
                    disabled={!selectedTermsArticle}
                    onClick={(event) => void copyTerms(event.currentTarget, selectedTermsArticle)}
                  >
                    <Copy aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label="Download selected article"
                    title="Download selected article"
                    disabled={!selectedTermsArticle}
                    onClick={() => downloadTerms("article")}
                  >
                    <Download aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label="Print selected article"
                    title="Print selected article"
                    disabled={!selectedTermsArticle}
                    onClick={(event) => printTerms(event.currentTarget, "article")}
                  >
                    <Printer aria-hidden="true" />
                  </Button>
                </div>
                <ThemeSwitcher className="size-7 shrink-0" />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-controls={TERMS_TEXT_ID}
                  aria-pressed={termsExpanded}
                  onClick={() => resizeTermsReader(() => setTermsExpanded(!termsExpanded))}
                >
                  Expand Terms reader
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-controls={termsFindOpen ? TERMS_FIND_ID : undefined}
                  aria-expanded={termsFindOpen}
                  aria-keyshortcuts="Control+F Meta+F"
                  onClick={toggleTermsFind}
                >
                  Find in Terms
                </Button>
                <TermsKeyboardHelp onFind={focusTermsFind} />
                {bookmarkedTermsArticle !== null && (
                  <div ref={termsBookmarkActions} className="flex max-w-full flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-description={TERMS_ARTICLES[bookmarkedTermsArticle - 1]}
                      onClick={() => jumpToTermsArticle(bookmarkedTermsArticle)}
                    >
                      Go to bookmarked article
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label="Remove Terms bookmark"
                      aria-description={TERMS_ARTICLES[bookmarkedTermsArticle - 1]}
                      title="Remove Terms bookmark"
                      onClick={() => changeTermsArticleBookmark(null)}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </div>
                )}
                {termsResumePosition !== null && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-controls={TERMS_TEXT_ID}
                    onClick={resumeTermsReading}
                  >
                    Resume reading Terms
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-controls={termsTextSettingsOpen ? TERMS_TEXT_SETTINGS_ID : undefined}
                  aria-expanded={termsTextSettingsOpen}
                  onClick={() => resizeTermsReader(() => setTermsTextSettingsOpen(!termsTextSettingsOpen))}
                >
                  Terms text settings
                </Button>
                {termsTextSettingsOpen && (
                  <div id={TERMS_TEXT_SETTINGS_ID} className="flex basis-full flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Label htmlFor={TERMS_TEXT_SIZE_ID} className="text-xs">
                        Terms text size
                      </Label>
                      <NativeSelect
                        id={TERMS_TEXT_SIZE_ID}
                        size="sm"
                        aria-controls={TERMS_TEXT_ID}
                        value={termsTextSize}
                        onChange={(event) => changeTermsTextSize(event.currentTarget.value)}
                      >
                        {Object.entries(termsTextSizes).map(([size, { label }]) => (
                          <NativeSelectOption key={size} value={size}>
                            {label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-pressed={termsExtraLineSpacing}
                      onClick={toggleTermsLineSpacing}
                    >
                      Extra line spacing
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-pressed={termsHighContrast}
                      onClick={toggleTermsContrast}
                    >
                      High contrast Terms text
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="aria-disabled:opacity-50"
                      aria-controls={TERMS_TEXT_ID}
                      aria-disabled={!termsTextCustomized}
                      aria-label="Reset Terms text settings"
                      onClick={resetTermsText}
                    >
                      Reset text
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-pressed={temporaryTermsTextSettings}
                      aria-description="Changes apply on this page until reload. Turning this off restores your saved text settings."
                      onClick={toggleTemporaryTermsTextSettings}
                    >
                      Use temporary text settings
                    </Button>
                  </div>
                )}
                {termsFindOpen && (
                  <div id={TERMS_FIND_ID} className="flex basis-full flex-wrap items-center gap-1.5">
                    <Input
                      ref={termsFindInputRef}
                      type="search"
                      aria-label="Search Terms"
                      aria-controls={TERMS_TEXT_ID}
                      aria-keyshortcuts={["Enter Shift+Enter", termsQuery && "Escape", activeTermsRange && "Alt+Enter"]
                        .filter(Boolean)
                        .join(" ")}
                      placeholder="Search Terms"
                      maxLength={TERMS_FIND_MAX_LENGTH}
                      className="h-7 w-36 min-w-0 appearance-none text-sm [&::-webkit-search-cancel-button]:hidden"
                      value={termsQuery}
                      onChange={(event) => changeTermsQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (
                          event.key !== "Enter" ||
                          event.nativeEvent.isComposing ||
                          event.nativeEvent.keyCode === 229 ||
                          event.ctrlKey ||
                          event.metaKey ||
                          !termsMatches.length
                        ) {
                          return;
                        }
                        if (event.altKey) {
                          if (!activeTermsRange || event.shiftKey) return;
                          event.preventDefault();
                          readCurrentTermsMatch();
                          return;
                        }
                        event.preventDefault();
                        navigateTermsMatch(event.shiftKey ? -1 : 1);
                      }}
                    />
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      aria-label="Clear Terms search"
                      disabled={!termsQuery}
                      onClick={clearTermsSearch}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      aria-label="Previous match"
                      disabled={!termsMatches.length}
                      onClick={() => navigateTermsMatch(-1)}
                    >
                      <ChevronUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      aria-label="Next match"
                      disabled={!termsMatches.length}
                      onClick={() => navigateTermsMatch(1)}
                    >
                      <ChevronDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      aria-label="Return to reading spot"
                      aria-controls={TERMS_TEXT_ID}
                      title="Return to reading spot"
                      disabled={termsFindOrigin === null}
                      onClick={returnFromTermsFind}
                    >
                      <Undo2 aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      disabled={!activeTermsRange}
                      onClick={readCurrentTermsMatch}
                    >
                      Read current Terms match
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-pressed={termsArticleOnly}
                      disabled={!selectedTermsArticle}
                      onClick={toggleTermsArticleScope}
                    >
                      Selected article only
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-pressed={termsHeadingsOnly}
                      onClick={toggleTermsHeadingsOnly}
                    >
                      Article titles only
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-pressed={termsFindOptions.wholeWords}
                      onClick={() => changeTermsFindOptions({ wholeWords: !termsFindOptions.wholeWords })}
                    >
                      Whole words only
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-controls={TERMS_TEXT_ID}
                      aria-pressed={termsFindOptions.matchCase}
                      onClick={() => changeTermsFindOptions({ matchCase: !termsFindOptions.matchCase })}
                    >
                      Match case
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-pressed={rememberTermsFind}
                      title="Remember Match case and Whole words only in this browser"
                      onClick={toggleRememberTermsFind}
                    >
                      Remember Find options
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="aria-disabled:opacity-50"
                      aria-controls={TERMS_TEXT_ID}
                      aria-disabled={!termsFindCustomized}
                      onClick={resetTermsFindOptions}
                    >
                      Reset Terms Find options
                    </Button>
                    <span
                      role="status"
                      className="wrap-anywhere min-h-4 min-w-0 basis-full text-muted-foreground text-xs leading-4"
                    >
                      <span>{termsQuery.trim() ? termsFindStatus : ""}</span>
                      {currentTermsMatch && <span> · {currentTermsMatch.preview}</span>}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </DialogHeader>

          <section
            id={TERMS_TEXT_ID}
            ref={attachTermsBody}
            aria-label="Terms text"
            aria-describedby={TERMS_SECTION_SHORTCUTS_ID}
            aria-keyshortcuts={`${TERMS_PREVIOUS_SECTION_KEY} ${TERMS_NEXT_SECTION_KEY}`}
            data-terms-high-contrast={termsHighContrast || undefined}
            onKeyDown={handleTermsSectionShortcut}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need focus inside the scrollable Terms.
            tabIndex={0}
            className={cn(
              "relative space-y-5 overflow-y-auto px-6 py-5 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
              "[&_:is(p,li):focus-visible]:outline-2 [&_:is(p,li):focus-visible]:outline-ring [&_:is(p,li):focus-visible]:-outline-offset-2",
              termsExpanded ? "mx-auto w-[calc(100%-2rem)] sm:w-full sm:max-w-2xl" : "max-h-[60vh]",
              termsTextSizes[termsTextSize].className,
              termsExtraLineSpacing ? "leading-[1.95]" : "leading-relaxed",
            )}
          >
            <p className="rounded-lg border bg-muted/40 p-3 text-foreground/80">
              This Terms of Use and Disclaimer (the "Statement") is the agreement between you and the SUPERARTEX
              project authors and contributors regarding your use of this software. Please read it carefully and fully understand each provision before use, especially the disclaimer, liability-limitation, and prohibition clauses highlighted in bold or color blocks.
              <span className="font-medium text-foreground">
                {" "}
                Once you download, install, access, or use this software in any way, you are deemed to have read, understood, and agreed to be bound by all of this Statement.
              </span>
            </p>

            <section className="space-y-1.5">
              <TermsArticleHeading number={1} />
              <p className="pl-7">
                This software (SUPERARTEX) is an open-source program released under the GNU Affero General Public License
                v3.0 (AGPL-3.0). You may freely use, copy, modify, and distribute it under that license; however, any derivative work (including online services provided to third parties over a network) must likewise be open-sourced under
                the AGPL-3.0 license with the complete corresponding source code made public to its users. The full AGPL-3.0 terms are governed by the accompanying LICENSE file.
              </p>
            </section>

            <section className="space-y-1.5">
              <TermsArticleHeading number={2} />
              <p className="pl-7">
                This software is a security-testing platform. You may use it for: personal study, code research, and technical verification in environments you set up yourself; security testing of systems you own; security testing of third-party systems when you hold the owner's explicit authorization; and testing within the written scope of a bug bounty or vulnerability disclosure program, in compliance with that program's rules of engagement. You are responsible for obtaining and keeping proof of authorization, for staying inside the authorized scope, and for the safety and proportionality of every action the software takes on your behalf.
              </p>
            </section>

            <section className="space-y-2">
              <TermsArticleHeading number={3} warning />
              <ol className="ml-7 list-decimal space-y-1.5 rounded-lg border border-destructive/20 bg-destructive/5 p-3 pl-8 text-foreground/80 marker:text-destructive/70">
                <li>
                  Strictly forbidden: scanning, probing, exploiting, or attacking any system whose owner has not explicitly authorized you to test it, or exceeding the authorized scope or a program's rules of engagement once granted;
                </li>
                <li>Strictly forbidden: using this software for illegal intrusion, data theft, extortion, denial of service (DoS/DDoS), or any destructive or criminal activity;</li>
                <li>Strictly forbidden: removing, tampering with, or circumventing any copyright, license, or security notice in this software or its output;</li>
                <li>Strictly forbidden: engaging in any conduct that violates the laws, regulations, or regulatory rules of your country or region.</li>
              </ol>
            </section>

            <section className="space-y-1.5">
              <TermsArticleHeading number={4} />
              <p className="pl-7">
                The copyright and related intellectual property of this software belong to the project authors and contributors, who grant
                you the corresponding rights within the scope of the AGPL-3.0 license. Beyond the rights expressly granted by that license, this Statement grants you no other rights, expressly or by implication.
              </p>
            </section>

            <section className="space-y-1.5">
              <TermsArticleHeading number={5} />
              <p className="pl-7">
                This software is a self-deployable open-source program; the authors run no centralized service and neither collect nor upload your usage data. All data you generate, process, or touch while using it stays under your control, and you are responsible for its legality and security; any consequence of improper data handling is yours to bear.
              </p>
            </section>

            <section className="space-y-1.5">
              <TermsArticleHeading number={6} />
              <p className="pl-7">
                You must comply on your own with all laws and regulations of your country or region on cybersecurity, data security and personal-information protection, computer crime, and the like (for example, laws on unauthorized access to computer systems, on personal-data protection, and on the responsibilities of security researchers and penetration testers in your jurisdiction).
                <span className="font-medium text-foreground">
                  {" "}
                  All legal liability and consequences arising from your violation of the above laws and regulations or of this Statement are borne by you alone and have nothing to do with this software's authors and contributors.
                </span>
              </p>
            </section>

            <section className="space-y-1.5">
              <TermsArticleHeading number={7} />
              <p className="pl-7">
                This software is provided on an "AS IS" and "AS
                AVAILABLE" basis, without any express or implied warranty, including but not limited to warranties of merchantability, fitness for a particular purpose, accuracy, and non-infringement. To the maximum extent permitted by applicable law, this software's authors and contributors are not liable for any direct, indirect, incidental, special, or consequential loss arising from using or being unable to use this software (regardless of whether it is used properly), including but not limited to data loss, system damage, business interruption, loss of profit, or legal disputes.
              </p>
            </section>

            <section className="space-y-1.5">
              <TermsArticleHeading number={8} />
              <p className="pl-7">
                The authors may update this Statement from time to time as laws, regulations, or project development require; the updated version ships with the project and takes effect on its publication date, and your continued use of this software means you accept the revised terms. To the extent permitted by law, the authors hold the final right of interpretation of this Statement. If any provision of this Statement is held invalid, the remaining provisions stay in effect.
              </p>
            </section>
          </section>

          <DialogFooter className="mx-0 mb-0 flex-col items-stretch gap-2 rounded-b-xl px-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0 basis-full space-y-1.5">
              <div className="grid items-center gap-2 text-muted-foreground text-xs sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="flex min-w-0 items-center gap-2">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    className="aria-disabled:opacity-50"
                    aria-label="Previous Terms section"
                    title="Previous Terms section (left bracket)"
                    aria-controls={TERMS_TEXT_ID}
                    aria-disabled={currentTermsArticle === 0}
                    onClick={() => jumpToAdjacentTermsSection(-1)}
                  >
                    <ChevronLeft aria-hidden="true" />
                  </Button>
                  <span
                    id={TERMS_CURRENT_ARTICLE_ID}
                    className="min-w-0 flex-1 truncate text-foreground"
                    title={currentTermsArticleLabel}
                  >
                    {currentTermsArticleLabel}
                  </span>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    className="aria-disabled:opacity-50"
                    aria-label="Next Terms section"
                    title="Next Terms section (right bracket)"
                    aria-controls={TERMS_TEXT_ID}
                    aria-disabled={currentTermsArticle === TERMS_ARTICLES.length}
                    onClick={() => jumpToAdjacentTermsSection(1)}
                  >
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <progress
                    aria-label="Terms scroll progress"
                    aria-describedby={TERMS_CURRENT_ARTICLE_ID}
                    className="h-2 min-w-0 flex-1 accent-primary sm:w-24"
                    value={termsScrollProgress}
                    max={100}
                  />
                  <span aria-hidden="true" className="min-w-8 text-right tabular-nums">
                    {termsScrollProgress}%
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="aria-disabled:opacity-50"
                    aria-label="Back to top of Terms"
                    aria-controls={TERMS_TEXT_ID}
                    aria-disabled={termsAtStart && currentTermsArticle === 0}
                    onClick={returnToTermsStart}
                  >
                    Back to top
                  </Button>
                </div>
              </div>
              <p id={TERMS_SECTION_SHORTCUTS_ID} className="sr-only">
                Press left bracket for the previous section or right bracket for the next section while reading the Terms.
              </p>
              <p role="status" className="text-muted-foreground text-xs">
                {readToEnd ? "You have read all the terms" : "Scroll the terms to the bottom to confirm"}
              </p>
              <p role="status" className={termsActionStatus ? "text-muted-foreground text-xs" : "sr-only"}>
                {termsActionStatus}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-describedby={TERMS_CURRENT_ARTICLE_ID}
                aria-pressed={currentTermsArticle !== 0 && currentTermsArticle === bookmarkedTermsArticle}
                aria-disabled={currentTermsArticle === 0}
                className="aria-disabled:opacity-50"
                onClick={toggleTermsArticleBookmark}
              >
                Bookmark current article
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-describedby={TERMS_CURRENT_ARTICLE_ID}
                aria-disabled={currentTermsArticle === 0}
                className="aria-disabled:opacity-50"
                onClick={(event) => void copyTerms(event.currentTarget, currentTermsArticle)}
              >
                Copy current article
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={(event) => void copyTerms(event.currentTarget)}>
                Copy terms as text
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => downloadTerms("document")}>
                Download terms as text
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => printTerms(event.currentTarget, "document")}
              >
                Print terms
              </Button>
            </div>
            <DialogClose asChild>
              <Button
                type="button"
                disabled={!readToEnd}
                onClick={() => {
                  setAgreed(true);
                  setError("");
                }}
              >
                I have read and agree to all the terms
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
