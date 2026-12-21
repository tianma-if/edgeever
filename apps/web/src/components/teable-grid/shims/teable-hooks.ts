import { useMedia } from "react-use";
export { useTranslation } from "react-i18next";

export const useIsTouchDevice = (): boolean => useMedia("(pointer: coarse)");

export const useContentDir = (): "auto" | undefined => undefined;

export const isAppUserId = (id: unknown): boolean => typeof id === "string" && id.startsWith("apu_");

export type IButtonClickStatusHook = unknown;
export type Record = unknown;
export interface IUser {
  id: string;
  name: string;
  email?: string;
  avatar?: string | null;
}
