export interface Palette {
    bold(text: string): string;
    heading(text: string): string;
    label(text: string): string;
    muted(text: string): string;
    action(text: string): string;
    attention(text: string): string;
    success(text: string): string;
    warning(text: string): string;
    added(text: string): string;
    removed(text: string): string;
}

const wrapInEscape = (code: string) => (text: string) => `\u001B[${code}m${text}\u001B[0m`;

export const COLOR_PALETTE: Palette = {
    bold: wrapInEscape('1'),
    heading: wrapInEscape('1;36'),
    label: wrapInEscape('36'),
    muted: wrapInEscape('2'),
    action: wrapInEscape('1;33'),
    attention: wrapInEscape('1;31'),
    success: wrapInEscape('32'),
    warning: wrapInEscape('33'),
    added: wrapInEscape('32'),
    removed: wrapInEscape('31'),
};

const identity = (text: string): string => text;

export const PLAIN_PALETTE: Palette = {
    bold: identity,
    heading: identity,
    label: identity,
    muted: identity,
    action: identity,
    attention: identity,
    success: identity,
    warning: identity,
    added: identity,
    removed: identity,
};

export type Tone = 'attention' | 'success' | 'warning';
