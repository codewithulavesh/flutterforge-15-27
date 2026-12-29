"use client";

import { Children, forwardRef, useState, type ReactNode } from "react";
import { FileText, Globe } from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { cn } from "@/utils/cn";

/** A citation is either a web source (search result or read page) or a local
 *  project file (source search). Both render as the same hover-card chip. */
export type CitationSource =
  | { kind: "web"; title: string; url: string; description?: string }
  | { kind: "file"; path: string; excerpt?: string; line?: number };

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function basename(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() ?? path;
}

export function webCitations(results: { title: string; url: string }[] | undefined): CitationSource[] {
  const seen = new Set<string>();
  const out: CitationSource[] = [];
  for (const item of results ?? []) {
    if (!item?.url || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push({ kind: "web", title: item.title || hostname(item.url), url: item.url });
  }
  return out;
}

export function fileCitations(
  paths: string[] | undefined,
  excerpts?: Record<string, string>
): CitationSource[] {
  const seen = new Set<string>();
  const out: CitationSource[] = [];
  for (const path of paths ?? []) {
    if (!path || seen.has(path)) continue;
    seen.add(path);
    out.push({ kind: "file", path, excerpt: excerpts?.[path] });
  }
  return out;
}

const CitationChip = forwardRef<HTMLButtonElement, { source: CitationSource; className?: string }>(
  function CitationChip({ source, className, ...props }, ref) {
    const label = source.kind === "web" ? hostname(source.url) : basename(source.path);
    return (
      <button
        {...props}
        ref={ref}
        type="button"
        className={cn(
          "mx-0.5 inline-flex max-w-full items-center gap-1 rounded-full border border-border/70 bg-background px-2 py-0.5 align-middle",
          "text-[11px] leading-4 text-muted-foreground transition-colors",
          "hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className
        )}
        aria-label={
          source.kind === "web"
            ? `Source: ${source.title} (${hostname(source.url)})`
            : `Source: ${source.path}`
        }
      >
        {source.kind === "web" ? (
          <Globe className="size-2.5 shrink-0 opacity-70" aria-hidden="true" />
        ) : (
          <FileText className="size-2.5 shrink-0 opacity-70" aria-hidden="true" />
        )}
        <span className="truncate">{label}</span>
      </button>
    );
  }
);

function CitationCard({ source }: { source: CitationSource }) {
  if (source.kind === "web") {
    const host = hostname(source.url);
    return (
      <>
        <div className="text-[13px] font-medium leading-5">{source.title}</div>
        {source.description && (
          <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{source.description}</p>
        )}
        <a
          href={source.url}
          target="_blank"
          rel="noreferrer"
          className="mt-1.5 inline-flex max-w-full items-center gap-1 truncate text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          <Globe className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{host}</span>
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </>
    );
  }
  return (
    <>
      <div className="break-all font-mono text-[12px] font-medium leading-5">{source.path}</div>
      {source.line !== undefined && (
        <div className="mt-0.5 text-xs text-muted-foreground">Line {source.line}</div>
      )}
      {source.excerpt && (
        <pre className="mt-1.5 max-h-40 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-[11px] leading-4 text-muted-foreground">
          {source.excerpt}
        </pre>
      )}
    </>
  );
}

/** Inline citation chip: the label sits in the prose, the hover card carries
 *  the full source. Used for web search results and locally searched files. */
export function InlineCitation({ source, className }: { source: CitationSource; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={10} closeDelay={100}>
      <HoverCardTrigger asChild onClick={() => setOpen(true)} aria-expanded={open}>
        <CitationChip source={source} className={className} />
      </HoverCardTrigger>
      <HoverCardContent collisionPadding={10} className="max-w-[calc(100vw-20px)] [overflow-wrap:anywhere]">
        <CitationCard source={source} />
      </HoverCardContent>
    </HoverCard>
  );
}

export function InlineCitationList({
  sources,
  label,
  className,
}: {
  sources: CitationSource[];
  label?: string;
  className?: string;
}) {
  if (!sources.length) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label={label ?? "Sources"}>
      {label && <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>}
      {sources.map((source) => (
        <InlineCitation
          key={source.kind === "web" ? source.url : source.path}
          source={source}
        />
      ))}
    </div>
  );
}

const SOURCES_FOOTER = /\n{2,}Sources:\n([\s\S]*)$/;
const SOURCE_LINE = /^\s*\d+\.\s+(.*?)\s+[—–-]\s+(https?:\/\/\S+)\s*$/;

/** The engine appends a plain `Sources:` list to web-researched replies. Pull
 *  it out so the reply renders the citations as chips instead of raw URLs. */
export function splitReplySources(text: string): { text: string; sources: CitationSource[] } {
  const match = text.match(SOURCES_FOOTER);
  if (!match) return { text, sources: [] };
  const sources: CitationSource[] = [];
  const seen = new Set<string>();
  for (const line of match[1].split("\n")) {
    const item = line.match(SOURCE_LINE);
    if (!line.trim()) continue;
    if (!item) return { text, sources: [] };
    if (seen.has(item[2])) continue;
    seen.add(item[2]);
    sources.push({ kind: "web", title: item[1], url: item[2] });
  }
  if (!sources.length) return { text, sources: [] };
  return { text: text.slice(0, match.index).trimEnd(), sources };
}

// Only replace references in prose. Markdown links and inline code remain intact.
export function citedProse(children: ReactNode, sources: CitationSource[]) {
  return Children.map(children, child => typeof child !== 'string' ? child :
    child.split(/(\[\d+\])/g).map((part, index) => {
      const source = index % 2 ? sources[Number(part.slice(1, -1)) - 1] : undefined;
      return source ? <InlineCitation key={index} source={source} /> : part;
    }));
}
