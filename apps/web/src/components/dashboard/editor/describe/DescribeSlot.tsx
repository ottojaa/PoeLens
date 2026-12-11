import { MAX_DESCRIBE_PROMPT } from '@poelens/shared';
import { ArrowUp, Check, Sparkles, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { Describe, DescribeState } from './use-describe';

/** Requests the box offers on an empty panel: one click asks for them. */
export const DESCRIBE_EXAMPLES = ['Links to poe2db and craftofexile', 'Chaos/Vaal and Annul/Exalt ratios', 'Top 5 rising omens today'];

function DescribeBox({ describe, hasContent }: { describe: Describe; hasContent: boolean }) {
    const input = useRef<HTMLTextAreaElement>(null);
    const { state } = describe;
    const text = state.kind === 'open' ? state.text : '';
    const error = state.kind === 'open' ? state.error : undefined;

    // Opened on purpose (✦, the menu, Stop, Undo): the caret goes into the box. A task later, because a menu that
    // closes hands the focus back to its trigger first.
    useEffect(() => {
        if (state.kind !== 'open') return;

        const timer = setTimeout(() => input.current?.focus());

        return () => clearTimeout(timer);
    }, [state.kind]);

    return (
        <div className="mt-1.5 mr-2 mb-2">
            <div className="border-input bg-secondary focus-within:border-primary focus-within:ring-primary/20 flex items-start gap-2 rounded-[10px] border py-2 pr-2 pl-3 transition-[border-color,box-shadow] focus-within:ring-[3px]">
                <Sparkles aria-hidden="true" className="text-primary mt-1 size-4 shrink-0" />
                <Textarea
                    ref={input}
                    rows={1}
                    value={text}
                    maxLength={MAX_DESCRIBE_PROMPT}
                    aria-label={hasContent ? 'Describe a change to this panel' : 'Describe a panel'}
                    placeholder={hasContent ? 'Describe a change… e.g. “add the Divine/Chaos ratio”' : 'Describe a panel…'}
                    onChange={(event) => describe.setText(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape' && hasContent) return describe.close();

                        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;

                        event.preventDefault();
                        void describe.submit(text);
                    }}
                    className="max-h-24 min-h-0 flex-1 resize-none rounded-none border-0 bg-transparent p-0 py-0.5 text-[13px] leading-snug shadow-none focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
                />
                <Button
                    type="button"
                    size="icon"
                    className="disabled:bg-accent disabled:text-muted-foreground size-[26px] rounded-[7px] disabled:opacity-100"
                    aria-label="Build it"
                    disabled={!text.trim()}
                    onClick={() => void describe.submit(text)}
                >
                    <ArrowUp aria-hidden="true" className="size-3.5" />
                </Button>
            </div>
            {error && (
                <p role="alert" className="text-destructive mt-2 text-xs">
                    {error}
                </p>
            )}
            {!hasContent && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                    {DESCRIBE_EXAMPLES.map((example) => (
                        <Button
                            key={example}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-muted-foreground hover:text-foreground hover:border-primary/60 bg-card h-auto max-w-full rounded-full px-2.5 py-1 text-left text-xs font-normal whitespace-normal"
                            onClick={() => void describe.submit(example)}
                        >
                            {example}
                        </Button>
                    ))}
                </div>
            )}
            <div className="text-muted-foreground mt-2 flex items-center justify-between text-[11px]">
                <span>Runs on your Claude account · only you see this box</span>
                {hasContent && (
                    <Button type="button" variant="link" size="sm" className="text-muted-foreground h-auto p-0 text-[11px]" onClick={describe.close}>
                        Close
                    </Button>
                )}
            </div>
            {!hasContent && (
                <div className="text-muted-foreground before:bg-border after:bg-border mt-3 flex items-center gap-2.5 text-[11px] before:h-px before:flex-1 after:h-px after:flex-1">
                    or build it yourself
                </div>
            )}
        </div>
    );
}

function DescribeWorking({ state, describe, hasContent }: { state: Extract<DescribeState, { kind: 'working' }>; describe: Describe; hasContent: boolean }) {
    return (
        <div className="mt-1.5 mr-2 mb-2">
            <div className="border-primary/40 bg-primary/5 rounded-[10px] border px-3 py-2.5" aria-live="polite">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <Sparkles aria-hidden="true" className="text-primary size-4 animate-spin [animation-duration:1.6s]" />
                    Building your panel…
                    <Button type="button" variant="ghost" size="sm" className="ml-auto h-6 gap-1 px-2 text-xs" onClick={describe.stop}>
                        <Square aria-hidden="true" className="size-3" />
                        Stop
                    </Button>
                </div>
                <ol className="text-muted-foreground mt-2 flex flex-col gap-1 text-xs">
                    {state.steps.map((step, index) => {
                        const now = index === state.steps.length - 1;

                        return (
                            <li key={index} className={cn('flex items-start gap-1.5', now && 'text-foreground')}>
                                <span className="grid size-3.5 shrink-0 place-items-center pt-0.5">
                                    {now ? (
                                        <span className="bg-primary size-1.5 animate-pulse rounded-full" />
                                    ) : (
                                        <Check aria-hidden="true" className="text-success size-3.5" />
                                    )}
                                </span>
                                {step}
                            </li>
                        );
                    })}
                </ol>
            </div>
            {!hasContent && (
                <>
                    <Skeleton className="mt-2 h-[34px] rounded-lg" />
                    <Skeleton className="mt-2 h-[34px] w-[70%] rounded-lg" />
                </>
            )}
        </div>
    );
}

function DescribeBuilt({ state, describe }: { state: Extract<DescribeState, { kind: 'built' }>; describe: Describe }) {
    return (
        <div className="bg-primary/5 text-muted-foreground mt-1 mr-2 mb-0.5 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs">
            <Sparkles aria-hidden="true" className="text-primary size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">Built from “{state.text}”</span>
            <Button type="button" variant="link" size="sm" className="text-foreground h-auto p-0 text-xs font-semibold" onClick={describe.undo}>
                Undo
            </Button>
        </div>
    );
}

/**
 * The top of a panel being edited, for "Describe a panel": the box on an empty panel or when opened, Claude's steps
 * while it works, and "Built from … · Undo" after. A panel with content and nothing asked shows nothing here.
 */
export function DescribeSlot({ describe, hasContent }: { describe: Describe; hasContent: boolean }) {
    const { state } = describe;

    if (state.kind === 'working') return <DescribeWorking state={state} describe={describe} hasContent={hasContent} />;

    if (state.kind === 'built') return <DescribeBuilt state={state} describe={describe} />;

    if (state.kind === 'idle' && hasContent) return null;

    return <DescribeBox describe={describe} hasContent={hasContent} />;
}
