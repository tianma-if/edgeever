// Session-only memory for the last code block language chosen by the user.
// Keeping this in module state means a reload, app restart, or account change
// starts fresh, and separate tabs never share the value.
let rememberedLanguage: string | null = null;

export const getRememberedCodeBlockLanguage = (): string | null => rememberedLanguage;

export const setRememberedCodeBlockLanguage = (language: string | null): void => {
  rememberedLanguage = language;
};

export const resetRememberedCodeBlockLanguage = (): void => {
  rememberedLanguage = null;
};
