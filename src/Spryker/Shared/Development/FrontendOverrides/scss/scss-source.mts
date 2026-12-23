import type { Root } from 'postcss';
import { parse } from 'postcss-scss';

type ParsedScss = { root: Root; firstError: null } | { root: null; firstError: string };

export const parseScss = (source: string): ParsedScss => {
    try {
        return { root: parse(source), firstError: null };
    } catch (error) {
        const { line, reason } = error as { line?: number; reason?: string };

        return {
            root: null,
            firstError: line === undefined || reason === undefined ? String(error) : `line ${line}: ${reason}`,
        };
    }
};
