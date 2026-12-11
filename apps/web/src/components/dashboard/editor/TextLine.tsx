import { MAX_HEADING_LENGTH, MAX_TEXT_LENGTH, type HeadingBlock, type Panel } from '@poelens/shared';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { newTextBlock } from '@/lib/dashboard/new-blocks';
import { cn } from '@/lib/utils';
import { TextBlockView } from '../blocks/TextBlockView';
import { useEditor, type Caret } from './editor-context';
import { findNeighbourLine, toCaretOffset, useBlockActions, useFocusRequest } from './use-block-actions';
import { useLineEditing, type LineRef } from './use-line-editing';

const PLACEHOLDER = 'Type / for blocks, or just write';

/** Grows a textarea to its content, so a line never scrolls inside itself. */
function fitHeight(element: HTMLTextAreaElement | null): void {
    if (!element) return;

    element.style.height = 'auto';
    element.style.height = element.scrollHeight + 'px';
}

/** Focuses an input or textarea with the caret where it was asked for. */
function focusAt(element: HTMLInputElement | HTMLTextAreaElement, caret: Caret): void {
    const at = toCaretOffset(caret, element.value.length);

    element.focus();
    element.setSelectionRange(at, at);
}

/**
 * A line of text: its markdown rendered until it is focused, then the raw markdown in a textarea. An empty line (and the
 * panel's last line) is always the textarea, with its hint.
 */
export function TextLine({ line, markdown, last }: { line: LineRef; markdown: string; last: boolean }) {
    const { focusRequest } = useEditor();
    // A line made by a keystroke (the panel's last line taking its first letter, Enter splitting a line) mounts already
    // asked for: it takes the caret in its first commit, before the next key arrives, or fast typing lands on the old line.
    const requested = focusRequest?.id === line.focusId ? focusRequest.caret : null;
    const [editing, setEditing] = useState(requested !== null);
    const input = useRef<HTMLTextAreaElement>(null);
    const pending = useRef<Caret | null>(requested);
    const { onChange, onKeyDown, pickerOpen } = useLineEditing(line);

    useFocusRequest(line.focusId, (caret) => {
        pending.current = caret;
        setEditing(true);
    });

    useLayoutEffect(() => {
        const element = input.current;

        fitHeight(element);

        if (!element || pending.current === null) return;

        focusAt(element, pending.current);
        pending.current = null;
    });

    if (!editing && markdown !== '') {
        return (
            <div
                role="textbox"
                tabIndex={0}
                aria-label="Line of text"
                className="cursor-text rounded-sm outline-none"
                onFocus={() => {
                    pending.current = 'end';
                    setEditing(true);
                }}
            >
                <TextBlockView block={{ markdown }} editing />
            </div>
        );
    }

    return (
        <textarea
            ref={input}
            rows={1}
            value={markdown}
            maxLength={MAX_TEXT_LENGTH}
            spellCheck={false}
            aria-label="Line of text"
            aria-expanded={pickerOpen}
            placeholder={last || editing ? PLACEHOLDER : ''}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            className="text-foreground placeholder:text-muted-foreground/70 block w-full resize-none overflow-hidden bg-transparent p-0 text-[13px] leading-normal outline-none"
        />
    );
}

/** A heading's title, typed in place, with the rule after it. Left empty, it is a divider. */
export function HeadingLine({ panel, index, block }: { panel: Panel; index: number; block: HeadingBlock }) {
    const { dispatch, requestFocus } = useEditor();
    const { place } = useBlockActions();
    const input = useRef<HTMLInputElement>(null);

    useFocusRequest(block.id, (caret) => input.current && focusAt(input.current, caret));

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') {
            event.preventDefault();

            const line = newTextBlock();

            if (place({ panelId: panel.id, index: index + 1 }, [line])) requestFocus(line.id, 0);

            return;
        }

        if (event.key === 'Backspace' && block.text === '') {
            event.preventDefault();

            const line = newTextBlock();

            dispatch({ type: 'replaceBlock', blockId: block.id, blocks: [line] });

            return requestFocus(line.id, 0);
        }

        if (event.key === 'Escape') return event.currentTarget.blur();

        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

        const step = event.key === 'ArrowUp' ? -1 : 1;
        const target = findNeighbourLine(panel, index, step);

        if (!target) return;

        event.preventDefault();
        requestFocus(target, step === 1 ? 'start' : 'end');
    };

    return (
        <div className="text-muted-foreground flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.08em] uppercase">
            <input
                ref={input}
                value={block.text}
                maxLength={MAX_HEADING_LENGTH}
                spellCheck={false}
                aria-label="Heading"
                placeholder="Heading, or leave empty for a divider"
                onChange={(event) => dispatch({ type: 'patchBlock', blockId: block.id, patch: { text: event.target.value } })}
                onKeyDown={onKeyDown}
                className={cn(
                    'placeholder:text-muted-foreground/60 min-w-0 bg-transparent p-0 font-semibold uppercase outline-none placeholder:normal-case placeholder:tracking-normal',
                    // An empty heading is a divider: its hint shows only while it has the caret, so a divider reads as a plain rule.
                    block.text
                        ? 'field-sizing-content max-w-[70%]'
                        : 'placeholder:text-transparent focus:placeholder:text-muted-foreground/60 w-3 focus:w-auto focus:max-w-[70%] focus:field-sizing-content',
                )}
            />
            <span aria-hidden="true" className="bg-border h-px flex-1" />
        </div>
    );
}
