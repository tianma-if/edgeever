import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { zhCN } from "@edgeever/shared/i18n/zh-CN";
import { UserManagementTable } from "./UserManagementTable";

const users = [
  {
    id: "usr_owner",
    username: "owner",
    displayName: "Owner",
    role: "owner",
    isDisabled: false,
    lastLoginAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "usr_member",
    username: "writer",
    displayName: "Writer",
    role: "member",
    isDisabled: false,
    lastLoginAt: null,
    createdAt: "2026-12-02T00:00:00.000Z",
  },
];

test("renders delete action for members only, never for the instance owner", async () => {
  for (const [lng, bundle] of [["en-US", enUS], ["zh-CN", zhCN]]) {
    const i18n = createInstance();
    await i18n.init({ lng, resources: { [lng]: { translation: bundle } } });
    const html = renderToStaticMarkup(createElement(
      I18nextProvider,
      { i18n },
      createElement(UserManagementTable, {
        users,
        storageByUser: new Map(),
        demoMode: false,
        updating: false,
        locale: lng,
        onResetPassword() {},
        onDisabledChange() {},
        onDeleteUser() {},
      }),
    ));
    const document = parseHTML(html).document;
    const ownerDeleteLabel = bundle.users.deleteTitle.replace("{{username}}", "owner");
    const memberDeleteLabel = bundle.users.deleteTitle.replace("{{username}}", "writer");
    expect(document.querySelector(`button[aria-label="${ownerDeleteLabel}"]`)).toBeNull();
    expect(document.querySelector(`button[aria-label="${memberDeleteLabel}"]`)).not.toBeNull();
  }
});
