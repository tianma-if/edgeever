export type ITextDirection = 'ltr' | 'rtl';
export declare const isRtlLang: (lang?: string) => boolean;
/**
 * Resolve the base direction of a string from its first strong character,
 * mirroring the semantics of the native `dir="auto"` attribute.
 *
 * Returns `null` when the text carries no directional signal at all (digits,
 * punctuation, empty), in which case callers should leave direction untouched.
 */
export declare const detectTextDirection: (text: string) => ITextDirection | null;
export declare const setContentDirectionEnabled: (enabled: boolean) => void;
export declare const isContentDirectionEnabled: () => boolean;
export declare const resolveContentDirection: (text: string) => ITextDirection | null;
