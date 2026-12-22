import * as React from "react";

import { ChevronDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Toggle } from "@/components/ui/toggle";
import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import { REPORT_FIND_SHORTCUT_KEY, REPORT_READ_MATCH_SHORTCUT } from "@/lib/workspace-shortcuts";

const highlightName = "superartex-report-match";
const allMatchesHighlightName = "superartex-report-matches";
const allMatchesLimit = 2000;
const matchContextLength = 44;
const excerptMatchLength = 96;
const findOptionsStorageKey = "superartex_report_find_options";
const headingSelector = "h1, h2, h3, h4, h5, h6";
const blockSelector = `p, li, pre, blockquote, th, td, ${headingSelector}`;
const hiddenSelector = '[hidden], [aria-hidden="true"], .sr-only';
const wordCharacterClass = String.raw`[\p{L}\p{N}\p{M}_]`;
const latinAccentClusters = /\p{Script=Latin}\p{M}*/gu;

type AccentOffset = { start: number; end: number; originalStart: number; originalEnd: number };
type AccentFold = { text: string; offsets: AccentOffset[] };
type TextBlock = {
  element: Element;
  sectionHeading: Element | null;
  isCodeBlock: boolean;
  isInTable: boolean;
  text: string;
  segments: { node: Text; start: number }[];
  accentFold?: AccentFold;
};
type Match = { block: TextBlock; start: number; end: number };
const initialSelection = { index: 0, scrollRequested: false };
const emptyResults = { matches: [] as Match[], matchNumber: "", invalidMatchNumber: false };

const defaultFindOptions = {
  matchCase: false,
  ignoreAccents: false,
  ignoreQuoteStyle: false,
  wholeWords: false,
  headingsOnly: false,
  skipCodeBlocks: false,
  skipTables: false,
  highlightAll: false,
  wrapNavigation: true,
  keepReadingPosition: false,
};
type FindOptions = typeof defaultFindOptions;
type FindScope = "report" | "section" | "block";

function readRememberedFindOptions(): FindOptions | null {
  const text = getLocalStorageValue(findOptionsStorageKey);
  if (!text) return null;

  try {
    const value: unknown = JSON.parse(text);
    if (
      !value ||
      typeof value !== "object" ||
      Object.keys(value).some((key) => !Object.hasOwn(defaultFindOptions, key))
    ) {
      return null;
    }
    const {
      matchCase,
      ignoreAccents = defaultFindOptions.ignoreAccents,
      ignoreQuoteStyle = defaultFindOptions.ignoreQuoteStyle,
      wholeWords,
      headingsOnly,
      skipCodeBlocks,
      skipTables = defaultFindOptions.skipTables,
      highlightAll,
      wrapNavigation = defaultFindOptions.wrapNavigation,
      keepReadingPosition = defaultFindOptions.keepReadingPosition,
    } = value as Record<string, unknown>;
    if (
      typeof matchCase === "boolean" &&
      typeof ignoreAccents === "boolean" &&
      typeof ignoreQuoteStyle === "boolean" &&
      typeof wholeWords === "boolean" &&
      typeof headingsOnly === "boolean" &&
      typeof skipCodeBlocks === "boolean" &&
      typeof skipTables === "boolean" &&
      typeof highlightAll === "boolean" &&
      typeof wrapNavigation === "boolean" &&
      typeof keepReadingPosition === "boolean"
    ) {
      return {
        matchCase,
        ignoreAccents,
        ignoreQuoteStyle,
        wholeWords,
        headingsOnly,
        skipCodeBlocks,
        skipTables,
        highlightAll,
        wrapNavigation,
        keepReadingPosition,
      };
    }
  } catch {
    // Stored preferences can be malformed.
  }
  return null;
}

function indexPreview(preview: HTMLElement) {
  const blocks: TextBlock[] = [];
  const walker = preview.ownerDocument.createTreeWalker(preview, NodeFilter.SHOW_TEXT);
  let sectionHeading: Element | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (!node.length || !parent || parent.closest(hiddenSelector)) continue;
    const element = parent.closest(blockSelector) ?? preview.firstElementChild ?? preview;
    let block = blocks.at(-1);
    if (!block || block.element !== element) {
      if (element.matches(headingSelector) && element.textContent?.trim()) sectionHeading = element;
      block = {
        element,
        sectionHeading,
        isCodeBlock: element.closest("pre") !== null,
        isInTable: element.closest("table") !== null,
        text: "",
        segments: [],
      };
      blocks.push(block);
    }
    block.segments.push({ node, start: block.text.length });
    block.text += node.data;
  }
  return blocks;
}

function getSectionBlocks(blocks: TextBlock[], heading: HTMLHeadingElement, nextHeading?: HTMLHeadingElement) {
  const start = blocks.findIndex((block) => block.element === heading);
  const end = nextHeading ? blocks.findIndex((block) => block.element === nextHeading) : blocks.length;
  return start >= 0 && end > start ? blocks.slice(start, end) : [];
}

function foldLatinAccents(cluster: string) {
  if (cluster.length === 1 && cluster.charCodeAt(0) < 128) return cluster;
  return cluster.normalize("NFD").replace(/(?=\p{Diacritic})\p{M}/gu, "");
}

function foldBlockAccents(text: string): AccentFold {
  const offsets: AccentOffset[] = [];
  let removed = 0;
  const folded = text.replace(latinAccentClusters, (cluster: string, originalStart: number) => {
    const replacement = foldLatinAccents(cluster);
    if (replacement === cluster) return cluster;

    // Keep only changed clusters. The most recent correction accounts for all earlier shifts.
    const start = originalStart - removed;
    const end = start + replacement.length;
    const originalEnd = originalStart + cluster.length;
    offsets.push({ start, end, originalStart, originalEnd });
    removed = originalEnd - end;
    return replacement;
  });
  return { text: folded, offsets };
}

function originalAccentOffset(offsets: AccentOffset[], offset: number, boundary: "start" | "end") {
  let low = 0;
  let high = offsets.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (offsets[middle].start <= offset) low = middle + 1;
    else high = middle;
  }
  const correction = offsets[low - 1];
  if (!correction) return offset;
  if (offset >= correction.end) return offset + correction.originalEnd - correction.end;
  if (offset === correction.start || boundary === "start") return correction.originalStart;
  return correction.originalEnd;
}

function findMatches(
  blocks: TextBlock[],
  query: string,
  {
    matchCase,
    ignoreAccents,
    ignoreQuoteStyle,
    wholeWords,
    headingsOnly,
    skipCodeBlocks,
    skipTables,
  }: Pick<
    FindOptions,
    "matchCase" | "ignoreAccents" | "ignoreQuoteStyle" | "wholeWords" | "headingsOnly" | "skipCodeBlocks" | "skipTables"
  >,
) {
  const searchTerm = ignoreAccents ? query.replace(latinAccentClusters, foldLatinAccents) : query;
  const words = searchTerm.split(/\s+/).map((word) => {
    const literal = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Match equivalent punctuation in the pattern so result ranges retain the original text.
    return ignoreQuoteStyle ? literal.replace(/['‘’]/g, "['‘’]").replace(/["“”]/g, '["“”]') : literal;
  });
  const phrase = words.join("\\s+");
  const source = wholeWords ? `(?<!${wordCharacterClass})${phrase}(?!${wordCharacterClass})` : phrase;
  const pattern = new RegExp(source, matchCase ? "gu" : "giu");
  const matches: Match[] = [];
  for (const block of blocks) {
    if ((skipCodeBlocks && block.isCodeBlock) || (skipTables && block.isInTable)) continue;
    if (headingsOnly && !block.element.matches(headingSelector)) continue;
    if (ignoreAccents) block.accentFold ??= foldBlockAccents(block.text);
    const folded = ignoreAccents ? block.accentFold : undefined;
    for (const match of (folded?.text ?? block.text).matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      matches.push({
        block,
        start: folded ? originalAccentOffset(folded.offsets, start, "start") : start,
        end: folded ? originalAccentOffset(folded.offsets, end, "end") : end,
      });
    }
  }
  return matches;
}

function startOfCodePoint(text: string, offset: number) {
  // Indexed match offsets use UTF-16, so a context cut can fall within a surrogate pair.
  return offset > 0 && (text.codePointAt(offset - 1) ?? 0) > 0xffff ? offset - 1 : offset;
}

function getMatchContext({ block: { text }, start, end }: Match) {
  const contextStart = startOfCodePoint(text, Math.max(0, start - matchContextLength));
  const contextEnd = startOfCodePoint(text, Math.min(text.length, end + matchContextLength));
  const before = text.slice(contextStart, start).replace(/\s+/g, " ").trimStart();
  const matched = text.slice(start, end).replace(/\s+/g, " ");
  const after = text.slice(end, contextEnd).replace(/\s+/g, " ").trimEnd();
  const matchEnd = startOfCodePoint(matched, Math.min(matched.length, excerptMatchLength));

  return {
    before: contextStart > 0 ? `…${before}` : before,
    matched: matchEnd < matched.length ? `${matched.slice(0, matchEnd)}…` : matched,
    after: contextEnd < text.length ? `${after}…` : after,
  };
}

function findSegment(segments: TextBlock["segments"], offset: number) {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (segments[middle].start <= offset) low = middle + 1;
    else high = middle;
  }
  return segments[low - 1];
}

function createMatchRange(preview: HTMLElement, { block, start, end }: Match) {
  const first = findSegment(block.segments, start);
  const last = findSegment(block.segments, end - 1);
  if (!first || !last || !preview.contains(block.element)) return;
  if (!block.element.contains(first.node) || !block.element.contains(last.node)) return;

  const startOffset = start - first.start;
  const endOffset = end - last.start;
  if (startOffset >= first.node.length || endOffset > last.node.length) return;

  const range = preview.ownerDocument.createRange();
  range.setStart(first.node, startOffset);
  range.setEnd(last.node, endOffset);
  return range;
}

function getHighlightRegistry() {
  return typeof CSS !== "undefined" && typeof Highlight !== "undefined" ? CSS.highlights : undefined;
}

function markCurrentMatch(preview: HTMLElement, match: Match, scrollToResult: boolean) {
  const range = createMatchRange(preview, match);
  if (!range) return;

  if (scrollToResult) {
    const innerScroll = range.startContainer.parentElement?.closest<HTMLElement>("pre, [data-report-table-scroll]");
    if (innerScroll) {
      const header =
        preview.dataset?.keepTableHeaders === "true" && innerScroll.hasAttribute("data-report-sticky-table-header")
          ? innerScroll.querySelector(":scope > table > thead")
          : null;
      scrollToMatch(innerScroll, range, header?.contains(range.startContainer) ? null : header);
    }
    scrollToMatch(preview, range);
  }

  const registry = getHighlightRegistry();
  if (registry) {
    registry.set(highlightName, new Highlight(range));
    return () => registry.delete(highlightName);
  }

  match.block.element.setAttribute("data-report-match", "");
  return () => match.block.element.removeAttribute("data-report-match");
}

function highlightMatches(preview: HTMLElement, matches: Match[]) {
  const markedMatches = matches.slice(0, allMatchesLimit);
  const registry = getHighlightRegistry();
  if (registry) {
    const highlight = new Highlight();
    highlight.priority = -1;
    for (const match of markedMatches) {
      const range = createMatchRange(preview, match);
      if (range) highlight.add(range);
    }
    registry.set(allMatchesHighlightName, highlight);
    return () => registry.delete(allMatchesHighlightName);
  }

  const elements = new Set<Element>();
  for (const { block } of markedMatches) {
    const { element } = block;
    if (elements.has(element) || !preview.contains(element)) continue;
    elements.add(element);
    element.setAttribute("data-report-matches", "");
  }
  return () => {
    for (const element of elements) element.removeAttribute("data-report-matches");
  };
}

function scrollToMatch(container: HTMLElement, range: Range, stickyHeader?: Element | null) {
  const match = range.getClientRects()[0];
  if (!match) return;

  const bounds = container.getBoundingClientRect();
  const top = bounds.top + container.clientTop;
  const visibleTop = Math.max(top, stickyHeader?.getBoundingClientRect().bottom ?? top);
  const left = bounds.left + container.clientLeft;
  const bottom = top + container.clientHeight;
  const right = left + container.clientWidth;
  if (match.top < visibleTop) container.scrollTop += match.top - visibleTop - 4;
  else if (match.bottom > bottom) container.scrollTop += match.bottom - bottom + 4;
  if (match.left < left) container.scrollLeft += match.left - left - 4;
  else if (match.right > right) container.scrollLeft += match.right - right + 4;
}

export function ReportFind({
  preview,
  previewId,
  report,
  queryInput,
  expanded,
  onExpandedChange,
  shortcutHintId,
  previewShortcutsEnabled,
  onFocusPreview,
  sections,
  selectedHeading,
  nextHeading,
  selectedBlock,
  hideCodeBlocks = false,
}: {
  preview: React.RefObject<HTMLElement | null>;
  previewId: string;
  report: string;
  queryInput: React.RefObject<HTMLInputElement | null>;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  shortcutHintId?: string;
  previewShortcutsEnabled: boolean;
  onFocusPreview: () => void;
  sections: readonly { heading: HTMLHeadingElement; label: string }[];
  selectedHeading?: HTMLHeadingElement;
  nextHeading?: HTMLHeadingElement;
  selectedBlock?: HTMLElement;
  hideCodeBlocks?: boolean;
}) {
  const controlsId = React.useId();
  const queryId = React.useId();
  const returnToPreviewHintId = React.useId();
  const readMatchHintId = React.useId();
  const matchNumberId = React.useId();
  const matchNumberErrorId = React.useId();
  const disclosure = React.useRef<HTMLButtonElement>(null);
  const clearScopeButton = React.useRef<HTMLButtonElement>(null);
  const matchJump = React.useRef<HTMLDivElement>(null);
  const sectionMatchJump = React.useRef<HTMLDetailsElement>(null);
  const [query, setQuery] = React.useState("");
  const [findOptions, setFindOptions] = React.useState(defaultFindOptions);
  const [findOptionsExpanded, setFindOptionsExpanded] = React.useState(true);
  const [rememberFindOptions, setRememberFindOptions] = React.useState(false);
  const [findScope, setFindScope] = React.useState<FindScope>("report");
  const [{ matches, matchNumber, invalidMatchNumber }, setResults] = React.useState(emptyResults);
  const [selection, selectMatch] = React.useState(initialSelection);
  const { index } = selection;
  const {
    matchCase,
    ignoreAccents,
    ignoreQuoteStyle,
    wholeWords,
    headingsOnly,
    skipCodeBlocks,
    skipTables,
    highlightAll,
    wrapNavigation,
    keepReadingPosition,
  } = findOptions;
  const scrollToResult = !keepReadingPosition || selection.scrollRequested;
  const indexed = React.useRef<{ report: string; blocks: TextBlock[] } | null>(null);
  const term = query.trim();
  const canReturnToPreview = !query && previewShortcutsEnabled;
  const selectedMatch = matches[index];
  const activeMatch = hideCodeBlocks && selectedMatch?.block.isCodeBlock ? undefined : selectedMatch;
  const skipHiddenCode = skipCodeBlocks || hideCodeBlocks;
  const canReadMatch = Boolean(activeMatch);
  const matchContext = expanded && term && activeMatch ? getMatchContext(activeMatch) : null;
  const matchSectionHeading = activeMatch?.block.sectionHeading;
  const matchesBySection = React.useMemo(() => {
    const labels = new Map<Element, string>(sections.map(({ heading, label }) => [heading, label]));
    const groups = new Map<Element | null, { label: string; firstMatchIndex: number; count: number }>();
    for (const [firstMatchIndex, { block }] of matches.entries()) {
      const heading = block.sectionHeading;
      const group = groups.get(heading);
      if (group) {
        group.count += 1;
      } else {
        const label = heading ? labels.get(heading) : "Before the first heading";
        if (label) groups.set(heading, { label, firstMatchIndex, count: 1 });
      }
    }
    return groups;
  }, [matches, sections]);
  const matchSectionLabel = matchSectionHeading ? matchesBySection.get(matchSectionHeading)?.label : undefined;
  const canNavigateMatches = matches.length > 1;
  const readMatchShortcut = canReadMatch && previewShortcutsEnabled ? REPORT_READ_MATCH_SHORTCUT : undefined;
  const queryHintId =
    (canReturnToPreview && returnToPreviewHintId) || (readMatchShortcut && readMatchHintId) || undefined;
  const queryShortcuts = [shortcutHintId ? REPORT_FIND_SHORTCUT_KEY : undefined, readMatchShortcut]
    .filter(Boolean)
    .join(" ");
  const sectionStart = findScope === "section" ? selectedHeading : undefined;
  const sectionEnd = sectionStart ? nextHeading : undefined;
  const blockStart = findScope === "block" ? selectedBlock : undefined;
  const hasCustomOptions =
    matchCase ||
    ignoreAccents ||
    ignoreQuoteStyle ||
    wholeWords ||
    headingsOnly ||
    skipCodeBlocks ||
    skipTables ||
    findScope !== "report" ||
    highlightAll ||
    !wrapNavigation ||
    keepReadingPosition;

  const clearFindScope = React.useCallback(() => {
    const button = clearScopeButton.current;
    if (button && button.ownerDocument.activeElement === button) {
      (expanded ? queryInput.current : disclosure.current)?.focus({ preventScroll: true });
    }
    setFindScope("report");
  }, [expanded, queryInput]);

  React.useLayoutEffect(() => {
    const remembered = readRememberedFindOptions();
    if (remembered) {
      setFindOptions(remembered);
      setRememberFindOptions(true);
    }

    function onStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== findOptionsStorageKey) return;
      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }
      // A different tab can change remembering without moving this panel's active search.
      setRememberFindOptions(readRememberedFindOptions() !== null);
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  React.useLayoutEffect(() => {
    if ((findScope === "section" && !selectedHeading) || (findScope === "block" && !selectedBlock)) {
      clearFindScope();
    }
  }, [findScope, selectedHeading, selectedBlock, clearFindScope]);

  React.useLayoutEffect(() => {
    if (indexed.current?.report !== report) indexed.current = null;
    const container = preview.current;
    let nextMatches: Match[] = [];
    if (term && container) {
      indexed.current ??= { report, blocks: indexPreview(container) };
      let blocks = indexed.current.blocks;
      if (sectionStart) blocks = getSectionBlocks(blocks, sectionStart, sectionEnd);
      else if (blockStart) blocks = blocks.filter(({ element }) => blockStart.contains(element));
      nextMatches = findMatches(blocks, term, {
        matchCase,
        ignoreAccents,
        ignoreQuoteStyle,
        wholeWords,
        headingsOnly,
        skipCodeBlocks: skipHiddenCode,
        skipTables,
      });
    }

    const numberJump = matchJump.current;
    const sectionJump = sectionMatchJump.current;
    const focused = container?.ownerDocument.activeElement ?? null;
    if ((nextMatches.length < 2 && numberJump?.contains(focused)) || sectionJump?.contains(focused)) {
      queryInput.current?.focus({ preventScroll: true });
    }

    setResults((current) => {
      if (nextMatches.length) return { ...emptyResults, matches: nextMatches };
      return current.matches.length ? emptyResults : current;
    });
    selectMatch(initialSelection);
  }, [
    preview,
    queryInput,
    report,
    term,
    matchCase,
    ignoreAccents,
    ignoreQuoteStyle,
    wholeWords,
    headingsOnly,
    skipHiddenCode,
    skipTables,
    sectionStart,
    sectionEnd,
    blockStart,
  ]);

  React.useLayoutEffect(() => {
    const container = preview.current;
    const match = matches[selection.index];
    if (container && match) return markCurrentMatch(container, match, scrollToResult);
  }, [matches, preview, selection, scrollToResult]);

  React.useLayoutEffect(() => {
    const container = preview.current;
    if (container && highlightAll && matches.length) return highlightMatches(container, matches);
  }, [highlightAll, matches, preview]);

  function moveMatch(step: -1 | 1) {
    if (!canNavigateMatches) return;
    selectMatch((current) => {
      const next = current.index + step;
      if (next >= 0 && next < matches.length) return { index: next, scrollRequested: true };
      return wrapNavigation ? { index: (next + matches.length) % matches.length, scrollRequested: true } : current;
    });
  }

  function readCurrentMatch() {
    if (!canReadMatch) return;
    // The reader may have scrolled away from the active match since it was selected.
    selectMatch(({ index }) => ({ index, scrollRequested: true }));
    onFocusPreview();
  }

  function goToMatch() {
    const value = matchNumber.trim();
    const number = /^\d+$/.test(value) ? Number(value) : 0;
    if (number < 1 || number > matches.length) {
      setResults((current) => ({ ...current, invalidMatchNumber: true }));
      return;
    }
    setResults((current) => ({ ...current, invalidMatchNumber: false }));
    selectMatch({ index: number - 1, scrollRequested: true });
  }

  function clearSearch() {
    setQuery("");
    if (expanded) queryInput.current?.focus();
    else disclosure.current?.focus({ preventScroll: true });
  }

  function changeFindOptions(changes: Partial<FindOptions>) {
    setFindOptions((current) => ({ ...current, ...changes }));
    if (!rememberFindOptions) return;

    const remembered = readRememberedFindOptions();
    if (remembered) {
      setLocalStorageValue(findOptionsStorageKey, JSON.stringify({ ...remembered, ...changes }));
    } else {
      setRememberFindOptions(false);
    }
  }

  function changeRememberFindOptions(enabled: boolean) {
    try {
      if (enabled) window.localStorage.setItem(findOptionsStorageKey, JSON.stringify(findOptions));
      else window.localStorage.removeItem(findOptionsStorageKey);
      setRememberFindOptions(enabled);
    } catch {
      // Keep the current choice when browser storage is unavailable.
    }
  }

  function resetFindOptions() {
    if (!hasCustomOptions) return;
    changeFindOptions(defaultFindOptions);
    setFindScope("report");
  }

  const status = term
    ? matches.length
      ? `${index + 1} of ${matches.length} ${matches.length === 1 ? "match" : "matches"}`
      : "No matches"
    : "";

  return (
    <search aria-label="Report preview" className="mb-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={disclosure}
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={expanded}
          aria-controls={controlsId}
          onClick={(event) => {
            if (expanded) event.currentTarget.focus({ preventScroll: true });
            onExpandedChange(!expanded);
          }}
        >
          Find in report
          <ChevronDownIcon aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
        </Button>
        {shortcutHintId && (
          <span id={shortcutHintId} title="Press / when the report text has focus">
            <Kbd aria-hidden="true">{REPORT_FIND_SHORTCUT_KEY}</Kbd>
            <span className="sr-only">Press slash to open and focus Find in report.</span>
          </span>
        )}
        <output className="text-muted-foreground text-sm" aria-live="polite">
          {status}
          {highlightAll &&
            matches.length > allMatchesLimit &&
            ` · First ${allMatchesLimit.toLocaleString("en-US")} highlighted`}
        </output>
        {findScope !== "report" && (
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="text-muted-foreground text-xs">
              {findScope === "section" ? "Limited to the selected section" : "Limited to the selected block"}
            </span>
            <Button
              ref={clearScopeButton}
              type="button"
              size="sm"
              variant="outline"
              aria-controls={previewId}
              aria-description="Keeps the current search text and matching options."
              onClick={clearFindScope}
            >
              Search whole report
            </Button>
          </div>
        )}
        {!expanded && query && (
          <Button type="button" size="sm" variant="ghost" aria-controls={previewId} onClick={clearSearch}>
            Clear search
          </Button>
        )}
      </div>
      <div id={controlsId} hidden={!expanded} className={expanded ? "flex flex-wrap items-center gap-2" : undefined}>
        <label htmlFor={queryId} className="sr-only">
          Find in report
        </label>
        {canReturnToPreview && (
          <span id={returnToPreviewHintId} className="sr-only">
            Press Escape to return to the report preview.
          </span>
        )}
        {readMatchShortcut && (
          <span id={readMatchHintId} className="sr-only">
            Press Alt+Enter to read the current match in the preview.
          </span>
        )}
        <Input
          id={queryId}
          ref={queryInput}
          type="search"
          autoComplete="off"
          autoCorrect="off"
          maxLength={256}
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === "Escape") {
              if (
                event.repeat ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                (!query && !canReturnToPreview)
              ) {
                return;
              }
              event.preventDefault();
              event.stopPropagation();
              if (query) clearSearch();
              else onFocusPreview();
              return;
            }
            if (event.key !== "Enter") return;
            if (event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
              if (!readMatchShortcut || event.repeat) return;
              event.preventDefault();
              event.stopPropagation();
              readCurrentMatch();
              return;
            }
            event.preventDefault();
            moveMatch(event.shiftKey ? -1 : 1);
          }}
          className="w-56 min-w-0 max-w-full appearance-none [&::-webkit-search-cancel-button]:hidden"
          aria-controls={previewId}
          aria-describedby={queryHintId}
          aria-keyshortcuts={queryShortcuts || undefined}
        />
        <Button type="button" size="sm" variant="outline" disabled={!query} onClick={clearSearch}>
          Clear search
        </Button>
        <details
          className="min-w-0 basis-full"
          open={findOptionsExpanded}
          onToggle={(event) => setFindOptionsExpanded(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-medium text-sm focus-visible:outline-2 focus-visible:outline-ring">
            Find options
            {!findOptionsExpanded && hasCustomOptions && (
              <span className="ms-2 font-normal text-muted-foreground">Custom options applied</span>
            )}
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={matchCase}
              onPressedChange={(next) => changeFindOptions({ matchCase: next })}
            >
              Match case
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              title="Ignore accents on Latin letters"
              pressed={ignoreAccents}
              onPressedChange={(next) => changeFindOptions({ ignoreAccents: next })}
            >
              Ignore accents
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              aria-description="Matches straight and curly quotes and apostrophes."
              pressed={ignoreQuoteStyle}
              onPressedChange={(next) => changeFindOptions({ ignoreQuoteStyle: next })}
            >
              Ignore quote style
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={wholeWords}
              onPressedChange={(next) => changeFindOptions({ wholeWords: next })}
            >
              Whole words
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={headingsOnly}
              onPressedChange={(next) => changeFindOptions({ headingsOnly: next })}
            >
              Headings only
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={skipHiddenCode}
              aria-disabled={hideCodeBlocks}
              onPressedChange={(next) => {
                if (!hideCodeBlocks) changeFindOptions({ skipCodeBlocks: next });
              }}
            >
              Skip code blocks
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              aria-description="Exclude report table headers and cells from Find results."
              pressed={skipTables}
              onPressedChange={(next) => changeFindOptions({ skipTables: next })}
            >
              Skip tables
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={sectionStart !== undefined}
              disabled={!selectedHeading}
              onPressedChange={(next) => setFindScope(next && selectedHeading ? "section" : "report")}
            >
              Selected section only
            </Toggle>
            {selectedBlock && (
              <Toggle
                size="sm"
                variant="outline"
                aria-controls={previewId}
                pressed={blockStart !== undefined}
                onPressedChange={(next) => setFindScope(next ? "block" : "report")}
              >
                Selected block only
              </Toggle>
            )}
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={highlightAll}
              onPressedChange={(next) => changeFindOptions({ highlightAll: next })}
            >
              Highlight all matches
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={keepReadingPosition}
              onPressedChange={(next) => changeFindOptions({ keepReadingPosition: next })}
            >
              Keep reading position while searching
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              aria-controls={previewId}
              pressed={wrapNavigation}
              onPressedChange={(next) => changeFindOptions({ wrapNavigation: next })}
            >
              Wrap match navigation
            </Toggle>
            <Toggle
              size="sm"
              variant="outline"
              pressed={rememberFindOptions}
              onPressedChange={changeRememberFindOptions}
            >
              Remember Find options
            </Toggle>
          </div>
        </details>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="aria-disabled:opacity-50"
          aria-controls={previewId}
          aria-disabled={!hasCustomOptions}
          onClick={resetFindOptions}
        >
          Reset Find options
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="aria-disabled:opacity-50"
          aria-controls={previewId}
          disabled={!canNavigateMatches}
          aria-disabled={canNavigateMatches && !wrapNavigation && index === 0 ? true : undefined}
          onClick={() => moveMatch(-1)}
        >
          Previous match
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="aria-disabled:opacity-50"
          aria-controls={previewId}
          disabled={!canNavigateMatches}
          aria-disabled={canNavigateMatches && !wrapNavigation && index === matches.length - 1 ? true : undefined}
          onClick={() => moveMatch(1)}
        >
          Next match
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-controls={previewId}
          disabled={!canReadMatch}
          title={readMatchShortcut}
          onClick={readCurrentMatch}
        >
          Read current match
        </Button>
        {matches.length > 1 && (
          <div ref={matchJump} className="flex flex-wrap items-center gap-2">
            <label htmlFor={matchNumberId} className="font-medium text-sm">
              Match number
            </label>
            <Input
              id={matchNumberId}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={matchNumber}
              aria-controls={previewId}
              aria-invalid={invalidMatchNumber || undefined}
              aria-describedby={invalidMatchNumber ? matchNumberErrorId : undefined}
              className="w-20"
              onChange={(event) => {
                const next = event.currentTarget.value;
                setResults((current) => ({ ...current, matchNumber: next, invalidMatchNumber: false }));
              }}
              onKeyDown={(event) => {
                if (
                  event.key !== "Enter" ||
                  event.defaultPrevented ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                ) {
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                goToMatch();
              }}
            />
            <Button type="button" size="sm" variant="outline" aria-controls={previewId} onClick={goToMatch}>
              Go to match
            </Button>
            <p
              id={matchNumberErrorId}
              role="status"
              className={invalidMatchNumber ? "basis-full text-destructive text-sm" : "sr-only"}
            >
              {invalidMatchNumber ? `Enter a whole number from 1 to ${matches.length}.` : ""}
            </p>
          </div>
        )}
        {matchesBySection.size > 1 && (
          <details ref={sectionMatchJump} className="min-w-0 basis-full rounded-md border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">Matches by section</summary>
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {Array.from(matchesBySection, ([heading, { label, firstMatchIndex, count }]) => (
                <li key={firstMatchIndex}>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="wrap-anywhere h-auto min-h-7 w-full justify-between whitespace-normal aria-[current=true]:bg-muted"
                    aria-controls={previewId}
                    aria-current={matchSectionHeading === heading ? "true" : undefined}
                    onClick={() => selectMatch({ index: firstMatchIndex, scrollRequested: true })}
                  >
                    <bdi className="min-w-0 text-start">{label}</bdi>
                    <span className="shrink-0 text-muted-foreground">
                      {count} {count === 1 ? "match" : "matches"}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {matchContext && (
          <p
            data-report-find-context
            className="wrap-anywhere min-w-0 basis-full rounded-md border bg-muted/50 px-3 py-2 text-muted-foreground text-sm"
          >
            <span className="sr-only">Current match context. </span>
            {matchSectionLabel && (
              <span className="mb-1 block font-medium text-foreground">
                In <bdi>{matchSectionLabel}</bdi>
              </span>
            )}
            {matchContext.before}
            <mark className="rounded-sm bg-primary/20 font-medium text-foreground">{matchContext.matched}</mark>
            {matchContext.after}
          </p>
        )}
      </div>
    </search>
  );
}
