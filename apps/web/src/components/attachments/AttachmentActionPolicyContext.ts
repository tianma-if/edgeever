import { createContext } from "react";

export type AttachmentActionPolicy = {
  allowCopy: boolean;
  allowDownload: boolean;
};

export const AttachmentActionPolicyContext = createContext<AttachmentActionPolicy>({
  allowCopy: true,
  allowDownload: true,
});
