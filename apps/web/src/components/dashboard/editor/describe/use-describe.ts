import type { Panel } from '@poelens/shared';
import { useEffect, useRef, useState } from 'react';
import { streamDescribe } from '@/lib/api/describe';
import { GAME } from '@/lib/economy/use-economy-context';
import { useEditor } from '../editor-context';

/** A panel's title and blocks, as they were before Claude built on them: what Undo puts back. */
type Content = Pick<Panel, 'title' | 'blocks'>;

export type DescribeState =
    /** Nothing asked: an empty panel shows the box, any other shows nothing. */
    | { kind: 'idle' }
    /** The box, opened on purpose (✦, the menu) or back after Stop, Undo or a failure, with what was typed. */
    | { kind: 'open'; text: string; error?: string }
    | { kind: 'working'; text: string; steps: string[] }
    /** The panel holds what Claude built, unsaved; `before` is what Undo restores. */
    | { kind: 'built'; text: string; before: Content };

/** Text lines left empty are the editor's, not content: Claude does not need to see them. */
function toContent(panel: Panel): Content {
    return { title: panel.title, blocks: panel.blocks.filter((block) => block.type !== 'text' || block.markdown.trim() !== '') };
}

/**
 * "Describe a panel" for one panel: sends what was typed, follows Claude's steps, and puts the panel it built into the
 * editor's draft (unsaved: Done saves it, Cancel or Undo drop it). Stop, or the panel leaving the editor, ends the run.
 */
export function useDescribe(panel: Panel) {
    const { dispatch } = useEditor();
    const [state, setState] = useState<DescribeState>({ kind: 'idle' });
    const running = useRef<AbortController | null>(null);

    useEffect(() => () => running.current?.abort(), []);

    const submit = async (text: string) => {
        const prompt = text.trim();

        if (!prompt || running.current) return;

        const controller = new AbortController();
        const before = toContent(panel);

        running.current = controller;
        setState({ kind: 'working', text: prompt, steps: [] });

        try {
            const result = await streamDescribe({ game: GAME, prompt, panel: { ...before, unit: panel.unit } }, controller.signal, (event) => {
                if (event.type === 'step')
                    setState((previous) => (previous.kind === 'working' ? { ...previous, steps: [...previous.steps, event.text] } : previous));
            });

            if (result.type === 'done') {
                dispatch({ type: 'fillPanel', id: panel.id, content: result.panel });
                setState({ kind: 'built', text: prompt, before });
            } else {
                setState({ kind: 'open', text: prompt, error: result.type === 'failed' ? result.message : 'Claude did not finish. Try again.' });
            }
        } catch {
            if (!controller.signal.aborted) setState({ kind: 'open', text: prompt, error: 'Could not reach the server. Try again.' });
        } finally {
            if (running.current === controller) running.current = null;
        }
    };

    return {
        state,
        submit,
        open: () => setState((previous) => (previous.kind === 'working' ? previous : { kind: 'open', text: '' })),
        close: () => setState({ kind: 'idle' }),
        setText: (text: string) => setState({ kind: 'open', text }),
        stop: () => {
            running.current?.abort();
            running.current = null;
            setState((previous) => ({ kind: 'open', text: 'text' in previous ? previous.text : '' }));
        },
        undo: () => {
            if (state.kind !== 'built') return;

            dispatch({ type: 'fillPanel', id: panel.id, content: state.before });
            setState({ kind: 'open', text: state.text });
        },
    };
}

export type Describe = ReturnType<typeof useDescribe>;
